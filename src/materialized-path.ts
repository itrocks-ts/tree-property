import type { Identifier } from '@itrocks/storage'

export interface TreeRow
{
	id:     Identifier
	parent: Identifier | null
}

const gap       = 256
const reserved  = new Set('\0!?+=~%_\\')
const shortRank = '\x80'
const width     = 3

export const treePathLength = 3000

// Derive the digit ranks and range boundaries from the allowed alphabet.
const alphabet = Array.from({ length: 256 }, (_item, byte) => String.fromCharCode(byte))
	.filter(byte => !reserved.has(byte))
const digits = new Map(alphabet.map((byte, rank) => [byte, rank]))
const radix  = alphabet.length
const bucket = radix ** (width - 1)
const end    = (radix - 1) * bucket
const middle = digits.get(shortRank)! * bucket

export const materializedPath = {
	assertPath,
	childPaths: (parent: string) => ({ compact: `${parent}${shortRank}`, pattern: `${parent}${'_'.repeat(width)}` }),
	depth:      (path: string) => levels(path).depth,
	distribute,
	parent: (path: string) => path.slice(0, levels(path).last),
	place,
	position,
	rebuild
}

function assertPath(path: string)
{
	if ((path.length > treePathLength) || Array.from(path).some(byte => !digits.has(byte))) {
		throw new RangeError('Invalid or oversized materialized tree path')
	}
	levels(path)
}

function distribute(parentPath: string, count: number)
{
	if (!Number.isSafeInteger(count) || (count < 0) || (count >= end)) {
		throw new RangeError('Too many objects in one tree sibling group')
	}
	if (count === 1) {
		return [encode(parentPath, middle)]
	}
	const margin = Math.min(Math.floor(end / 4), Math.floor((end - count - 1) / 2))
	const step   = Math.floor((end - 2 * margin) / (count + 1))
	return Array.from({ length: count }, (_value, index) => encode(parentPath, margin + (index + 1) * step))
}

function encode(parentPath: string, rank: number)
{
	const longRank = (rank > middle)
		? (rank + bucket - 1)
		: rank
	const token = (rank === middle)
		? shortRank
		: (
			alphabet[Math.floor(longRank / bucket)]
			+ alphabet[Math.floor(longRank / radix) % radix]
			+ alphabet[longRank % radix]
		)
	const path = parentPath + token

	assertPath(path)
	return path
}

function levels(path: string)
{
	let depth = 0
	let last  = 0
	for (let offset = 0; offset < path.length;) {
		last    = offset
		offset += (path[offset] === shortRank) ? 1 : width
		depth ++
		if (offset > path.length) {
			throw new RangeError('Invalid materialized tree path')
		}
	}
	return { depth, last }
}

function place(parentPath: string, previous?: number, next?: number)
{
	if ((previous === undefined) && (next === undefined)) {
		return encode(parentPath, middle)
	}
	const lower = previous ?? 0
	const upper = next ?? end
	const half  = Math.floor((upper - lower) / 2)
	if (half < 1) return undefined
	const distance = Math.min(half, gap)
	if ((previous === undefined) && (next !== undefined)) {
		return encode(parentPath, upper - distance)
	}
	if ((next === undefined) && (previous !== undefined)) {
		return encode(parentPath, lower + distance)
	}
	return encode(parentPath, lower + half)
}

function position(path: string)
{
	const token = path.slice(levels(path).last)
	if (token === shortRank) return middle
	const rank = Array.from(token).reduce((value, byte) => value * radix + digits.get(byte)!, 0)
	return (rank > middle)
		? rank - bucket + 1
		: rank
}

function rebuild(rows: Iterable<TreeRow>)
{
	const byId   = new Map([...rows].map(row => [row.id, row]))
	const groups = new Map<Identifier | null, Identifier[]>()
	for (const { id, parent } of byId.values()) {
		const key   = ((parent !== null) && byId.has(parent)) ? parent : null
		let   group = groups.get(key)
		if (!group) {
			groups.set(key, group = [])
		}
		group.push(id)
	}

	const paths                        = new Map<Identifier, string>()
	const queue: (Identifier | null)[] = [null]
	for (let offset = 0; offset < queue.length; offset ++) {
		const parent = queue[offset]
		const group  = groups.get(parent)
		if (!group) continue
		const parentPath = (parent === null)
			? ''
			: paths.get(parent)!
		const positions = distribute(parentPath, group.length)
		for (let index = 0; index < group.length; index ++) {
			paths.set(group[index], positions[index])
			queue.push(group[index])
		}
	}
	if (paths.size !== byId.size) {
		throw new RangeError('Circular tree parent relation')
	}
	return paths
}
