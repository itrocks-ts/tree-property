import type { Type }             from '@itrocks/class-type'
import type { Identifier }       from '@itrocks/storage'
// import { NestedSetMysqlTree } from './mysql-nested-tree'
import { MysqlTree }             from './mysql-tree'
import type { TreeProperty }     from './tree-property'

export type TreePlacement = {
	position: 'after' | 'before'
	sibling:  Identifier
} | { position: 'child' }

export type TreeState = {
	id:     Identifier
	parent: Identifier | null
	path:   string | undefined
	values: unknown[]
}

type TreeStorageConstructor = new (connection: TreeConnection, type: Type, tree: TreeProperty) => TreeStorage

export interface TreeConnection
{
	query<T = unknown>(sql: string, values?: readonly unknown[]): Promise<T>
}

export interface TreeStorage
{
	readonly table: string

	children(id: Identifier): Promise<Identifier[]>
	move(before: TreeState | undefined, after: TreeState, reclassify?: boolean, placement?: TreePlacement): Promise<string>
	rebuild(initializeManualOrder?: boolean): Promise<void>
	state(id: Identifier): Promise<TreeState | undefined>

}

export const TreeStorage: TreeStorageConstructor = MysqlTree
// export const TreeStorage: TreeStorageConstructor = NestedSetMysqlTree
