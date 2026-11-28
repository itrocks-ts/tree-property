const assert                                                    = require('node:assert/strict')
const test                                                      = require('node:test')
const { nestedSet, parentTreePath, treePathDepth, treePathKey } = require('@itrocks/tree-property')

test('nested intervals sort in hierarchy order and expose stable parent identities', () => {
	const paths = nestedSet.rebuild([
		{ id: 8, parent: 2 },
		{ id: 3, parent: 1 },
		{ id: 2, parent: 1 },
		{ id: 1, parent: null },
		{ id: 7, parent: null }
	])
	const ordered = [...paths].sort((a, b) => Buffer.compare(Buffer.from(a[1], 'latin1'), Buffer.from(b[1], 'latin1')))
	assert.deepEqual(ordered.map(row => row[0]), [1, 3, 2, 8, 7])
	const parent = nestedSet.decode(paths.get(2))
	const child  = nestedSet.decode(paths.get(8))
	assert.ok((parent.left < child.left) && (child.right < parent.right))
	assert.equal(treePathKey(paths.get(2)), parentTreePath(paths.get(8)))
	assert.equal(treePathDepth(paths.get(8)), 3)
	assert.equal(treePathDepth(paths.get(1)), 1)
	assert.equal(parentTreePath(paths.get(1)), '')
	assert.equal(paths.get(8).length, 24)
	const moved = nestedSet.encode({ ...child, left: 100000, right: 100003 })
	assert.equal(treePathKey(moved), treePathKey(paths.get(8)))
})

test('nested trees keep deep paths at a constant width', () => {
	const rows = Array.from({ length: 5000 }, (_value, index) => ({
		id:     index + 1,
		parent: index || null
	}))
	const paths = nestedSet.rebuild(rows)
	assert.equal(paths.get(5000).length, 24)
	assert.equal(treePathDepth(paths.get(5000)), 5000)
})

test('rebuild can relabel a local sibling group and respects its enclosing interval', () => {
	const paths = nestedSet.rebuild([
		{ id: 8, parent: 3 },
		{ id: 3, parent: 2 }
	], { depth: 3, lower: 1000, parent: 2, upper: 1100 })
	const node = nestedSet.decode(paths.get(3))
	assert.ok((1000 < node.left) && (node.right < 1100))
	assert.equal(node.parent, 2)
	assert.equal(node.depth, 3)
	assert.equal(nestedSet.decode(paths.get(8)).depth, 4)
	assert.throws(() => nestedSet.rebuild([{ id: 1, parent: 2 }, { id: 2, parent: 1 }]), /Circular/)
})

test('sparse placement preserves a moved span and rejects an overfull gap', () => {
	const position = nestedSet.place(100, 1000, 100)
	assert.ok((100 < position.left) && (position.right < 1000))
	assert.equal(position.right - position.left, 100)
	assert.equal(nestedSet.place(100, 110, 100), undefined)
	assert.ok(nestedSet.place(100, 110).right < 110)
})
