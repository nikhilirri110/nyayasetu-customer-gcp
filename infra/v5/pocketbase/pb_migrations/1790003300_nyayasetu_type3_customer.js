/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  let firms, jobs;
  try { firms = app.findCollectionByNameOrId('ns_firms'); jobs = app.findCollectionByNameOrId('ns_jobs'); } catch (_) { return; }
  const ownership = { name: 'deployment_ownership', type: 'select', maxSelect: 1, values: ['nyayasetu', 'customer'] };
  for (const field of [ownership, { name: 'customer_service_account_email', type: 'text', max: 254 }, { name: 'customer_access_status', type: 'text', max: 32 }, { name: 'customer_access_checked_at', type: 'date' }]) {
    if (!firms.fields.getByName(field.name)) firms.fields.add(new Field(field));
  }
  if (!jobs.fields.getByName(ownership.name)) jobs.fields.add(new Field(ownership));
  app.save(firms); app.save(jobs);
}, () => { throw new Error('Customer deployment metadata must not be removed while cloud resources exist'); });
