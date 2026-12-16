const crypto = require('crypto');

exports.seed = async function(knex) {
  const priorities = [
    {id: 1, code: 'very_low', description: 'Very low', color: '#A4FFA4'},
    {id: 2, code: 'low', description: 'Low', color: '#46FF46'},
    {id: 3, code: 'medium', description: 'Medium', color: '#FFFF00'},
    {id: 4, code: 'high', description: 'High', color: '#FF0000'},
    {id: 5, code: 'very_high', description: 'Very high', color: '#8A0000'},
    {id: 6, code: 'critical', description: 'Critical', color: '#FF00FF'},
    {id: 7, code: 'immediate', description: 'Immediate', color: '#480000'},
    {id: 8, code: 'urgent', description: 'Urgent', color: '#400080'},
  ];

  const existing = await knex('priorities').select('id', 'code');

  for (const priority of priorities) {
    if (existing.some(row => row.id === priority.id && !row.code)) {
      await knex('priorities').where({ id: priority.id }).update({ code: priority.code });
    }
  }

  const missing = priorities
    .filter(p => !existing.some(row => row.id === p.id))
    .map(p => ({ ...p, guid: crypto.randomUUID() }));

  if (missing.length > 0) {
    await knex('priorities').insert(missing);
  }
};
