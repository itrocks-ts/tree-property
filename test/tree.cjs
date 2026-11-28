const { File }  = require('@itrocks/class-file')
const { Store } = require('@itrocks/store')
const { Tree }  = require('@itrocks/tree-property')

class Item
{

	firstParent
	firstPath
	secondParent
	secondPath

}

File(__filename)(Item)
Store()(Item)
Tree('firstParent')(Item.prototype, 'firstPath')
Tree('secondParent')(Item.prototype, 'secondPath')

module.exports = { Item }
