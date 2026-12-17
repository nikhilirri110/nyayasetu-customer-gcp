/// <reference path="../pb_data/types.d.ts" />
// Addresses PocketBase must not email again: hard bounces and spam complaints
// reported by Amazon SES through SNS (pb_hooks/ses_feedback.pb.js).
//
// Written only by that hook. Every API rule is null, so no client can list,
// read, create, edit or delete these rows. Remove a row in the admin UI to
// allow an address again (for example after a typo in an invite is fixed).

migrate((app) => {
  const c = new Collection({
    type: 'base',
    name: 'email_suppressions',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: 'email', type: 'text', required: true, max: 320 },
      { name: 'reason', type: 'select', required: true, maxSelect: 1, values: ['bounce', 'complaint'] },
      { name: 'detail', type: 'text', max: 1000 },
      { name: 'events', type: 'number', onlyInt: true, min: 0 },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_email_suppressions_email ON email_suppressions (email)',
    ],
  });
  app.save(c);
}, (app) => {
  app.delete(app.findCollectionByNameOrId('email_suppressions'));
});
