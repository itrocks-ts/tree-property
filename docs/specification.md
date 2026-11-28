# tree-property specification

[Version française](specification.fr.md)

This document covers the model, storage and maintenance of object hierarchies. The tree-list specification
covers rendering, filtering and shared acceptance testing.

The numbered sections reflect the original brief. The section on Nested Set records the later extension
and describes the current scope.

## 1. Objective

Represent and display business objects with a recursive parent relationship as a tree.

The first use case is a project management application where projects and tickets are the same kind of
object. A ticket can contain subtickets, with no functional limit on the number of levels.

The feature must work independently of this use case and efficiently handle tens of thousands of objects,
such as 60,000 tickets.

## 2. Development principles

Before implementation, review the existing it.rocks packages, their conventions, extension points and
interactions. Apply these principles.

- Favour the simplest implementation that meets the requirements.
- Write readable, robust, maintainable code with clear boundaries.
- Use precise terminology consistent with the framework.
- Give each component a clear responsibility.
- Keep abstractions, interfaces and levels of indirection to a minimum.
- Reuse existing features and extension points.
- Avoid premature generalisation and complexity for hypothetical requirements.
- Minimise changes to existing packages.
- Follow it.rocks development, documentation and testing conventions.

Preserve robustness, readability and data consistency while keeping the implementation simple.

- Implement the features explicitly agreed in this specification.
- Keep additional features and anticipated future needs outside the implementation.
- Submit new functional requirements for approval before implementing them.
- Distinguish implementation decisions from functional decisions, which belong to the project owner.

## 3. Package organisation

Create two separate, optional packages.

### `@itrocks/tree-property`

Defines tree properties, calculates their data and maintains it during object persistence. The package
must be independent of list rendering.

### `@itrocks/tree-list`

An optional extension of `@itrocks/list` that renders hierarchies in lists and integrates with existing
list features. It uses `@itrocks/tree-property`.

## 4. Declaring a tree on a business object

A tree uses two properties explicitly declared on the business class.

- A relation to the parent object.
- A property containing the computed data needed to display and sort the tree.

Apply the `Tree` decorator from `@itrocks/tree-property` to the computed property. Pass the name of the
parent relation to the decorator.

```ts
import type { Binary } from '@itrocks/property-type'

class Ticket
{
	parent?: Ticket

	@Tree('parent')
	tree?: Binary
}
```

The tree property is optional and typed as `Binary`. The decorator declares its maximum length and
uniqueness.

### 4.1. Explicit properties

Declare both properties on the business class. Keep the existing reflection, property declaration and
database schema generation mechanisms. The decorator uses the declared property, and the feature
requires no general-purpose mechanism for implicit or virtual properties.

### 4.2. Naming

A tree property may have any valid name. The name `tree` is one possible convention. The argument to
`Tree` identifies the parent property.

### 4.3. Multiple trees

A class may declare several independent trees.

```ts
import type { Binary } from '@itrocks/property-type'

class Item
{
	functionalParent?: Item

	@Tree('functionalParent')
	functionalTree?: Binary

	organizationalParent?: Item

	@Tree('organizationalParent')
	organizationalTree?: Binary
}
```

Each tree has its own computed values, storage and maintenance. Operations on one tree must preserve
the other trees.

### 4.4. Metadata

Use `@itrocks/decorator` and the existing reflection mechanisms to declare, store and read the metadata
associated with `Tree`. Keep metadata in that existing system.

## 5. The `@itrocks/tree-property` package

### 5.1. Responsibilities

The package provides the following.

- The `Tree` decorator and the association between a tree property and its parent property.
- Computation and maintenance of tree data when objects change, including descendant paths.
- Cycle prevention.
- Transformers for MySQL storage.
- Reconstruction of existing tree data.

### 5.2. Changing the parent property

The decorator must support the required behaviour when the parent changes, for example through a
setter if that fits the framework. Keep in-memory assignments separate from database operations.
Assigning a property must leave writes to the appropriate persistence operation. Preserve the existing
behaviour of the affected properties.

### 5.3. MySQL integration

The package provides the transformers required to persist and maintain tree data in MySQL. Use the
existing it.rocks transformation and extension mechanisms.

MySQL Maintainer creates the column from the tree property declared by the business class. Provide
indexes suited to the required sorting and search operations.

Keep tree-specific knowledge outside MySQL Maintainer, reflection and other core packages. Any required
change to one of these packages must be minimal, generic and justified.

