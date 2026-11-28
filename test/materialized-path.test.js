const assert                                                     = require('node:assert/strict')
const test                                                       = require('node:test')
const { materializedPath: path, parentTreePath, treePathLength } = require('@itrocks/tree-property')

test('places new siblings before, between and after previous ranks', () => {
	const [first, last] = path.distribute('', 2)
	assert.ok(path.place('', undefined, path.position(first)) < first)
	const middle = path.place('', path.position(first), path.position(last))
	assert.ok((first < middle) && (middle < last))
	assert.ok(path.place('', path.position(last)) > last)
	assert.equal(path.place('', 10, 11), undefined)

	let lastPath = path.place('')
	for (let index = 0; index < 10000; index ++) {
		const next = path.place('', path.position(lastPath))
		assert.ok(next > lastPath)
		lastPath = next
	}
})

test('places roots and descendants in lexical preorder', () => {
	assert.deepEqual([...path.rebuild([])], [])
	const single = path.rebuild([{ id: 1, parent: null }])
	assert.equal(single.get(1), path.place(''))

	const paths = path.rebuild([
		{ id: 8, parent: 2 },
		{ id: 3, parent: 1 },
		{ id: 2, parent: 1 },
		{ id: 1, parent: null },
		{ id: 7, parent: null }
	])
	const order = [...paths].sort((a, b) => (a[1] < b[1]) ? -1 : 1).map(entry => entry[0])
	assert.deepEqual(order, [1, 3, 2, 8, 7])
	assert.equal(parentTreePath(paths.get(8)), paths.get(2))
	assert.equal(parentTreePath(paths.get(1)), '')
})

test('rebuild detects a cycle and preserves unrelated missing parent identifiers', () => {
	assert.throws(() => path.rebuild([{ id: 1, parent: 1 }]), /Circular/)
	assert.throws(() => path.rebuild([{ id: 1, parent: 2 }, { id: 2, parent: 1 }]), /Circular/)
	const input = [{ id: 1, parent: 9 }, { id: 2, parent: 1 }]
	const paths = path.rebuild(input)
	assert.equal(parentTreePath(paths.get(1)), '')
	assert.equal(parentTreePath(paths.get(2)), paths.get(1))
	assert.equal(input[0].parent, 9)
})

test('rebuilds deeper trees without recursive calls and rejects overflow', () => {
	const width = path.place('').length
	const rows  = Array.from({ length: treePathLength / width }, (_value, index) => ({
		id:     index + 1,
		parent: index || null
	}))
	assert.equal(path.rebuild(rows).get(rows.length).length, treePathLength)
	rows.push({ id: rows.length + 1, parent: rows.length })
	assert.throws(() => path.rebuild(rows), /oversized/)
})
