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
import { TreeStorage }              from './algorithm'
import type { TreeProperty }        from './tree-property'
import { treeProperties }           from './tree-property'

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

export async function rebuildTrees(type: Type, source = dataSource())
{
	const trees = treeProperties(type)
	if (!trees.length) return

	await writeTrees(treeSource(source), type, trees, async adapters => {
		for (const adapter of adapters) {
			await adapter.rebuild()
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
			const path = await adapters[index].move(before[index], after)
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
		|| !('columnName' in source) || !('targetName' in source)
		|| !('onRollback' in source) || !('transaction' in source) || !('withTableLock' in source)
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