### 5.4. Data consistency

Maintain consistency when creating a root or child, changing a parent, moving a branch, changing a
sort property, deleting an object or rebuilding a tree.

Use transactions where updates span multiple objects and require atomicity. Concurrent access must
preserve valid paths and compatible positions. Reject cycles, including self-parenting and moving an
object under one of its descendants.

Follow the framework's existing deletion and relationship rules. Keep cascade deletion and automatic
reparenting of children outside the scope of this feature.

## 6. Tree maintenance algorithm

### 6.1. Isolating the algorithm

Isolate computation and maintenance behind a clearly defined port in line with hexagonal
architecture. Provide one concrete implementation for the first release. The port should allow later
experiments or replacement while preserving the `Tree` decorator, business classes and list behaviour.

One port and one implementation should suffice initially. Introduce a `Strategy` class, factory,
algorithm registry or other abstraction only when there is a demonstrated need. Define the operations
on the port after reviewing implementation requirements and it.rocks conventions.

### 6.2. Initial algorithm — Materialized Path

The initial implementation uses Materialized Path. Each object stores a value representing its path
from the root. The value must support the following operations.

- Restore tree order with an SQL sort.
- Identify the relationships needed for rendering.
- Find descendants efficiently.
- Limit the updates required when the hierarchy changes.

Object identifiers in it.rocks are integers. Sibling order follows the class's business sort order, so
path construction needs more information than object identifiers alone.

### 6.3. Sibling order

Order siblings using the class sort order and the existing `Sort` decorator and `sortOf` function. The
order can use text, dates, numbers, several properties and the configured direction of each property.
Apply the same rules to roots. Use a deterministic tie-breaker for objects with equal sort values.

An ascending SQL sort on the tree value must reproduce the full hierarchy, with each parent before its
descendants.

### 6.4. Numbering positions

One possible approach assigns each object a position among siblings and builds its materialised path
from the successive positions. Spaced positions such as 1,000, 2,000 and 3,000 allow insertions between
existing positions without renumbering every time. Renumbering the affected positions may be needed
when the available space runs out.

This is the preferred starting point. Choose a simple, robust implementation after assessing storage
constraints, SQL operations and existing mechanisms.

### 6.5. Storage format

The implementation chooses the exact path format. It must provide consistent SQL ordering, unambiguous
levels, efficient descendant lookup, suitable indexing, enough depth for the intended uses and
efficient path maintenance. Account for MySQL column types, index key lengths and collations. Expose
encoding details to other packages only where necessary.

### 6.6. Write performance

Ordinary creates and updates should operate locally. Skip recomputation when neither the parent
relation nor the order changes. When an object changes position or parent, update only the affected
objects. Use set-based SQL operations where appropriate to avoid loading and saving descendants one
at a time.

Moving a large branch can require many updates. Keep the cost proportional to the move.

### 6.7. Rebuilding trees

Provide a mechanism that rebuilds tree data from parent relations and the business sort order. It must
support initialising existing objects, repairing inconsistent data, rebuilding after a class sort
change and migrating to a different algorithm or storage format. Keep complex automatic migration
between algorithms outside the initial implementation.

## Decisions agreed during development

- The tree column comes from the `Binary` property declared on the business class. Schema reflection
  recognises its type and the length and uniqueness declared by `@Tree`.
- The adapter uses the generic nested transactions in `@itrocks/mysql`, following the design explored
  in Boust. Transactions and locks live in separate modules in `@itrocks/mysql`. Nested calls share the
  connection and transaction. A nested failure invalidates the enclosing transaction.
- The named lock applies to the table derived from the `@Store` class in the target database. A
  renumbering must finish before another operation changes the ranks. The lock lasts for the operation
  or its enclosing transaction and has a bounded wait.
- Ordinary writes use a short transaction. Renumbering and its path updates commit together. Readers
  see the previously committed paths until the new order is published.
- A `VARBINARY(3000)` stores the segments. Each segment uses one or three bytes depending on its rank.
  The target gap of 256 does not increase segment width and gives way to the space actually available
  for insertion between neighbours. The package encapsulates parent and depth calculations.
  [Materialized Path](../src/materialized-path.ts) · [SQL transformers](../src/transformers.ts)

## Adding Sparse Nested Set

The current scope covers two storage implementations. Materialized Path remains available. Nested Set
assigns left and right bounds to each object. The left bound controls SQL order, and a descendant's
bounds fall within its ancestor's bounds. Spaced intervals reserve room for inserts and moves. Both
formats must produce the same parent relations and business order.

