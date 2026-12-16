exports.up = function (knex) {
	return knex.schema
		.alterTable('priorities', (table) => {
			table.string('code', 50).unique();
		})
		.alterTable('statuses', (table) => {
			table.string('code', 50).unique();
		})
		.alterTable('profiles', (table) => {
			table.string('code', 50).unique();
		})
		.alterTable('permissions', (table) => {
			table.string('code', 50).unique();
		});
};

exports.down = function (knex) {
	return knex.schema
		.alterTable('priorities', (table) => {
			table.dropColumn('code');
		})
		.alterTable('statuses', (table) => {
			table.dropColumn('code');
		})
		.alterTable('profiles', (table) => {
			table.dropColumn('code');
		})
		.alterTable('permissions', (table) => {
			table.dropColumn('code');
		});
};
