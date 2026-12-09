import type { ObjectOrType } from '@itrocks/class-type'
import { constructorOf }     from '@itrocks/class-type'
import { representativeOf }  from '@itrocks/class-view'
import { decorate }          from '@itrocks/decorator/property'
import { decoratorOf }       from '@itrocks/decorator/property'
import { Length }            from '@itrocks/length'
import { Binary }            from '@itrocks/property-type'
import { Invisible }         from '@itrocks/property-view'
import { ReadOnly }          from '@itrocks/read-only'
import { ReflectClass }      from '@itrocks/reflect'
import { Reverse }           from '@itrocks/sort'
import { sortOf }            from '@itrocks/sort'
import { AroundDelete }      from '@itrocks/storage-event'
import { AroundSave }        from '@itrocks/storage-event'
import { SkipWrite }         from '@itrocks/store'
import { HTML }              from '@itrocks/transformer'
import { Unique }            from '@itrocks/unique'
import { materializedPath }  from './materialized-path'
import { treePathLength }    from './materialized-path'
import { treeDelete }        from './mysql'
import { treeSave }          from './mysql'
import { isNestedSet }       from './nested-set'
import { nestedSet }         from './nested-set'

type TreeAppearance<Value = unknown> = string | ((value: Value) => string)
type TreeDecorator = <T extends object>(target: T, property: Extract<keyof T, string | symbol>) => void
type TreeHighlightDecorator<Node extends object> = (target: Node, property: Extract<keyof Node, string | symbol>) => void

export interface TreeHighlight
{
	appearance?: TreeAppearance
	property:    string
}

export interface TreeProperty
{
	manualOrder?: boolean
	parent:       string
	property:     string
}

const manualTreeOrder = Symbol('manualTreeOrder')
const tree            = Symbol('tree')
const treeHighlight   = Symbol('treeHighlight')

export function defaultManualTreeOrder(target: ObjectOrType, treePath: string)
{
	const order = storedTreeOrder(target, treePath)
	const paths = new Set([treePath, ...order.map(item => item.path)])
	const extra = [...new Set(representativeOf(target).map(String))]
		.filter(path => !paths.has(path))
		.map(path => ({ descending: false, path }))
	order.splice(
		(order.at(-1)?.path === 'id')
			? order.length - 1
			: order.length,
		0,
		...extra
	)
	return order
}

export function manualTreeOrderOf<T extends object>(target: ObjectOrType<T>, property: string): boolean
{
	return decoratorOf<boolean | undefined, T>(target, property as keyof T, manualTreeOrder) ?? false
}

export function parentTreePath(path: string)
{
	if (!isNestedSet(path)) {
		return materializedPath.parent(path)
	}
	const parent = nestedSet.decode(path).parent
	return (parent === null)
		? ''
		: `nested:${parent}`
}

export function storedTreeOrder(target: ObjectOrType, treePath: string)
{
	const order = new Array<{ descending: boolean, path: string }>()
	for (const property of sortOf(target)) {
		const path = String(property)
		if ((path === treePath) || order.some(item => item.path === path)) continue
		order.push({ path, descending: property instanceof Reverse })
	}
	if (!order.some(item => item.path === 'id')) {
		order.push({ path: 'id', descending: false })
	}
	return order
}