Select the algorithm by enabling its import and export in `algorithm.ts`. Both implementations use the
same persistence port, explicit tree property and column generated by MySQL Maintainer. Business model
and List configuration stay the same. After switching implementations, use `rebuildTrees` to rebuild
from parent relations and the business sort order. Coordinate stopping writes in the old format,
deployment and rebuilding before writes resume. [Algorithm selection](../src/algorithm.ts)

Nested Set uses a 24-byte binary record for the interval and the information needed for reading. The
codec reserves 48 bits per bound, 32 bits per identifier and 24 bits for depth. The package accessors
give the renderer the stable object key, the parent key and depth. Materialized Path exposes the same
information through prefix-derived keys. Sorting, maintenance and encoding belong to tree-property.
[Nested Set codec](../src/nested-set.ts) · [Nested Set adapter](../src/mysql-nested-tree.ts)

### Comparison on the same tree

| Operation        | Materialized Path            | Sparse Nested Set          | Measurement                      |
| ---------------- | ---------------------------- | -------------------------- | -------------------------------- |
| List read        | Sort the binary path column  | Sort by left bound         | Early and late batches, indexes  |
| Descendant query | Prefix range                 | Left bounds within parent  | Plan and rows examined           |
| Sibling change   | Rank and renumber siblings   | Allocate and repack range  | Reads, writes, queries and lock  |
| Subtree move     | Rewrite the branch prefix    | Move bounds and check gaps | Moves with and without space     |
| Rebuild          | Derive ranks and paths       | Derive bounds and metadata | Time, writes and resulting order |
| Size and depth   | One to three bytes per level | 24 bytes per object        | Balanced, deep and wide trees    |

For list reads, check index use with and without filters and measure the first batch and a batch at a
large offset. For descendant reads, vary branch size. For sibling changes, record lock duration up to
commit, as well as the affected rows and number of queries. A subtree move must cover both a destination
with sufficient room and one that requires redistribution. Rebuild both variants from the same parent
relations and sort keys and verify that the resulting orders are identical. Measure actual path
lengths on balanced trees, deep chains and wide sibling groups. Materialized Path has a column size
limit, while Nested Set has finite bounds and reserved intervals.

Compare about 60,000 objects in the same database. Rebuild each variant before measuring. Repeat with a
balanced tree, a very wide sibling group, a deep branch and a sequence of real moves. Measure how long a
second writer blocks and check invariants after rollback. For each move, compare the rows changed
inside and outside the branch. Reserved space reduces some reallocations. The result depends on tree
shape and the write workload.

## 11. Tests

Write automated tests in line with existing it.rocks practices.

### 11.1. tree-property tests

Cover the following cases.

- An empty tree, a single root, multiple roots and several levels.
- Sibling order from `Sort` and `sortOf`, multiple sort criteria and ties.
- Insertion before, after and between existing siblings.
- Changes to properties that affect the sort and to properties that leave it unchanged.
- Relocation of a leaf or a whole branch, promotion of a child to a root and reparenting of a root.
- Cycle prevention and deletion under the existing persistence rules.
- Complete reconstruction, transaction consistency and independent trees on a single class.

### 11.3. Performance

Evaluate a representative dataset of about 60,000 objects. Measure initial list loading, incremental
loading, insertion, changes to a sort property, branch moves and full reconstruction. Verify MySQL
index use and check that ordinary operations avoid unnecessary full-tree scans.

The aim is to assess suitability for large datasets and identify limits before further optimisation.
This stage sets no numerical execution-time target.

## 12. Development sequence

1. Review the existing it.rocks architecture and extension points.
2. Identify reusable packages and features.
3. Define the minimal contract for the tree computation and maintenance port.
4. Implement `@itrocks/tree-property`.
5. Implement and test MySQL storage and path maintenance.
6. Validate algorithm behaviour and performance.
7. Implement `@itrocks/tree-list` using List's extension points.
8. Test rendering, sorting, filters and continuous scrolling.
9. Check existing packages for regressions.
10. Document the two packages according to it.rocks conventions.

Present the problem and alternatives before making a substantial change to a core package, adding a
major abstraction or revisiting a functional decision.

## Critical review

### High priority

- **Renumbering siblings with short paths.** A development version chose the same temporary prefix for
  all old paths of the same length below five bytes. Two siblings with three-byte paths could then
  collide on the unique index. Force that case in acceptance tests, including descendants, and compare
  paths and business order after renumbering. [MySQL adapter](../src/mysql-tree.ts)
