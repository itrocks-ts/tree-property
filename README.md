# tree-property

Maintains indexed tree data for recursive business object relationships.

## Declare a tree

```ts
import { Representative } from '@itrocks/class-view'
import type { Binary }    from '@itrocks/property-type'
import { Sort }           from '@itrocks/sort'
import { Store }          from '@itrocks/store'
import { Tree }           from '@itrocks/tree-property'

@Representative('subject')
@Sort('subject')
@Store()
export class Ticket
{
	parent?: Ticket
	subject = ''

	@Tree('parent')
	tree?: Binary
}
```

Use the optional `Binary` type for the calculated property and give `Tree` the name of an explicit parent relation.
The path uses [`@ReadOnly()`](https://github.com/itrocks-ts/read-only) to ignore submitted values by default.
The standard edit and detail views omit the path property. Lists can render it as a hierarchy with `@itrocks/tree-list`.
Assigning the parent changes the object in memory. Saving it through the MySQL data source updates the path
and any affected descendants. Use separate path properties for independent hierarchies.

Use `@Tree('parent', true)` to keep a user-defined sibling order in that tree. New records and records that change
parent go after the destination parent's existing children. The tree column reads the stored path in this mode.
The manual order argument defaults to `false` for automatic order.

`moveTree(Type, treeProperty, id, targetId, position, source?, authorize?)` moves an existing branch. Position is
`'child'`, `'before'` or `'after'`. A sibling position takes the target's parent and places the branch relative to
the target in manual mode. The optional asynchronous `authorize(parentId)` callback runs inside the transaction
before the write. It receives `null` for the root group.

### Highlight nodes in tree lists

Give `@Tree` a property to mark nodes in the tree column rendered by `@itrocks/tree-list`.
With `@Tree('parent', 'outlineRole')`, the column uses its default highlight when `outlineRole` has a value.
An optional appearance can be a CSS class, a CSS style or a callback that returns either.
The callback receives the marked property's value. A string containing `:` is an inline style.

```ts
@Tree('parent', 'outlineRole', 'project')
@Tree('parent', 'outlineRole', 'color: red; font-weight: bold;')
@Tree('parent', 'outlineRole', role => `color: ${role.color}; font-weight: bold;`)
```

To combine highlighting with manual order, place the boolean just after the parent property or at the end.
The two forms below are equivalent.

```ts
@Tree('parent', true, 'outlineRole', 'project')
@Tree('parent', 'outlineRole', 'project', true)
```

## Configure MySQL

Storing and maintaining tree paths requires a MySQL data source provided by `@itrocks/mysql`.

The framework automatically enables the [storage events](https://github.com/itrocks-ts/storage-event) supplied
by the package dependency on the configured data source.

`@Tree` declares the length and uniqueness of the path. The application's schema maintenance creates the column
and unique index from the model. Existing records initially have null paths.
Use the configured data source to populate or reconstruct the paths after introducing a tree or changing its sort.

```ts
import { rebuildTrees } from '@itrocks/tree-property'

await rebuildTrees(Ticket)
```

Pass another MySQL data source as the second argument to override the application's main data source.
Rebuilding retains manual order from existing paths. Use `rebuildTrees(Ticket, undefined,
{ initializeManualOrder: true })` to initialise manual order from the class sort and representative fields.

## Storage and maintenance

MySQL stores tree data in a nullable indexed `VARBINARY(3000)` column. This index size requires InnoDB tables
with a 16 KiB page size and a row format supporting 3072-byte keys. MySQL sorts the stored bytes in ascending
tree order and in descending reverse tree order. Keep the in-memory string opaque.

Use `@Sort('treePath', 'subject')` to read records in tree order by default and order siblings by subject.
The storage adapter skips the path it is calculating and uses the remaining class sort criteria, with the row id
to break ties.
A branch move updates affected descendants.
A cooperative lock on the store coordinates writers, and the transaction publishes the updated
paths together. If deletion leaves dangling parent references under the normal persistence rules, those objects
are shown in root order while their stored parent references are preserved.

### Sort siblings at read time

To enable dynamic sorting in an it.rocks application using MySQL, add this composition to `config.yaml`.

```yaml
compose:
  '@itrocks/sql-build:ProjectionSort': '@itrocks/tree-property:MysqlSort'
  '@itrocks/tree-list:TreeListSort': '@itrocks/tree-property:MysqlListSort'
```

The second entry passes all requested list criteria to the query. Include it when the application uses
`@itrocks/tree-list`.
The default configuration reads the indexed stored paths. The optional composition computes new positions at read time
and preserves each tree criterion's position in the requested order. Following criteria set the order of siblings.
Missing `@Representative` fields are appended in declaration order before the identity tie-breaker, even when the
request already has secondary criteria. For example, `description DESC, treePath, number DESC` on a class with
`@Representative('number', 'subject')` orders by description first, followed by the calculated tree key, number,
subject and identity. The explicitly chosen direction of `number` is preserved.

When the requested sibling criteria, directions and identity tie-breaker match the stored order, the query sorts
directly on the stored path. Rebuild the paths after changing the class sort criteria so they reflect that order.

In a list, select a sibling criterion and then select the tree column. The query calculates the order before paging,
so changing the list order requires no path rebuild. Reversing the tree column puts descendants before their parents
and preserves the direction of the sibling criteria.

Dynamic sorting uses MySQL's `utf8mb4_0900_bin` collation to compare complete paths without increasing the session's
`max_sort_length`. This collation is available in MySQL 8.0.17 and later.

## Select the storage algorithm

Materialized Path uses one or three bytes per level and updates descendants by path prefix. Sparse Nested Set
uses 24 bytes per node and moves an interval when the destination has space. If that space is insufficient,
it repacks the branch or relabels a larger subtree. Each uses a spacing of up to 256 positions for its usual
allocation. See [the comparison on 60,000 tickets](docs/specification.md#comparison-on-60000-tickets).

To change algorithms, select the matching import and export in [`src/algorithm.ts`](src/algorithm.ts), rebuild the package,
restart the application, and run `rebuildTrees(Type)` for each affected class before serving tree writes. The
database schema is shared by both codecs. A change to a related object that affects a tree's sort through a property
path also requires reconstruction of the affected tree.

`treeOf(type, property)` returns the associated parent relation. `treeHighlightOf(type, property)` returns the
highlight property and its optional appearance, or `undefined` when highlighting is absent.
`treePathKey(path)`, `parentTreePath(path)` and `treePathDepth(path)` expose the key, parent key and level count
for presentation.
