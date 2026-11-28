import type { Identifier } from '@itrocks/storage'
import type { TreeRow }    from './materialized-path'

interface Bounds
{

	depth:  number
	lower:  number
	parent: number
	upper:  number

}

export interface Interval
{

	depth:  number
	id:     number
	left:   number
	parent: number | null
	right:  number

}

const byteLength = 24
const freshSpan  = 2 ** 24
const gap        = 256
const maximum    = 2 ** 48 - 1

export const nestedSet = { bound, decode, encode, maximum, place, rebuild }

function bound(left: number)
{
	const bytes = Buffer.alloc(7)
	bytes.writeUIntBE(left, 1, 6)
	return bytes
}

function decode(value: string): Interval
{
	if (!isNestedSet(value) || (value.length !== byteLength)) {
		throw new RangeError('Invalid nested set tree value. Rebuild the tree before writing.')
	}
	const bytes = Buffer.from(value, 'latin1')
	const left  = bytes.readUIntBE(1, 6)
	const right = bytes.readUIntBE(7, 6)
	const id    = bytes.readUInt32BE(13)
	if (!left || !id || (left >= right) || (right >= maximum)) {
		throw new RangeError('Invalid nested set interval')
	}
	return {
		left,
		right,
		id,
		parent: bytes.readUInt32BE(17) || null,
		depth:  bytes.readUIntBE(21, 3)
	}
}

function encode(interval: Interval)
{
	const bytes = Buffer.alloc(byteLength)
	bytes.writeUIntBE(interval.left, 1, 6)
	bytes.writeUIntBE(interval.right, 7, 6)
	bytes.writeUInt32BE(interval.id, 13)
	bytes.writeUInt32BE(interval.parent ?? 0, 17)
	bytes.writeUIntBE(interval.depth, 21, 3)
	return bytes.toString('latin1')
}

export function isNestedSet(value: string)
{
	return value.charCodeAt(0) === 0
}

function numericId(id: Identifier)
{
	const value = Number(id)
	if (!Number.isInteger(value) || (value < 1) || (value > 0xffff_ffff)) {
		throw new RangeError('Nested set tree identifiers must be positive 32-bit integers')
	}
	return value
}

function place(lower: number, upper: number, span?: number)
{
	const space = upper - lower - 2
	if ((space < 1) || ((span !== undefined) && (space < span))) return undefined

	// Leave room at both ends so a newly created leaf can accommodate future children.
	const desired = span ?? Math.min(freshSpan, space - 2 * Math.min(gap, Math.floor((space - 1) / 4)))
	const padding = Math.min(gap, Math.floor((space - desired) / 2))
	const left    = lower + 1 + padding
	return { left, right: left + desired }
}

function rebuild(rows: Iterable<TreeRow>, bounds?: Bounds)
{
	const byId = new Map<number, TreeRow>()
	for (const row of rows) {
		byId.set(numericId(row.id), row)
	}
	const paths = new Map<Identifier, string>()
	if (!byId.size) return paths

	const groups = new Map<number | null, TreeRow[]>()
	for (const row of byId.values()) {
		const parent = (row.parent === null)
			? null
			: numericId(row.parent)
		const key   = ((parent !== null) && byId.has(parent)) ? parent : null
		let   group = groups.get(key)
		if (!group) {
			groups.set(key, group = [])
		}
		group.push(row)
	}

	const lower = bounds?.lower ?? 0
	const upper = bounds?.upper ?? maximum
	const step  = Math.min(gap, Math.floor((upper - lower - 1) / (2 * byId.size)))
	if (step < 1) {
		throw new RangeError('Not enough space for the nested set')
	}

	type Visit = {
		depth:  number
		left?:  number
		parent: number | null
		row:    TreeRow
	}
	const pending: Visit[] = []
	function add(group: readonly TreeRow[] = [], parent: number | null, depth: number)
	{
		for (let index = group.length - 1; index >= 0; index --) {
			pending.push({ row: group[index], depth, parent })
		}
	}
	add(groups.get(null), bounds?.parent ?? null, bounds?.depth ?? 0)
	let coordinate = lower
	while (pending.length) {
		const visit = pending.pop()!
		const id    = numericId(visit.row.id)
		coordinate += step
		if (visit.left !== undefined) {
			paths.set(visit.row.id, encode({
				depth:  visit.depth,
				id,
				left:   visit.left,
				parent: visit.parent,
				right:  coordinate
			}))
			continue
		}
		visit.left = coordinate
		pending.push(visit)
		add(groups.get(id), id, visit.depth + 1)
	}
	if (paths.size !== byId.size) {
		throw new RangeError('Circular tree parent relation')
	}
	return paths
}
