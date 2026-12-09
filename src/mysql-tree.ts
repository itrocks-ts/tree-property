import { baseType }               from '@itrocks/class-type'
import type { Type }              from '@itrocks/class-type'
import { ReflectProperty }        from '@itrocks/reflect'
import { toColumn }               from '@itrocks/rename'
import type { ProjectionQuery }   from '@itrocks/sql-build'
import { Select }                 from '@itrocks/sql-build'
import type { SelectOptions }     from '@itrocks/sql-build'
import type { WhereConditions }   from '@itrocks/sql-build'
import { and }                    from '@itrocks/sql-functions'
import { equal }                  from '@itrocks/sql-functions'
import { greater }                from '@itrocks/sql-functions'
import { isNotNull }              from '@itrocks/sql-functions'
import { isNull }                 from '@itrocks/sql-functions'
import { less }                   from '@itrocks/sql-functions'
import { like }                   from '@itrocks/sql-functions'
import { notEqual }               from '@itrocks/sql-functions'
import { notLike }                from '@itrocks/sql-functions'
import { OR }                     from '@itrocks/sql-functions'
import { or }                     from '@itrocks/sql-functions'
import type { SqlFunction }       from '@itrocks/sql-functions'
import type { Identifier }        from '@itrocks/storage'
import { storeOf }                from '@itrocks/store'
import type { TreeConnection }    from './algorithm'
import type { TreePlacement }     from './algorithm'
import type { TreeState }         from './algorithm'
import { treePathBytes }          from './transformers'
import { treePathValue }          from './transformers'
import { defaultManualTreeOrder } from './tree-property'
import { materializedPath }       from './tree-property'
import { storedTreeOrder }        from './tree-property'
import { treePathLength }         from './tree-property'
import type { TreeProperty }      from './tree-property'
import type { TreeRow }           from './tree-property'

type RecordRow = Record<string, unknown>

const shortTemporaryPaths = ['!', '?']
const threeBytePrefixes   = ['+', '%', '_', '\\']

export function placeTreeRow<Row>(
	rows: Row[], id: Identifier, identify: (row: Row) => Identifier, placement?: TreePlacement
)
{
	const source = rows.findIndex(row => String(identify(row)) === String(id))
	if (source < 0) {
		throw new RangeError('Tree record is absent from its sibling group')
	}
	const [row] = rows.splice(source, 1)
	if (!placement || (placement.position === 'child')) {
		rows.push(row)
		return rows.length - 1
	}
	const sibling = rows.findIndex(row => String(identify(row)) === String(placement.sibling))
	if (sibling < 0) {
		throw new RangeError('Tree sibling is absent from its sibling group')
	}
	const index = sibling + Number(placement.position === 'after')
	rows.splice(index, 0, row)
	return index
}

function prefixEnd(path: Buffer)
{
	for (let index = path.length - 1; index >= 0; index --) {
		if (path[index] === 255) continue
		const end = Buffer.from(path.subarray(0, index + 1))
		end[index] ++
		return end
	}
	throw new RangeError('Tree path prefix is outside the supported binary range')
}

function quote(name: string)
{
	return `\`${name.replaceAll('`', '``')}\``
}

function sameValue(first: unknown, second: unknown)
{
	if ((first instanceof Date) && (second instanceof Date)) {
		return Object.is(first.getTime(), second.getTime())
	}
	if (Buffer.isBuffer(first) && Buffer.isBuffer(second)) {
		return first.equals(second)
	}
	return Object.is(first, second)
}

function temporaryPath(index: number, before?: string)
{
	const length = before?.length ?? 4
	if (length < 3) {
		return shortTemporaryPaths[length - 1]
	}
	const prefix = (length === 3)
		? threeBytePrefixes[index >>> 16]
		: '='
	if (!prefix || (index >= 2 ** 24)) {
		throw new RangeError('Too many objects to rebalance at once')
	}
	const tail = String.fromCharCode((index >>> 8) & 255, index & 255)
	return (length === 3)
		? (prefix + tail)
		: (prefix + String.fromCharCode(index >>> 16) + tail)
}

export class MysqlTree
{
	readonly column:       string
	readonly order:        ReturnType<typeof storedTreeOrder>
	readonly parentColumn: string
	readonly parentPath:   string
	readonly sortColumns:  string[]
	readonly table:        string

