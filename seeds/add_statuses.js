const crypto = require('crypto');

exports.seed = async function(knex) {
  const statuses = [
    {id: 1, code: 'created', description: 'Created', color: '#FFFF80'},
    {id: 2, code: 'assigned', description: 'Assigned', color: '#0080FF'},
    {id: 3, code: 'in_progress', description: 'In Progress', color: '#FFAD5B'},
    {id: 4, code: 'completed', description: 'Completed', color: '#77FF77'},
  ];

  const existing = await knex('statuses').select('id', 'code');

  for (const status of statuses) {
    if (existing.some(row => row.id === status.id && !row.code)) {
      await knex('statuses').where({ id: status.id }).update({ code: status.code });
    }
  }

  const missing = statuses
    .filter(s => !existing.some(row => row.id === s.id))
    .map(s => ({ ...s, guid: crypto.randomUUID() }));

  if (missing.length > 0) {
    await knex('statuses').insert(missing);
  }
};
