/// <reference path="../pb_data/types.d.ts" />
// Archived matters: hidden from lists, Today and Lisa unless opened directly.
// Nothing is deleted. archived_from keeps the status before archiving so a
// restore puts it back; archived_at says when. Writes go through the app
// (PATCH /api/os/matters/:id), as for every other matter field.

migrate((app) => {
  const matters = app.findCollectionByNameOrId('matters');
  const status = matters.fields.getByName('status');
  if (!status.values.includes('archived')) status.values = status.values.concat(['archived']);
  if (!matters.fields.getByName('archived_from')) matters.fields.add(new Field({ name: 'archived_from', type: 'text', max: 20 }));
  if (!matters.fields.getByName('archived_at')) matters.fields.add(new Field({ name: 'archived_at', type: 'date' }));
  app.save(matters);
}, (app) => {
  // Archived matters go back to the status they had (active if unknown) before the value is removed.
  app.db().newQuery("UPDATE matters SET status = CASE WHEN archived_from IN ('onboarding', 'active', 'on_hold', 'closed') THEN archived_from ELSE 'active' END WHERE status = 'archived'").execute();
  const matters = app.findCollectionByNameOrId('matters');
  const status = matters.fields.getByName('status');
  status.values = status.values.filter((v) => v !== 'archived');
  matters.fields.removeByName('archived_from');
  matters.fields.removeByName('archived_at');
  app.save(matters);
});