	constructor(readonly connection: TreeConnection, readonly type: Type, readonly tree: TreeProperty)
	{
		const table  = storeOf(type)
		const target = new ReflectProperty(type as Type<Record<string, unknown>>, tree.parent).relation?.target
		if (!table || !target || (baseType(target) !== baseType(type))) {
			throw new TypeError('A tree parent must reference the same stored class as its child')
		}
		this.column       = quote(toColumn(tree.property))
		this.order        = tree.manualOrder ? [] : storedTreeOrder(type, tree.property)
		this.parentColumn = quote(toColumn(`${tree.parent}Id`))
		this.parentPath   = `${tree.parent}.id`
		this.table        = quote(table)
		const paths = this.order.map(item => item.path)
		const query = this.query(paths)

		this.sortColumns = query.columns.map(column => (column.kind === 'object')
			? `${column.path}.id`
			: column.path)
	}

	private async assign(id: Identifier, before: string | undefined, after: string)
	{
		if (before === after) return
		const path = treePathBytes(after)
		if (!before) {
			await this.replacePath(id, after)
			return
		}
		const start = treePathBytes(before)
		const end   = prefixEnd(start)
		if (after.length > before.length) {
			const [tooDeep] = await this.connection.query<{ id: Identifier }[]>(
				`SELECT id FROM ${this.table} WHERE ${this.column} >= ? AND ${this.column} < ?`
				+ ` AND LENGTH(${this.column}) > ? LIMIT 1`, [start, end, treePathLength - after.length + before.length]
			)
			if (tooDeep) {
				throw new RangeError('Materialized tree path exceeds its storage length')
			}
		}
		await this.connection.query(
			`UPDATE ${this.table} SET ${this.column} = CONCAT(?, SUBSTRING(${this.column}, ?))`
			+ ` WHERE ${this.column} >= ? AND ${this.column} < ?`, [path, before.length + 1, start, end]
		)
	}

	private async checkUninitializedAncestors(id: Identifier, parent: Identifier)
	{
		const visited                    = new Set([String(id)])
		let   current: Identifier | null = parent
		while (current !== null) {
			const key = String(current)
			if (visited.has(key)) {
				throw new RangeError('Circular tree parent relation')
			}
			visited.add(key)
			const rows: { parent: Identifier | null }[] = await this.connection.query(
				`SELECT ${this.parentColumn} AS parent FROM ${this.table} WHERE id = ?`, [current]
			)
			current = rows[0]?.parent ?? null
		}
	}

	async children(id: Identifier)
	{
		const rows = await this.connection.query<{ id: Identifier }[]>(
			`SELECT id FROM ${this.table} WHERE ${this.parentColumn} = ?`, [id]
		)
		return rows.map(row => row.id)
	}

	protected async manualNeighbors(
		state: TreeState, parent: Identifier | null, criteria: SqlFunction, placement?: TreePlacement
	): Promise<readonly [previous: string | undefined, next: string | undefined]>
	{
		const neighbor = async (previous: boolean, siblingPath?: string) => {
			const limit = (siblingPath === undefined)
				? criteria
				: and(criteria, previous ? less(treePathBytes(siblingPath)) : greater(treePathBytes(siblingPath)))
			const query = this.query([this.tree.property], {
				id:                   notEqual(state.id),
				[this.parentPath]:    parent,
				[this.tree.property]: limit
			}, { limit: 1, orderBy: [{ path: this.tree.property, descending: previous }] })
			const [row] = await this.connection.query<RecordRow[]>(query.sql, query.values)
			return row ? treePathValue(this.value(query, row, this.tree.property)) : undefined
		}
		if (!placement || (placement.position === 'child')) {
			return [await neighbor(true), undefined]
		}
		const query = this.query([this.tree.property], {
			id:                   placement.sibling,
			[this.parentPath]:    parent,
			[this.tree.property]: criteria
		})
		const [row] = await this.connection.query<RecordRow[]>(query.sql, query.values)
		const path  = row ? treePathValue(this.value(query, row, this.tree.property)) : undefined
		if (!path) {
			throw new RangeError('Tree sibling is absent from its sibling group')
		}
		return (placement.position === 'before')
			? [await neighbor(true, path), path]
			: [path, await neighbor(false, path)]
	}

	async move(before: TreeState | undefined, after: TreeState, reclassify = false, placement?: TreePlacement)
		: Promise<string>
	{
		const unchanged = this.unchangedPath(before, after, reclassify || !!placement)
		if (unchanged) return unchanged
		const parent = await this.parentStoredPath(before, after)
		if (before?.path && parent?.startsWith(before.path)) {
			throw new RangeError('Circular tree parent relation')
		}
		const parentPath = parent ?? ''
		const parentId   = parent ? after.parent : null
		const { compact, pattern } = materializedPath.childPaths(parentPath)
		const criteria = or(
			equal(treePathBytes(compact)), and(like(treePathBytes(pattern)), notLike(treePathBytes(`${compact}%`)))
		)
		const [previous, next] = this.tree.manualOrder
			? await this.manualNeighbors(after, parentId, criteria, placement)
			: [
				await this.orderedNeighbor(after, parentId, true,  criteria),
				await this.orderedNeighbor(after, parentId, false, criteria)
			]
		if (
			before?.path && (materializedPath.parent(before.path) === parentPath)
			&& (!previous || (previous < before.path)) && (!next || (next > before.path))
		) {
			return before.path
		}
		const path = materializedPath.place(
			parentPath,
			previous ? materializedPath.position(previous) : undefined,
			next     ? materializedPath.position(next)     : undefined
		)
		if (!path) {
			return this.rebalance(parentPath, parentId, after.id, before?.path, placement)
		}
		await this.assign(after.id, before?.path, path)
		return path
	}

