/// <reference path="../pb_data/types.d.ts" />
// Tiered verification: per-issue calibrated checks (e.g. Jev support/consent).
migrate((app) => {
  const c = app.findCollectionByNameOrId('issues');
  c.fields.add(new Field({ name: 'checks', type: 'json', maxSize: 200000 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId('issues');
  c.fields.removeByName('checks');
  app.save(c);
});