- **Parallel writes in one transaction.** Parallel business calls in the same context can reuse a
  named lock. Connection isolation alone cannot establish the order of their reads and writes on the
  shared connection. Test two simultaneous inserts or moves in an existing transaction, and test
  their sequencing after a failure.
- **Rollback of the enclosing transaction.** Check in-memory consistency when a write succeeds and
  the calling transaction then throws an exception. An identifier or path retained on a rolled-back
  insert can cause its next save to fail. [Adapter](../src/mysql.ts)

The final MySQL acceptance test covers rebalancing, two concurrent saves under the same class lock,
and restoration of identifiers and paths after an outer rollback. It passes with both algorithms.
[Integration test](../test/mysql-tree.test.js)

### Operating limits to assess

- **Indexes and depth.** In Materialized Path, 3,000 bytes allow between 1,000 and 3,000 levels
  depending on segment length. Nested Set stores depth in a fixed-width part of the node record.
  Interval capacity and reserved space per branch are separate limits. A move can lengthen every path
  in a branch. Test a chain close to the limit and a move that would exceed it. Indexing the full
  column requires compatible InnoDB settings. MySQL specifies 3,072 bytes for 16 KiB pages with
  `DYNAMIC` or `COMPRESSED`, 1,536 or 768 bytes for smaller page sizes, and 767 bytes for `COMPACT`
  or `REDUNDANT`. [InnoDB limits](https://dev.mysql.com/doc/refman/8.0/en/innodb-limits.html)
- **High contention.** A normal move rewrites descendants by prefix range. Renumbering can read the
  whole sibling group and move each modified prefix twice. Rebuilding processes the entire table in
  write batches. In addition to a balanced tree, measure the widest expected sibling group, lock
  duration, the second writer's wait and the `EXPLAIN` plans. [MySQL adapter](../src/mysql-tree.ts)
- **Comparing formats.** With Nested Set and enough reserved space, intervals outside the branch can
  stay in place. A move may still update each descendant. When reservations fill up, the rewrite may
  reach an ancestor with enough space or rebuild the entire forest at the root. A fixed 24-byte
  record is smaller than materialised paths longer than 24 bytes. Short paths often use less space.
  [Nested Set adapter](../src/mysql-nested-tree.ts)
- **Interval integrity.** The unique index covers the whole binary record. Two Nested Set objects with
  equal left bounds can still have distinct records if their identifiers differ. After concurrent
  writes and recovery, check that bounds are unique, descendants are enclosed by their ancestors and
  neighbouring branches do not overlap. [Nested Set codec](../src/nested-set.ts)
- **Ordering that depends on related objects.** The adapter rereads sort keys when the tree object is
  saved. An independent save of a related target does not reach the tree adapter. Define the
  supported relation paths and test this case or document when to rebuild.
  [Writing a tree object](../src/mysql.ts)
- **Initialisation.** Existing objects need a rebuild when `@Tree` is introduced or the business order
  or path format changes. When an operation starts inside an outer transaction, the schema must
  already be in place to preserve commit and rollback guarantees.

## Comparison on 60,000 tickets

Both runs use the same synthetic dataset of 60,000 tickets, up to 107 levels deep, on MySQL 8.0.46 with
InnoDB. Each method ran once. The storage figures measure path values and exclude indexes.

| Measurement               | Materialized Path | Sparse Nested Set |
| ------------------------- | ----------------: | ----------------: |
| First HTTP list response  |             57 ms |             59 ms |
| Read 7,999 descendants    |           3.47 ms |           3.38 ms |
| Move that branch          |            103 ms |            798 ms |
| Paths rewritten inside    |             7,999 |             7,999 |
| Paths rewritten outside   |                 0 |             9,999 |
| Full rebuild              |            1.77 s |            2.68 s |
| Mean path size            |        14.1 bytes |          24 bytes |
| Maximum path size         |         121 bytes |          24 bytes |

The test moved the same branch to an occupied destination. Nested Set relabelled the destination
because the interval was too small. Both methods used the index for the descendant read and the first
batch. The last batch incurred the cost of List's large-offset feed. Browser testing verified
continuity of branch lines, and the MySQL acceptance test checked cycles and concurrent access.

Materialized Path is Ticket's default. Nested Set remains useful when paths frequently exceed
24 bytes and the destinations have enough interval space.
