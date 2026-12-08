import type { ObjectOrType } from '@itrocks/class-type'
import { constructorOf }     from '@itrocks/class-type'
import { decorate }          from '@itrocks/decorator/property'
import { decoratorOf }       from '@itrocks/decorator/property'
import { Length }            from '@itrocks/length'
import { Binary }            from '@itrocks/property-type'
import { Invisible }         from '@itrocks/property-view'
import { ReadOnly }          from '@itrocks/read-only'
import { ReflectClass }      from '@itrocks/reflect'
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

export interface TreeProperty
{

	parent:   string
	property: string

}

const tree = Symbol('tree')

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

export function Tree(parent: string)
{
	return <T extends object>(target: T, property: Extract<keyof T, string | symbol>) => {
		if (typeof property !== 'string') {
			throw new TypeError('A tree property must have a string name')
		}
		if (parent === property) {
			throw new TypeError('A tree property must differ from its parent relation')
		}
		decorate<T>(tree, parent)(target, property)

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
		trees.push({ parent, property: property.name })
	}
	return trees
}

export { materializedPath } from './materialized-path'
export { treePathLength }   from './materialized-path'
export type { TreeRow }     from './materialized-path'
export { nestedSet }        from './nested-set'
export { treePathBytes }    from './transformers'
export { treePathValue }    from './transformers'
