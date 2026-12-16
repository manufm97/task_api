/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
	return knex.schema.createTable('task_alarms', (table) => {
		table.increments('id').primary();
		table.string('guid', 36).notNullable().unique();
		table.integer('task_id').unsigned().notNullable().references('id').inTable('tasks').onDelete('CASCADE');
		table.string('type', 20).notNullable().defaultTo('once');
		table.datetime('alarm_at');
		table.time('time_of_day');
		table.json('repeat_days');
		table.date('start_date');
		table.date('end_date');
		table.string('message', 255);
		table.boolean('active').notNullable().defaultTo(true);
		table.datetime('sent_at');
		table.timestamp('created_at').defaultTo(knex.fn.now());
		table.timestamp('updated_at').defaultTo(knex.fn.now());

		table.index(['task_id', 'alarm_at']);
		table.index(['task_id', 'type', 'active']);
	});
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
	return knex.schema.dropTableIfExists('task_alarms');
};
