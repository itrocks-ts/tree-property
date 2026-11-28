import type { Binary } from '@itrocks/property-type'

export class Item
{

	firstParent?:  Item
	firstPath?:    Binary
	secondParent?: Item
	secondPath?:   Binary

}
