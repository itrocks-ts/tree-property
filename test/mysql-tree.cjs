const { File }           = require('@itrocks/class-file')
const { Representative } = require('@itrocks/class-view')
const { reverse }        = require('@itrocks/sort')
const { Sort }           = require('@itrocks/sort')
const { Store }          = require('@itrocks/store')
const { Tree }           = require('@itrocks/tree-property')

const table = `tree_test_${process.pid}_${Date.now()}`

class Item
{

	comment = ''
	day     = new Date(2026, 0, 1)
	firstParent
	firstPath
	name     = ''
	priority = 0
	secondParent
	secondPath

}

File(__filename)(Item)
Representative('name')(Item)
Sort('priority', reverse('day'), 'name')(Item)
Store(table)(Item)
Tree('firstParent')(Item.prototype, 'firstPath')
Tree('secondParent')(Item.prototype, 'secondPath')

module.exports = { Item, table }
