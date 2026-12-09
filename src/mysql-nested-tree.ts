import type { WhereConditions } from '@itrocks/sql-build'
import { and }                  from '@itrocks/sql-functions'
import { greaterOrEqual }       from '@itrocks/sql-functions'
import { less }                 from '@itrocks/sql-functions'
import { OR }                   from '@itrocks/sql-functions'
import type { Identifier }      from '@itrocks/storage'
import type { TreePlacement }   from './algorithm'
import type { TreeState }       from './algorithm'
import { MysqlTree }            from './mysql-tree'
import { placeTreeRow }         from './mysql-tree'
import type { Interval }        from './nested-set'
import { nestedSet }            from './nested-set'
import { treePathBytes }        from './transformers'

function translated(column: string, offset: number, length: number)
{
	const decoded = `CAST(CONV(HEX(SUBSTRING(${column}, ${offset}, ${length})), 16, 10) AS SIGNED)`
	return `UNHEX(LPAD(HEX(${decoded} + ?), ${length * 2}, '0'))`
}

function within(lower: number, upper: number)
{
	return and(greaterOrEqual(nestedSet.bound(lower)), less(nestedSet.bound(upper)))
}

export class NestedSetMysqlTree extends MysqlTree
{

	override async move(before: TreeState | undefined, after: TreeState, reclassify = false, placement?: TreePlacement)
		: Promise<string>
	{
		const unchanged = this.unchangedPath(before, after, reclassify || !!placement)
		if (unchanged) return unchanged

		const source = before?.path
			? nestedSet.decode(before.path)
			: undefined
		const parentPath = await this.parentStoredPath(before, after)
		const parent     = parentPath
			? nestedSet.decode(parentPath)
			: undefined
		if (source && parent && (parent.left >= source.left) && (parent.right <= source.right)) {
			throw new RangeError('Circular tree parent relation')
		}
		if (reclassify) {
			if (source?.parent === null) {
				return before!.path!
			}
			// Deletion can leave several temporarily overlapping root ranges. Renumber them together.
			return this.relabel(after.id)
		}

		const parentId = parent?.id ?? null
		const depth    = parent
			? parent.depth + 1
			: 0
		const start = parent
			? parent.left + 1
			: 0
		const siblings         = within(start, parent?.right ?? nestedSet.maximum)
		const [previous, next] = this.tree.manualOrder
			? await this.manualNeighbors(after, parentId, siblings, placement)
			: [
				await this.orderedNeighbor(after, parentId, true, siblings),
				await this.orderedNeighbor(after, parentId, false, siblings)
			]
		const lower    = previous
			? nestedSet.decode(previous).right
			: (parent?.left ?? 0)
		const upper = next
			? nestedSet.decode(next).left
			: (parent?.right ?? nestedSet.maximum)
		if (source && (source.parent === parentId) && (source.left > lower) && (source.right < upper)) {
			return before!.path!
		}
		const bounds = nestedSet.place(lower, upper, source && (source.right - source.left))
		if (bounds) {
			const path = nestedSet.encode({ ...bounds, id: Number(after.id), parent: parentId, depth })
			if (source) {
				await this.translate(after.id, source, path, bounds.left - source.left, depth - source.depth)
			}
			else {
				await this.replacePath(after.id, path)
			}
			return path
		}
		if (source) {
			const packed = await this.packBranch(after.id, source, parentId, depth, lower, upper)
			if (packed) return packed
		}
		return this.relabel(after.id, parent, source, placement)
	}

	private async packBranch(
		id: Identifier, source: Interval, parent: number | null, depth: number, lower: number, upper: number
	)
	{
		const rows  = await this.rowsForRebuild({ [this.tree.property]: within(source.left, source.right) })
		const space = upper - lower - 2
		if (space < (2 * rows.length - 1)) return
		const span   = Math.min(space, (2 * rows.length * 256) - 1)
		const bounds = nestedSet.place(lower, upper, span)!
		const paths  = nestedSet.rebuild(rows, {
			depth,
			lower:  bounds.left - 1,
			parent: parent ?? 0,
			upper:  bounds.right + 1
		})
		const path = paths.get(id)
		if (!path) {
			throw new Error('Tree record is absent from the relocated branch')
		}
		await this.writePaths(paths, false)
		return path
	}

	override async rebuild(initializeManualOrder = false)
	{
		await this.writePaths(nestedSet.rebuild(await this.rowsForRebuild({}, initializeManualOrder)), true)
	}

	private async relabel(id: Identifier, parent?: Interval, source?: Interval, placement?: TreePlacement)
		: Promise<string>
	{
		if (!parent) {
			const rows = await this.rowsForRebuild()
			if (this.tree.manualOrder) {
				placeTreeRow(rows, id, row => row.id, placement)
			}
			const paths = nestedSet.rebuild(rows)
			const path  = paths.get(id)
			if (!path) {
				throw new Error('Tree record is absent from the reconstructed forest')
			}
			await this.writePaths(paths, true)
			return path
		}
		const ranges: WhereConditions[] = [
			{ id },
			{ [this.tree.property]: within(parent.left + 1, parent.right) }
		]
		if (source && ((source.left <= parent.left) || (source.right >= parent.right))) {
			ranges.push({ [this.tree.property]: within(source.left, source.right) })
		}
		const rows = await this.rowsForRebuild({ [OR]: ranges })
		if ((parent.right - parent.left - 1) < (2 * rows.length)) {
			const ancestorPath = (parent.parent === null)
				? undefined
				: await this.path(parent.parent)
			const ancestor = ancestorPath
				? nestedSet.decode(ancestorPath)
				: undefined
			return this.relabel(id, ancestor, source, placement)
		}
		if (this.tree.manualOrder) {
			placeTreeRow(rows, id, row => row.id, placement)
		}
		const paths = nestedSet.rebuild(rows, {
			depth:  parent.depth + 1,
			lower:  parent.left,
			parent: parent.id,
			upper:  parent.right
		})
		const path = paths.get(id)
		if (!path) {
			throw new Error('Tree record is absent from the reconstructed branch')
		}
		await this.writePaths(paths, false)
		return path
	}

	private async translate(id: Identifier, before: Interval, after: string, delta: number, depth: number)
	{
		const column = this.column
		const left   = translated(column, 2, 6)
		const right  = translated(column, 8, 6)
		const level  = translated(column, 22, 3)
		// The id and parent ids in the translated descendants are stable.
		await this.connection.query(
			`UPDATE ${this.table} SET ${column} = CASE WHEN id = ? THEN ? ELSE`
				+ ` CONCAT(SUBSTRING(${column}, 1, 1), ${left}, ${right}, SUBSTRING(${column}, 14, 8), ${level}) END`
				+ ` WHERE ${column} >= ? AND ${column} < ?`,
			[id, treePathBytes(after), delta, delta, depth, nestedSet.bound(before.left), nestedSet.bound(before.right)]
		)
	}

	protected override validatePath(path: string)
	{
		nestedSet.decode(path)
	}

}
