const assert = require('node:assert/strict')
const test   = require('node:test')
const { compose } = require('@itrocks/compose')

if (process.env.ITROCKS_MYSQL_DATABASE) {
	compose(__dirname, { '@itrocks/storage:DataSource': '@itrocks/storage-event' })
}

const config = {
	database:   process.env.ITROCKS_MYSQL_DATABASE,
	host:       process.env.ITROCKS_MYSQL_HOST,
	password:   process.env.ITROCKS_MYSQL_PASSWORD,
	port:       Number(process.env.ITROCKS_MYSQL_PORT || 3306),
	socketPath: process.env.ITROCKS_MYSQL_SOCKET,
	user:       process.env.ITROCKS_MYSQL_USER
}

test('uses the remaining sort criteria and id to calculate a path when reads sort by that path', () => {
	const { bindSqlJoins }           = require('@itrocks/framework/sql-relationships')
	const { reverse, Sort, sortOf }  = require('@itrocks/sort')
	const { Item }                   = require('./mysql-tree.cjs')
	const { MysqlTree }              = require('../cjs/mysql-tree.js')
	const sort                       = sortOf(Item)
	const tree                       = { parent: 'firstParent', property: 'firstPath' }

	bindSqlJoins()
	try {
		Sort('firstPath', reverse('day'), 'name')(Item)
		assert.deepEqual(new MysqlTree({}, Item, tree).order, [
			{ path: 'day', descending: true },
			{ path: 'name', descending: false },
			{ path: 'id', descending: false }
		])
		assert.deepEqual(sortOf(Item).map(String), ['firstPath', 'day', 'name'])

		Sort(reverse('firstPath'))(Item)
		assert.deepEqual(new MysqlTree({}, Item, tree).order, [{ path: 'id', descending: false }])
	}
	finally {
		Sort(...sort)(Item)
	}
})

