const assert = require('node:assert/strict')
const test   = require('node:test')
const { compose } = require('@itrocks/compose')

compose(__dirname, {
	'@itrocks/sql-build:ProjectionSort': '@itrocks/tree-property:MysqlSort'
})

const { Representative } = require('@itrocks/class-view')
const { bindSqlProjection } = require('@itrocks/framework/sql-projection')
const { Mysql } = require('@itrocks/mysql')
const { reverse } = require('@itrocks/sort')
const { Select } = require('@itrocks/sql-build')
const { Limit, Sort } = require('@itrocks/storage')
const { Tree } = require('@itrocks/tree-property')
const { Item, table } = require('./mysql-tree.cjs')

const config = {
	database:   process.env.ITROCKS_MYSQL_DATABASE,
	host:       process.env.ITROCKS_MYSQL_HOST,
	password:   process.env.ITROCKS_MYSQL_PASSWORD,
	port:       Number(process.env.ITROCKS_MYSQL_PORT || 3306),
	socketPath: process.env.ITROCKS_MYSQL_SOCKET,
	user:       process.env.ITROCKS_MYSQL_USER
}

bindSqlProjection()
Representative('name', 'priority')(Item)

test('ordinary reads keep the same SQL when the tree sort is composed', () => {
	const query = new Select(Item, ['name'], { name: 'B' }, {
		limit: 5, orderBy: [{ path: 'name', descending: true }]
	}).buildProjection()
	assert.equal(query.sql, `SELECT \`t0\`.\`id\` AS \`p0\`, \`t0\`.\`name\` AS \`p1\`
FROM \`${table}\` AS \`t0\`
WHERE \`t0\`.\`name\` = ?
ORDER BY \`t0\`.\`name\` DESC, \`t0\`.\`id\` ASC
LIMIT ?`)
	assert.deepEqual(query.values, ['B', 5])
})

test('manual tree sorting uses the indexed path even with representative and secondary fields', () => {
	Tree('firstParent', true)(Item.prototype, 'firstPath')
	try {
		const query = new Select(Item, ['name'], {}, { orderBy: [
			{ path: 'firstPath', descending: true }, { path: 'comment' }
		] }).buildProjection()
		assert.match(query.sql, /^SELECT /)
		assert.match(query.sql, /ORDER BY `t0`\.`first_path` DESC, `t0`\.`comment` ASC, `t0`\.`id` ASC$/)
	}
	finally {
		Tree('firstParent')(Item.prototype, 'firstPath')
	}
})

test('a tree sort matching the stored order uses the ordinary projection', () => {
	const query = new Select(Item, ['name'], { comment: 'a' }, { limit: 5, orderBy: [
		{ path: 'comment' }, { path: 'firstPath' }, { path: 'priority' }, { path: 'day', descending: true }
	] }).buildProjection()
	assert.match(query.sql, /^SELECT /)
	assert.ok(query.sql.endsWith('ORDER BY `t0`.`comment` ASC, `t0`.`first_path` ASC, '
		+ '`t0`.`priority` ASC, `t0`.`day` DESC, `t0`.`id` ASC\nLIMIT ?'))
	assert.deepEqual(query.values, ['a', 5])
})

test('reverse traversal reuses the stored path only when the sibling order also matches', () => {
	const orderBy = [
		{ path: 'firstPath', descending: true }, { path: 'priority', descending: true },
		{ path: 'day' }, { path: 'name', descending: true }, { path: 'id', descending: true }
	]
	const query = criteria => new Select(Item, ['name'], {}, { orderBy: criteria }).buildProjection().sql
	assert.match(query(orderBy), /^SELECT /)
	assert.match(query(orderBy.slice(0, -1)), /^WITH RECURSIVE /)
	assert.match(query(orderBy.map(order => order.path === 'priority' ? { path: 'priority' } : order)), /^WITH RECURSIVE /)
})

test('tree ordering stays at its requested priority and appends only missing representative fields', () => {
	const query = new Select(Item, ['name'], {}, { orderBy: [
		{ path: 'comment' }, { path: 'firstPath' }, { path: 'name', descending: true }
	] }).buildProjection()
	assert.equal(query.sql.split('\n').at(-1), 'ORDER BY `t0`.`comment` ASC, `sort1_paths`.path ASC, '
		+ '`t0`.`name` DESC, `t0`.`priority` ASC, `t0`.`id` ASC')
	assert.match(query.sql, /COLLATE utf8mb4_0900_bin/)
	assert.doesNotMatch(query.sql, /max_sort_length|ORDER BY `t0`\.`id` ASC\n\) AS source/)
})

test('MySQL orders sibling branches before filtering and paging without writing stored paths', {
	skip: !config.database
}, async () => {
	const mysql      = new Mysql(config)
	const connection = await mysql.connect()
	const ids        = async (sort, search = {}, limit) => {
		const options = [new Sort(sort)]
		if (limit) options.push(limit)
		const result = await mysql.select(Item, ['name'], search, options)
		return result.rows.map(row => row.rootId)
	}

	try {
		await connection.query(`CREATE TABLE \`${table}\` (
	id INT UNSIGNED PRIMARY KEY,
	comment VARCHAR(255) NOT NULL,
	first_parent_id INT UNSIGNED,
	first_path VARBINARY(3000),
	name VARCHAR(255) NOT NULL,
	priority INT UNSIGNED NOT NULL
) ENGINE=InnoDB`)
		await connection.query(`INSERT INTO \`${table}\` VALUES
(1, 'a', NULL, NULL, 'Z', 2),
(2, 'b', NULL, NULL, 'A', 1),
(3, 'a', 1,    NULL, 'C', 1),
(4, 'a', 2,    NULL, 'X', 1),
(5, 'b', 1,    NULL, 'B', 2),
(6, 'c', 999,  NULL, 'M', 1)`)

		assert.deepEqual(await ids(['firstPath']), [2, 4, 6, 1, 5, 3])
		assert.deepEqual(await ids(['firstPath', reverse('priority')]), [1, 5, 3, 2, 4, 6])
		assert.deepEqual(await ids(['comment', 'firstPath', reverse('name')]), [1, 3, 4, 5, 2, 6])
		assert.deepEqual(await ids([reverse('firstPath'), reverse('priority')]), [5, 3, 1, 4, 2, 6])
		assert.deepEqual(await ids(['firstPath'], { comment: 'a' }, new Limit(2, 1)), [1, 3])

		const deep   = Array.from({ length: 1_020 }, (_value, index) => 1_029 - index)
		const tuples = deep.map(() => "(?, 'deep', ?, NULL, 'Deep', 0)").join(', ')
		await connection.query(`INSERT INTO \`${table}\` VALUES ${tuples}`,
			deep.flatMap((id, index) => [id, deep[index - 1] ?? null]))
		assert.deepEqual(await ids(['firstPath'], { comment: 'deep' }), deep)
		assert.deepEqual(await connection.query(`SELECT id FROM \`${table}\` WHERE first_path IS NOT NULL`), [])
	}
	finally {
		await connection.query(`DROP TABLE IF EXISTS \`${table}\``)
		await mysql.close()
	}
})
