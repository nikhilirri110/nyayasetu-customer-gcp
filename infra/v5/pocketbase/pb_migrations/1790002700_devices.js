/// <reference path="../pb_data/types.d.ts" />
// Phone push for the CouncilGPT OS mobile app.
//
//  - devices: one row per phone that signed in (the push token, which lawyer it
//    belongs to, and which kinds of notice that lawyer wants). A lawyer reads
//    only their own rows; the app writes them through /api/os/devices
//    (create, update and delete rules stay null).
//  - push_log: one row per notice already sent, so a retry or a second worker
//    never pings the same phone twice for the same thing. unique (user, kind,
//    ref). Server only: every rule is null.
//  - firms.push_show_matter: when on, a notice may carry the matter's short
//    reference. Off by default; notices otherwise carry no matter, client,
//    document or email text.
migrate((app) => {
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];

  if (!firms.fields.getByName('push_show_matter')) {
    firms.fields.add(new Field({ name: 'push_show_matter', type: 'bool' }));
    app.save(firms);
  }

  try { app.findCollectionByNameOrId('devices'); } catch (_) {
    const OWN = LIVE + ' && user = @request.auth.id';
    app.save(new Collection({
      type: 'base', name: 'devices', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'platform', type: 'select', maxSelect: 1, required: true, values: ['ios', 'android'] },
        { name: 'token', type: 'text', required: true, max: 1024 },
        { name: 'app_version', type: 'text', max: 32 },
        { name: 'locale', type: 'text', max: 16 },
        { name: 'last_seen', type: 'date' },
        { name: 'push_enabled', type: 'bool' },
        // { approval, lisa_reply, plan_step, deadline, lead, browser: bool (on when absent), muted_matters: string[] }
        { name: 'prefs', type: 'json', maxSize: 50000 },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_devices_token ON devices (token)', 'CREATE INDEX idx_devices_user ON devices (user)'],
    }));
  }

  try { app.findCollectionByNameOrId('push_log'); } catch (_) {
    app.save(new Collection({
      type: 'base', name: 'push_log', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'kind', type: 'text', required: true, max: 40 },
        { name: 'ref', type: 'text', max: 100 },
        { name: 'sent', type: 'date' },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_push_log_once ON push_log (user, kind, ref)', 'CREATE INDEX idx_push_log_sent ON push_log (sent)'],
    }));
  }
}, (app) => {
  for (const n of ['push_log', 'devices']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try { const firms = app.findCollectionByNameOrId('firms'); firms.fields.removeByName('push_show_matter'); app.save(firms); } catch (_) {}
});