test('writes, relocates, deletes and rebuilds two MySQL trees atomically', { skip: !config.database }, async () => {
	const {
		initPrimitiveTransformers, initStoreSqlTransformers, setStoreSqlDependencies
	} = require('@itrocks/core-transformers')
	const { bindSqlProjection }                          = require('@itrocks/framework/sql-projection')
	const { Mysql }                                      = require('@itrocks/mysql')
	const { toColumn }                                   = require('@itrocks/rename')
	const { createDataSource, Sort }                     = require('@itrocks/storage')
	const { Store, storeDependsOn }                      = require('@itrocks/store')
	const { IGNORE }                                     = require('@itrocks/transformer')
	const { parentTreePath, treePathDepth, treePathKey } = require('@itrocks/tree-property')
	const { moveTree, rebuildTrees, Tree }               = require('@itrocks/tree-property')
	const { Sort: DefaultSort, sortOf }                  = require('@itrocks/sort')

	bindSqlProjection()
	initPrimitiveTransformers()
	storeDependsOn({ setTransformers: initStoreSqlTransformers, toStoreName: toColumn })
	setStoreSqlDependencies({ ignoreTransformedValue: IGNORE })

	const { Item, table } = require('./mysql-tree.cjs')
	Store(table)(Item)
	const db              = createDataSource({ ...config, engine: '@itrocks/mysql' })
	const adminSource     = new Mysql({ ...config })
	const admin           = await adminSource.connect()
	const save            = values => db.save(Object.assign(new Item(), values))
	const ordered         = () => db.search(Item, {}, new Sort(['firstPath']))
	const names           = async () => (await ordered()).map(row => row.name)

	const checkParent = async (child, parent, path = 'firstPath') => {
		const actual      = (await db.read(Item, child.id))[path]
		const parentValue = parent
			? (await db.read(Item, parent.id))[path]
			: ''
		const expected = parentValue
			? treePathKey(parentValue)
			: ''
		assert.equal(parentTreePath(actual), expected)
		assert.equal(treePathDepth(actual), parentValue ? treePathDepth(parentValue) + 1 : 1)
	}

	try {
		await admin.query(`CREATE TABLE \`${table}\` (
id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
comment VARCHAR(255) NOT NULL,
day DATE NOT NULL,
first_parent_id INT UNSIGNED DEFAULT NULL,
first_path VARBINARY(3000) DEFAULT NULL UNIQUE,
name VARCHAR(255) NOT NULL,
priority BIGINT UNSIGNED NOT NULL,
second_parent_id INT UNSIGNED DEFAULT NULL,
second_path VARBINARY(3000) DEFAULT NULL UNIQUE
) ENGINE=InnoDB`)
		await rebuildTrees(Item, db)
		assert.deepEqual(await names(), [])
		const unsaved = new Item()
		unsaved.firstParent = unsaved
		await assert.rejects(db.save(unsaved), /Circular tree parent relation/)
		assert.equal(unsaved.id, undefined)
		const [z, a] = await Promise.all([save({ name: 'Z' }), save({ name: 'A' })])
		const b      = await save({ name: 'B', firstParent: a, secondParent: z, priority: 1 })
		const c      = await save({ name: 'C', firstParent: a, priority: 1, day: new Date(2026, 1, 1) })
		const leaf   = await save({ name: 'Leaf', firstParent: b })
		assert.deepEqual(await names(), ['A', 'C', 'B', 'Leaf', 'Z'])
		await checkParent(b, z, 'secondPath')
		await checkParent(leaf, b)
		await admin.query(`UPDATE \`${table}\` SET first_path = NULL WHERE id = ?`, [a.id])
		a.firstParent = c
		await assert.rejects(db.save(a), /Circular tree parent relation/)
		await rebuildTrees(Item, db)
		a.firstParent = undefined
		assert.deepEqual(await names(), ['A', 'C', 'B', 'Leaf', 'Z'])

		const previous = (await db.read(Item, b.id)).firstPath
		b.firstPath = 'stale path'
		b.comment = 'Independent field'
		await db.save(b)
		assert.equal(b.firstPath, previous)
		const matchingPaths = await db.select(Item, ['firstPath'], { firstPath: previous })
		assert.deepEqual(matchingPaths.rows.map(row => row.rootId), [b.id])

		b.priority = 0
		await db.save(b)
		assert.deepEqual(await names(), ['A', 'B', 'Leaf', 'C', 'Z'])
		await checkParent(leaf, b)

		b.firstParent = z
		await db.save(b)
		assert.deepEqual(await names(), ['A', 'C', 'Z', 'B', 'Leaf'])
		await checkParent(leaf, b)
		await checkParent(b, z, 'secondPath')

		z.firstParent = leaf
		z.comment = 'Must be rolled back'
		await assert.rejects(db.save(z), /Circular tree parent relation/)
		assert.equal((await db.read(Item, z.id)).comment, '')
		assert.deepEqual(await names(), ['A', 'C', 'Z', 'B', 'Leaf'])

		b.firstParent = undefined
		await db.save(b)
		assert.deepEqual(await names(), ['A', 'C', 'B', 'Leaf', 'Z'])
		await checkParent(b, undefined)

		const formerId = b.id
		await db.delete(b)
		assert.deepEqual(await names(), ['A', 'C', 'Leaf', 'Z'])
		await checkParent(leaf, undefined)
		assert.equal((await db.read(Item, leaf.id)).firstParentId, formerId)

		await rebuildTrees(Item, db)
		assert.deepEqual(await names(), ['A', 'C', 'Leaf', 'Z'])
		await checkParent(leaf, undefined)
		await checkParent(c, a)

		const firstInsert = await save({ name: '1000', priority: 100 })
		const firstRank   = (await db.read(Item, firstInsert.id)).firstPath
		const inserted    = ['1000']
		for (let index = 1; index < 32; index ++) {
			const name = String(1_000 - index).padStart(4, '0')
			inserted.unshift(name)
			await save({ name, priority: 100 })
		}
		assert.deepEqual(await names(), ['A', 'C', 'Leaf', 'Z', ...inserted])
		assert.notEqual((await db.read(Item, firstInsert.id)).firstPath, firstRank)
		await checkParent(c, a)

		const pending = Object.assign(new Item(), { name: 'Rolled back' })
		const leafId  = leaf.id
		await assert.rejects(db.transaction(async () => {
			await db.save(pending)
			assert.ok(pending.id)
			await db.delete(leaf)
			throw new Error('Outer rollback')
		}), /Outer rollback/)
		assert.equal(pending.id, undefined)
		assert.equal(pending.firstPath, undefined)
		assert.equal(leaf.id, leafId)
		assert.deepEqual(await names(), ['A', 'C', 'Leaf', 'Z', ...inserted])

		const [left, right] = await db.withTableLock(Item, () => Promise.all([
			save({ firstParent: a, name: 'Parallel left' }),
			save({ firstParent: a, name: 'Parallel right' })
		]))
		await checkParent(left, a)
		await checkParent(right, a)
		assert.ok((await names()).includes('Parallel left'))
		assert.ok((await names()).includes('Parallel right'))

		const originalSort = sortOf(Item)
		const childNames   = async parent => (await ordered())
			.filter(row => String(row.firstParentId) === String(parent.id))
			.map(row => row.name)
		const grandchild   = await save({ firstParent: right, name: 'Grandchild' })
		DefaultSort('firstPath')(Item)
		Tree('firstParent', true)(Item.prototype, 'firstPath')
		try {
			await rebuildTrees(Item, db, { initializeManualOrder: true })
			assert.deepEqual(await childNames(a), ['C', 'Parallel left', 'Parallel right'])
			const last = await save({ firstParent: a, name: 'Append' })
			assert.deepEqual(await childNames(a), ['C', 'Parallel left', 'Parallel right', 'Append'])

			await moveTree(Item, 'firstPath', right.id, left.id, 'before', db, async parent => {
				assert.equal(String(parent), String(a.id))
			})
			assert.deepEqual(await childNames(a), ['C', 'Parallel right', 'Parallel left', 'Append'])
			await checkParent(grandchild, right)
			await moveTree(Item, 'firstPath', right.id, last.id, 'after', db)
			assert.deepEqual(await childNames(a), ['C', 'Parallel left', 'Append', 'Parallel right'])
			left.name = '# Renamed'
			await db.save(left)
			await rebuildTrees(Item, db)
			assert.deepEqual(await childNames(a), ['C', '# Renamed', 'Append', 'Parallel right'])

			await assert.rejects(
				moveTree(Item, 'firstPath', right.id, grandchild.id, 'child', db), /Circular tree parent relation/
			)
			await assert.rejects(
				moveTree(Item, 'firstPath', right.id, z.id, 'child', db, async () => { throw new Error('Forbidden') }),
				/Forbidden/
			)
			await checkParent(right, a)
			await moveTree(Item, 'firstPath', right.id, z.id, 'child', db)
			await checkParent(right, z)
			await checkParent(grandchild, right)
			await moveTree(Item, 'firstPath', right.id, z.id, 'after', db)
			await checkParent(right, undefined)
			await checkParent(grandchild, right)

			const beforeRebalance = (await db.read(Item, left.id)).firstPath
			const inserted        = []
			for (let index = 0; index < 32; index ++) {
				const entry = await save({ firstParent: a, name: `Manual ${index}` })
				inserted.unshift(entry.name)
				await moveTree(Item, 'firstPath', entry.id, left.id, 'after', db)
			}
			assert.notEqual((await db.read(Item, left.id)).firstPath, beforeRebalance)
			assert.deepEqual(await childNames(a), ['C', '# Renamed', ...inserted, 'Append'])
		}
		finally {
			DefaultSort(...originalSort)(Item)
			Tree('firstParent')(Item.prototype, 'firstPath')
		}
	}
	finally {
		await db.close()
		await admin.query(`DROP TABLE IF EXISTS \`${table}\``)
		await adminSource.close()
	}
})