export function Tree(parent: string, manualOrder?: boolean): TreeDecorator
export function Tree(parent: string, highlightProperty: string, manualOrder?: boolean): TreeDecorator
export function Tree<Node extends object, Marker extends keyof Node & string>(
	parent:            string,
	highlightProperty: Marker,
	appearance:        TreeAppearance<NonNullable<Node[Marker]>> | undefined,
	manualOrder?:      boolean
): TreeHighlightDecorator<Node>
export function Tree<Node extends object, Marker extends keyof Node & string>(
	parent:            string,
	manualOrder:       boolean,
	highlightProperty: Marker,
	appearance?:       TreeAppearance<NonNullable<Node[Marker]>>
): TreeHighlightDecorator<Node>
export function Tree<Value>(
	parent: string, highlightProperty: string, appearance: TreeAppearance<Value> | undefined, manualOrder?: boolean
): TreeDecorator
export function Tree<Value>(
	parent: string, manualOrder: boolean, highlightProperty: string, appearance?: TreeAppearance<Value>
): TreeDecorator
export function Tree<Value>(
	parent:                        string,
	orderOrHighlight:              boolean | string = false,
	highlightOrAppearanceOrOrder?: TreeAppearance<Value> | boolean,
	appearanceOrOrder?:            TreeAppearance<Value> | boolean
): TreeDecorator
{
	const leadingOrder      = typeof orderOrHighlight === 'boolean'
	const highlightProperty = leadingOrder ? highlightOrAppearanceOrOrder : orderOrHighlight
	const appearance        = leadingOrder ? appearanceOrOrder            : highlightOrAppearanceOrOrder
	const manualOrder       = leadingOrder ? orderOrHighlight : ((appearance === true) || (appearanceOrOrder === true))

	const highlight = (typeof highlightProperty === 'string')
		? { appearance: (typeof appearance === 'boolean') ? undefined : appearance, property: highlightProperty }
		: undefined

	return <T extends object>(target: T, property: Extract<keyof T, string | symbol>) => {
		if (typeof property !== 'string') {
			throw new TypeError('A tree property must have a string name')
		}
		if (parent === property) {
			throw new TypeError('A tree property must differ from its parent relation')
		}
		decorate<T>(tree, parent)(target, property)
		decorate<T>(manualTreeOrder, manualOrder)(target, property)
		decorate<T>(treeHighlight, highlight)(target, property)

		const type = constructorOf(target)
		AroundDelete(treeDelete)(type)
		AroundSave(treeSave)(type)

		Invisible<T>({ formats: [HTML], exceptInList: true })(target, property)
		Length<T>(treePathLength)(target, property)
		ReadOnly<T>()(target, property)
		SkipWrite<T>()(target, property)
		Unique<T>()(target, property)
	}
}

export function treeHighlightOf<T extends object>(target: ObjectOrType<T>, property: string): TreeHighlight | undefined
{
	return decoratorOf<TreeHighlight | undefined, T>(target, property as keyof T, treeHighlight)
}

export function treeOf<T extends object>(target: ObjectOrType<T>, property: string): string | undefined
{
	return decoratorOf<string | undefined, T>(target, property as keyof T, tree)
}

export function treePathDepth(path: string)
{
	return isNestedSet(path)
		? (nestedSet.decode(path).depth + 1)
		: materializedPath.depth(path)
}

export function treePathKey(path: string)
{
	return isNestedSet(path)
		? `nested:${nestedSet.decode(path).id}`
		: path
}

export function treeProperties<T extends object>(target: ObjectOrType<T>): TreeProperty[]
{
	const trees: TreeProperty[] = []
	for (const property of new ReflectClass(target).properties) {
		if (typeof property.name !== 'string') continue
		const parent = treeOf(target, property.name)
		if (parent === undefined) continue

		if ((property.type.type !== Binary) || !property.type.optional) {
			throw new TypeError(`Use an optional Binary for tree property ${property.name}`)
		}
		const manualOrder = manualTreeOrderOf(target, property.name)
		const tree        = { parent, property: property.name }
		trees.push(manualOrder ? { ...tree, manualOrder } : tree)
	}
	return trees
}

export { materializedPath }      from './materialized-path'
export { treePathLength }        from './materialized-path'
export type { TreeRow }          from './materialized-path'
export { MysqlListSort }         from './mysql-sort'
export { MysqlSort }             from './mysql-sort'
export { moveTree }              from './mysql'
export { rebuildTrees }          from './mysql'
export type { TreeDropPosition } from './mysql'
export { treeDelete }            from './mysql'
export { treeSave }              from './mysql'
export { nestedSet }             from './nested-set'
export { treePathBytes }         from './transformers'
export { treePathValue }         from './transformers'
