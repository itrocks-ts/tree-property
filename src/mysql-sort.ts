import type { Type }                   from '@itrocks/class-type'
import { representativeOf }            from '@itrocks/class-view'
import type { ProjectionSortContext }  from '@itrocks/sql-build'
import type { ProjectionSortPlan }     from '@itrocks/sql-build'
import type { RegisterProjectionSort } from '@itrocks/sql-build'
import type { Sort }                   from '@itrocks/storage'
import { treePathLength }              from './materialized-path'
import { manualTreeOrderOf }           from './tree-property'
import { storedTreeOrder }             from './tree-property'
import { treeOf }                      from './tree-property'

const rankWidth = 8
const keyLength = treePathLength * rankWidth

function quote(identifier: string): string
{
	return '`' + identifier.replaceAll('`', '``') + '`'
}

function treeSort(context: ProjectionSortContext): ProjectionSortPlan | undefined
{
	const { alias, criterion, orderBy, project, rootId, table } = context
	if (typeof table !== 'function') return undefined
	const type   = table as Type
	const parent = treeOf(type, criterion.path)
	if ((parent === undefined) || manualTreeOrderOf(type, criterion.path)) return undefined

	const explicit = new Set(orderBy.map(order => order.path))
	const append   = [...new Set(representativeOf(type).map(String))]
		.filter(path => (path !== 'id') && !explicit.has(path))
		.map(path => ({ path }))
	const siblings = orderBy.slice(orderBy.indexOf(criterion) + 1)
	const id       = siblings.find(order => order.path === 'id')
	siblings.splice(siblings.at(-1)?.path === 'id' ? siblings.length - 1 : siblings.length, 0, ...append)
	if (!id) siblings.push({ path: 'id' })

	// Reversing the path reverses traversal but keeps the requested sibling directions.
	const rankCriteria = siblings.map(order => ({
		path:       order.path,
		descending: !!order.descending !== !!criterion.descending
	}))
	const stored = storedTreeOrder(type, criterion.path)
	if (stored.length === rankCriteria.length && stored.every((order, index) =>
		(order.path === rankCriteria[index].path) && (order.descending === rankCriteria[index].descending)
	)) {
		return undefined
	}

	const parentPath = `${parent}.id`
	const selections = [...new Set([parentPath, ...siblings.map(order => order.path)])]
	const query      = project(selections)
	const columns    = new Map(query.columns.map(column => [column.path, quote(column.fields[0].alias)]))
	const rankOrder  = rankCriteria.map(order =>
		`source.${columns.get(order.path)} ${order.descending ? 'DESC' : 'ASC'}`).join(', ')
	const ranks = quote(`${alias}_ranks`)
	const paths = quote(`${alias}_paths`)
	const token = `LPAD(HEX(position), ${rankWidth}, '0')`
	// The NO PAD collation compares complete paths without raising max_sort_length for the whole query.
	const key   = `CAST(${token} AS CHAR(${keyLength}) CHARACTER SET utf8mb4) COLLATE utf8mb4_0900_bin`

	return {
		append,
		expression: `${paths}.path`,
		hints: [`SET_VAR(cte_max_recursion_depth=${treePathLength + 1})`],
		joins: [`LEFT JOIN ${paths} ON ${paths}.id = ${rootId}`],
		recursiveCtes: [
			`${ranks} AS (\n`
				+ `SELECT source.${quote(query.rootIdentityAlias)} AS id, source.${columns.get(parentPath)} AS parent_id,\n`
				+ `ROW_NUMBER() OVER (PARTITION BY source.${columns.get(parentPath)} ORDER BY ${rankOrder}) AS position\n`
				+ `FROM (${query.sql}) AS source\n)`,
			`${paths} (id, path) AS (\n`
				+ `SELECT id, ${key}\n`
				+ `FROM ${ranks} WHERE parent_id IS NULL\nUNION ALL\n`
				+ `SELECT child.id, CONCAT(parent.path, ${token})\n`
				+ `FROM ${ranks} AS child JOIN ${paths} AS parent ON child.parent_id = parent.id\n)`
		]
	}
}

export class MysqlListSort
{

	apply(requested: () => Sort | undefined): Sort | undefined
	{
		return requested()
	}

}

export class MysqlSort
{

	constructor(register: RegisterProjectionSort)
	{
		register(treeSort)
	}

}
