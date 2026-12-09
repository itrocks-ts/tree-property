const assert                                                     = require('node:assert/strict')
const test                                                       = require('node:test')
const { initPrimitiveTransformers }                              = require('@itrocks/core-transformers')
const { lengthOf }                                               = require('@itrocks/length')
const { visibilityOf }                                           = require('@itrocks/property-view')
const { readOnlyOf }                                             = require('@itrocks/read-only')
const { EDIT, LIST, OUTPUT }                                     = require('@itrocks/transformer')
const { HTML, IGNORE, INPUT, JSON, READ, SAVE, SQL, applyTransformer } = require('@itrocks/transformer')
const { Tree, manualTreeOrderOf, treeHighlightOf }               = require('@itrocks/tree-property')
const { treeOf, treePathLength, treePathValue, treeProperties }  = require('@itrocks/tree-property')
const { uniqueOf }                                               = require('@itrocks/unique')
const { Item }                                                   = require('./tree.cjs')

test('each explicitly declared tree has its own persisted, indexed property and parent', async () => {
	assert.equal(treeOf(Item, 'firstParent'), undefined)
	assert.equal(treeOf(Item, 'firstPath'), 'firstParent')
	assert.equal(treeOf(Item, 'secondPath'), 'secondParent')
	assert.deepEqual(treeProperties(Item), [
		{ property: 'firstPath', parent: 'firstParent' },
		{ property: 'secondPath', parent: 'secondParent' }
	])
	for (const property of ['firstPath', 'secondPath']) {
		assert.equal(lengthOf(Item, property), treePathLength)
		assert.equal(readOnlyOf(Item, property), true)
		assert.equal(uniqueOf(Item, property), '')
		assert.equal(visibilityOf(Item, property, HTML, EDIT), 'invisible')
		assert.equal(visibilityOf(Item, property, HTML, OUTPUT), 'invisible')
		assert.equal(visibilityOf(Item, property, HTML, LIST), 'visible')
	}
	initPrimitiveTransformers()
	assert.deepEqual(await applyTransformer('\x80', Item, 'firstPath', SQL, SAVE), Buffer.from([128]))
	assert.equal(await applyTransformer(Buffer.from([128]), Item, 'firstPath', SQL, READ), '\x80')
	const emptyPath = await applyTransformer(null, Item, 'firstPath', SQL, READ)
	assert.equal(emptyPath, null)
	assert.equal(treePathValue(emptyPath), undefined)
	for (const format of [HTML, JSON, Symbol('custom format')]) {
		assert.equal(await applyTransformer('\x80', new Item(), 'firstPath', format, INPUT), IGNORE)
	}
})

test('tree highlights accept styles and either position for manual order', () => {
	const style    = 'color: red; font-weight: bold;'
	const callback = role => `color: ${role.color};`

	for (const [options, manualOrder, appearance] of [
		[['role'], false, undefined],
		[['role', 'marked'], false, 'marked'],
		[['role', style], false, style],
		[['role', callback], false, callback],
		[[true, 'role'], true, undefined],
		[['role', true], true, undefined],
		[[true, 'role', callback], true, callback],
		[['role', callback, true], true, callback],
		[['role', callback, false], false, callback]
	]) {
		class Node {}
		Tree('parent', ...options)(Node.prototype, 'path')
		assert.equal(treeOf(Node, 'path'), 'parent')
		assert.equal(manualTreeOrderOf(Node, 'path'), manualOrder)
		assert.deepEqual(treeHighlightOf(Node, 'path'), { appearance, property: 'role' })
	}
})

test('a tree inherits its highlight until it is redeclared', () => {
	class Highlighted {}
	class Inherited extends Highlighted {}
	class Redeclared extends Highlighted {}
	Tree('parent', 'role')(Highlighted.prototype, 'path')
	Tree('parent', true)(Redeclared.prototype, 'path')

	assert.deepEqual(treeHighlightOf(Inherited, 'path'), { appearance: undefined, property: 'role' })
	assert.equal(treeHighlightOf(Redeclared, 'path'), undefined)
	assert.equal(manualTreeOrderOf(Redeclared, 'path'), true)
})
