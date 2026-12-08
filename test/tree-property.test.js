const assert                                                     = require('node:assert/strict')
const test                                                       = require('node:test')
const { initPrimitiveTransformers }                              = require('@itrocks/core-transformers')
const { lengthOf }                                               = require('@itrocks/length')
const { visibilityOf }                                           = require('@itrocks/property-view')
const { readOnlyOf }                                             = require('@itrocks/read-only')
const { EDIT, LIST, OUTPUT }                                     = require('@itrocks/transformer')
const { HTML, IGNORE, INPUT, JSON, READ, SAVE, SQL, applyTransformer } = require('@itrocks/transformer')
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