	protected async orderedNeighbor(state: TreeState, parent: Identifier | null, previous: boolean, criteria: SqlFunction)
	{
		const equalities: Record<string, unknown> = {}
		const groups: WhereConditions[]           = []

		const order = this.order.map(item => previous
			? { ...item, descending: !item.descending }
			: item)
		for (let index = 0; index < this.order.length; index ++) {
			const item  = this.order[index]
			const path  = this.sortColumns[index]
			const value = state.values[index]
			const lower = previous !== item.descending
			if (value !== null) {
				const compare = lower
					? or(less(value), isNull())
					: greater(value)
				groups.push({ ...equalities, [path]: compare })
			}
			else if (!lower) {
				groups.push({ ...equalities, [path]: isNotNull() })
			}
			equalities[path] = value
		}
		if (!groups.length) return
		const query = this.query([this.tree.property], {
			id:                   notEqual(state.id),
			[this.parentPath]:    parent,
			[this.tree.property]: criteria,
			[OR]:                 groups
		}, { limit: 1, orderBy: order })
		const [row] = await this.connection.query<RecordRow[]>(query.sql, query.values)
		return row
			? treePathValue(this.value(query, row, this.tree.property))
			: undefined
	}

	protected async parentStoredPath(before: TreeState | undefined, after: TreeState)
	{
		if (after.parent === null) return undefined
		if (String(after.parent) === String(after.id)) {
			throw new RangeError('Circular tree parent relation')
		}
		const parent = await this.path(after.parent)
		if ((parent === undefined) && (before?.parent !== after.parent)) {
			throw new RangeError('Tree parent does not exist')
		}
		if (parent === null) {
			throw new RangeError('Rebuild the tree before using this parent')
		}
		if (before && !before.path && parent) {
			await this.checkUninitializedAncestors(after.id, after.parent)
		}
		return parent
	}

	protected async path(id: Identifier)
	{
		const [row] = await this.connection.query<{ path: Buffer | string | null }[]>(
			`SELECT ${this.column} AS path FROM ${this.table} WHERE id = ?`, [id]
		)
		return row
			? (treePathValue(row.path) ?? null)
			: undefined
	}

	protected query(paths: string[], where?: WhereConditions, options?: SelectOptions)
	{
		return new Select<Type, ReflectProperty<any>>(this.type, [...new Set(paths)], where, options).buildProjection()
	}

	private async rebalance(
		parentPath: string, parent: Identifier | null, id: Identifier, before?: string, placement?: TreePlacement
	)
	{
		const order = this.tree.manualOrder ? [{ path: this.tree.property }] : this.order
		const query = this.query([this.tree.property], { [this.parentPath]: parent }, { orderBy: order })
		const rows  = await this.connection.query<RecordRow[]>(query.sql, query.values)
		const rowId = (row: RecordRow) => row[query.rootIdentityAlias] as Identifier
		const index = this.tree.manualOrder
			? placeTreeRow(rows, id, rowId, placement)
			: rows.findIndex(row => String(rowId(row)) === String(id))
		const paths = materializedPath.distribute(parentPath, rows.length)
		if (index < 0) {
			throw new Error('Tree record is absent from its sibling group')
		}
		const changes: {
			after:     string
			before?:   string
			id:        Identifier
			temporary: string
		}[] = []

		let shortPaths = 0
		for (let offset = 0; offset < rows.length; offset ++) {
			const row     = rows[offset]
			const sibling = row[query.rootIdentityAlias] as Identifier
			const path    = (offset === index)
				? before
				: treePathValue(this.value(query, row, this.tree.property))
			if (path === paths[offset]) continue
			const slot = (path?.length === 3)
				? shortPaths ++
				: offset
			changes.push({
				after:     paths[offset],
				before:    path,
				id:        sibling,
				temporary: temporaryPath(slot, path)
			})
		}
		// Vacate all old prefixes before reusing positions. Extract a nested source before its former ancestor.
		changes.sort((left, right) => (right.before?.length ?? 0) - (left.before?.length ?? 0))
		for (const change of changes) {
			if (change.before) {
				await this.assign(change.id, change.before, change.temporary)
			}
		}
		for (const change of changes) {
			const temporary = change.before
				? change.temporary
				: undefined
			await this.assign(change.id, temporary, change.after)
		}
		return paths[index]
	}

