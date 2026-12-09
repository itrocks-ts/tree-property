import type { ObjectOrType }        from '@itrocks/class-type'
import type { Type }                from '@itrocks/class-type'
import { typeOf }                   from '@itrocks/class-type'
import { ReflectClass }             from '@itrocks/reflect'
import type { ReflectProperty }     from '@itrocks/reflect'
import { sortOf }                   from '@itrocks/sort'
import type { DataSource }          from '@itrocks/storage'
import { dataSource }               from '@itrocks/storage'
import type { Identifier }          from '@itrocks/storage'
import { Limit }                    from '@itrocks/storage'
import type { SearchType }          from '@itrocks/storage'
import type { AroundDeleteContext } from '@itrocks/storage-event'
import type { AroundSaveContext }   from '@itrocks/storage-event'
import type { TreeConnection }      from './algorithm'
import type { TreePlacement }       from './algorithm'
import { TreeStorage }              from './algorithm'
import type { TreeProperty }        from './tree-property'
import { treeProperties }           from './tree-property'

export type TreeDropPosition = TreePlacement['position']

interface TreeSource extends DataSource
{

	readonly connection?:   TreeConnection
	readonly inTransaction: boolean

	columnName<T extends object>(property: ReflectProperty<T>): string | undefined
	onRollback(undo: () => void): void
	targetName<T extends object>(property: ReflectProperty<T>): string
	transaction<T>(work: () => Promise<T>): Promise<T>
	withTableLock<T>(type: Type, work: () => Promise<T>): Promise<T>

}

const pendingMoves = new WeakMap<object, {
	parent:     Identifier | null,
	placement?: TreePlacement,
	property:   string
}>()

function assertNoObjectCycle(object: object, trees: readonly TreeProperty[])
{
	for (const { parent } of trees) {
		const visited = new Set<object>()
		let   current = object
		while ((typeof current === 'object') && current) {
			if (visited.has(current)) {
				throw new RangeError('Circular tree parent relation')
			}
			visited.add(current)
			current = Object.getOwnPropertyDescriptor(current, parent)?.value
		}
	}
}

export async function moveTree(
	type:       Type,
	property:   string,
	id:         Identifier,
	target:     Identifier,
	position:   TreeDropPosition,
	source    = dataSource(),
	authorize?: (parent: Identifier | null) => Promise<void>
): Promise<void>
{
	if ((position !== 'after') && (position !== 'before') && (position !== 'child')) {
		throw new RangeError('Invalid tree drop position')
	}
	if (String(id) === String(target)) {
		throw new RangeError('Circular tree parent relation')
	}
	const tree = treeProperties(type).find(tree => tree.property === property)
	if (!tree) {
		throw new RangeError('Unknown tree property')
	}
	await writeTrees(treeSource(source), type, [tree], async ([adapter]) => {
		const moved      = await adapter.state(id)
		const referenced = await adapter.state(target)
		if (!moved || !referenced) {
			throw new RangeError('Tree record does not exist')
		}
		let parent = (position === 'child') ? referenced.id : referenced.parent
		if ((position !== 'child') && (parent !== null) && !await adapter.state(parent)) {
			parent = null
		}
		await authorize?.(parent)
		if (!tree.manualOrder && (String(moved.parent) === String(parent))) return

		const object = await source.read(type, moved.id)
		delete (object as Record<string, unknown>)[tree.parent]
		Object.assign(object, { [`${tree.parent}Id`]: parent })
		const placement = tree.manualOrder
			? ((position === 'child') ? { position } : { position, sibling: referenced.id })
			: undefined
		pendingMoves.set(object, { parent, placement, property })
		try {
			await source.save(object)
		}
		finally {
			pendingMoves.delete(object)
		}
	})
}

async function preflight(source: TreeSource, type: Type, trees: readonly TreeProperty[])
{
	const columns = new Set<string>()
	for (const property of new ReflectClass(type).properties) {
		if (!source.columnName(property)) continue
		const name = String(property.name)
		columns.add(
			(source.targetName(property) === name)
				? name
				: `${name}.id`
		)
	}
	for (const { parent } of trees) {
		columns.add(`${parent}.id`)
	}
	for (const property of sortOf(type)) {
		columns.add(String(property))
	}

	// Resolve schema errors on an ordinary read before opening the transaction.
	await source.select(type, [...columns], {}, new Limit(0))
}

