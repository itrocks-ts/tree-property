import type { Binary } from '@itrocks/property-type'

export declare class Item
{

	comment:       string
	day:           Date
	firstParent?:  Item
	firstPath?:    Binary
	name:          string
	priority:      number
	secondParent?: Item
	secondPath?:   Binary

}

export declare const table: string