	async rebuild(initializeManualOrder = false)
	{
		const rows = await this.rowsForRebuild({}, initializeManualOrder)
		await this.writePaths(materializedPath.rebuild(rows), true)
	}

	protected replacePath(id: Identifier, path: string)
	{
		return this.connection.query(`UPDATE ${this.table} SET ${this.column} = ? WHERE id = ?`, [treePathBytes(path), id])
	}

	protected async rowsForRebuild(where: WhereConditions = {}, initializeManualOrder = false)
	{
		const path  = this.tree.property
		const order = this.tree.manualOrder
			? defaultManualTreeOrder(this.type, path)
			: this.order
		const paths = [this.parentPath]
		const preserveManualOrder = this.tree.manualOrder && !initializeManualOrder
		if (preserveManualOrder) {
			paths.push(path)
			order.unshift({ path, descending: false })
		}
		const query    = this.query(paths, where, { orderBy: order })
		const rows     = await this.connection.query<RecordRow[]>(query.sql, query.values)
		const existing = preserveManualOrder ? rows.filter(row => this.value(query, row, path) !== null) : rows
		const missing  = preserveManualOrder ? rows.filter(row => this.value(query, row, path) === null) : []
		return [...existing, ...missing].map(row => ({
			id:     row[query.rootIdentityAlias],
			parent: this.value(query, row, this.parentPath)
		}) as TreeRow)
	}

	async state(id: Identifier): Promise<TreeState | undefined>
	{
		const columns = this.sortColumns
		const query   = this.query([...columns, this.tree.property], {}, { rootIds: [id] })
		const dates   = new Map<string, string>()
		for (const column of query.columns) {
			if (column.fields[0].definition?.type.type !== Date) continue
			dates.set(column.path, `CAST(p.${quote(column.fields[0].alias)} AS CHAR) AS date${dates.size}`)
		}
		const fields = ['p.*', `t.${this.parentColumn} AS parent`, ...dates.values()]
		const [row]  = await this.connection.query<RecordRow[]>(
			`SELECT ${fields.join(', ')} FROM (${query.sql}) AS p`
			+ ` JOIN ${this.table} AS t ON t.id = p.${quote(query.rootIdentityAlias)}`, query.values
		)
		if (!row) return
		const path = treePathValue(this.value(query, row, this.tree.property))
		if (path) {
			this.validatePath(path)
		}
		const dateValues = new Map([...dates.keys()].map((column, index) => [column, row[`date${index}`]]))
		return {
			id:     row[query.rootIdentityAlias] as Identifier,
			parent: row.parent as Identifier | null,
			path,
			values: columns.map(column => dateValues.has(column)
				? dateValues.get(column)
				: this.value(query, row, column))
		}
	}

	protected unchangedPath(before: TreeState | undefined, after: TreeState, reclassify: boolean)
	{
		if (
			before?.path && !reclassify && (before.parent === after.parent)
			&& (this.tree.manualOrder || before.values.every((value, index) => sameValue(value, after.values[index])))
		) {
			return before.path
		}
	}

	protected validatePath(path: string)
	{
		materializedPath.assertPath(path)
	}

	private value(query: ProjectionQuery, row: RecordRow, field: string)
	{
		return row[query.columns.find(column => column.path === field)!.fields[0].alias]
	}

	protected async writePaths(positions: ReadonlyMap<Identifier, string>, allRows: boolean)
	{
		const paths = Array.from(positions)
		if (!paths.length) return
		if (allRows) {
			await this.connection.query(`UPDATE ${this.table} SET ${this.column} = NULL`)
		}
		else {
			for (let index = 0; index < paths.length; index += 300) {
				const ids = paths.slice(index, index + 300).map(([id]) => id)
				await this.connection.query(`UPDATE ${this.table} SET ${this.column} = NULL`
					+ ` WHERE id IN (${ids.map(() => '?').join(', ')})`, ids)
			}
		}
		for (let index = 0; index < paths.length; index += 300) {
			const batch = paths.slice(index, index + 300)
			await this.connection.query(
				`UPDATE ${this.table} SET ${this.column} = CASE id ${'WHEN ? THEN ? '.repeat(batch.length)}END`
				+ ` WHERE id IN (${batch.map(() => '?').join(', ')})`,
				[...batch.flatMap(([id, path]) => [id, treePathBytes(path)]), ...batch.map(([id]) => id)]
			)
		}
	}

}