export async function rebuildTrees(type: Type, source = dataSource(), { initializeManualOrder = false } = {})
{
	const trees = treeProperties(type)
	if (!trees.length) return

	await writeTrees(treeSource(source), type, trees, async adapters => {
		for (const adapter of adapters) {
			await adapter.rebuild(initializeManualOrder)
		}
	})
}

function restoreOnRollback(source: TreeSource, object: object, property: string)
{
	const descriptor = Object.getOwnPropertyDescriptor(object, property)
	source.onRollback(() => {
		if (descriptor) {
			Object.defineProperty(object, property, descriptor)
		}
		else {
			Reflect.deleteProperty(object, property)
		}
	})
}

export function treeDelete<Result>(target: ObjectOrType, context: AroundDeleteContext<DataSource, Result>)
{
	const trees = treeProperties(target)
	if (!trees.length) {
		return context.delete()
	}

	const source = treeSource(context.source)
	const type   = typeOf(target)
	return writeTrees(source, type, trees, async adapters => {
		if (typeof target !== 'function') {
			restoreOnRollback(source, target, 'id')
		}
		const criteria = { [context.key]: context.id } as SearchType
		const deleted  = (await source.select(type, [], criteria)).rows
		const affected = new Map<TreeStorage, Set<Identifier>>()
		for (const adapter of adapters) {
			const children = new Set<Identifier>()
			for (const row of deleted) {
				for (const child of await adapter.children(row.rootId)) {
					children.add(child)
				}
			}
			affected.set(adapter, children)
		}

		const result = await context.delete()
		for (const [adapter, children] of affected) {
			for (const child of children) {
				const state = await adapter.state(child)
				if (!state) continue
				await adapter.move(state, state, true)
			}
		}

		return result
	})
}

export function treeSave<T extends object>(object: T, context: AroundSaveContext<DataSource, T>)
{
	const trees = treeProperties(object)
	if (!trees.length) {
		return context.save()
	}

	assertNoObjectCycle(object, trees)
	const existing = context.existing
	const pending  = pendingMoves.get(object)
	const source   = treeSource(context.source)
	return writeTrees(source, typeOf(object), trees, async adapters => {
		const before = existing
			? await Promise.all(adapters.map(adapter => adapter.state(existing.id)))
			: []
		restoreOnRollback(source, object, 'id')

		const saved = await context.save()
		for (let index = 0; index < adapters.length; index ++) {
			const property = trees[index].property
			const after    = await adapters[index].state(saved.id)
			if (!after) continue
			const move = (pending?.property === property) ? pending : undefined
			if (move && (String(after.parent) !== String(move.parent))) {
				throw new RangeError('Tree parent changed during the move')
			}
			const path = await adapters[index].move(before[index], after, false, move?.placement)
			restoreOnRollback(source, saved, property)
			Object.assign(saved, { [property]: path })
		}

		return saved
	})
}

function treeSource(source: DataSource): TreeSource
{
	if (
		   !('connection' in source) || !('inTransaction' in source)
		|| !('columnName' in source) || !('targetName'    in source)
		|| !('onRollback' in source) || !('transaction'   in source) || !('withTableLock' in source)
	) {
		throw new TypeError('Tree writes require a transactional SQL data source')
	}
	return source as TreeSource
}

function writeTrees<T>(
	source: TreeSource, type: Type, trees: readonly TreeProperty[], write: (adapters: TreeStorage[]) => Promise<T>
)
{
	return source.withTableLock(type, async () => {
		if (!source.inTransaction) {
			await preflight(source, type, trees)
		}
		return source.transaction(async () => {
			const connection = source.connection!
			const adapters   = trees.map(tree => new TreeStorage(connection, type, tree))

			return write(adapters)
		})
	})
}
