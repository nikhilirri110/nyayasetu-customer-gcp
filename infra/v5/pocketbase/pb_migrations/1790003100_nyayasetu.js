/// <reference path="../pb_data/types.d.ts" />
// Nyaya Setu (v5-India). Superuser only (every rule null):
//  - ns_firms, ns_events: the console's registry of private firm instances
//    and their history (provisioning, licenses, upgrades, backups).
//  - ns_import_map: on an instance, which shared-site record each copied record
//    came from, so `ns import-shared` can run again without duplicating.
// Every PocketBase built from this image gets them; only the console and the
// import script use them. Idempotent, with a down migration.
const stamps = [
  { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
  { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
];
function has(app, name) { try { app.findCollectionByNameOrId(name); return true; } catch (_) { return false; } }
const locked = { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };

migrate((app) => {
  if (!has(app, 'ns_firms')) {
    app.save(new Collection({
      type: 'base', name: 'ns_firms', ...locked,
      fields: [
        { name: 'sub', type: 'text', required: true, max: 40, pattern: '^[a-z][a-z0-9-]{1,30}[a-z0-9]$' },
        { name: 'name', type: 'text', required: true, max: 200 },
        { name: 'server', type: 'text', max: 60 },
        { name: 'status', type: 'select', maxSelect: 1, values: ['provisioning', 'active', 'failed', 'suspended', 'destroyed'], required: true },
        { name: 'version', type: 'text', max: 60 },
        { name: 'previous_version', type: 'text', max: 60 },
        { name: 'auto_upgrade', type: 'bool' },
        { name: 'license', type: 'json', maxSize: 4000 },
        { name: 'admin_name', type: 'text', max: 300 },
        { name: 'admin_email', type: 'email' },
        { name: 'console_key', type: 'text', max: 200, hidden: true },
        { name: 'usage', type: 'json', maxSize: 20000 },
        { name: 'usage_at', type: 'date' },
        { name: 'last_backup', type: 'text', max: 500 },
        { name: 'last_error', type: 'text', max: 4000 },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_ns_firms_sub ON ns_firms (sub)'],
    }));
  }
  if (!has(app, 'ns_events')) {
    const firms = app.findCollectionByNameOrId('ns_firms');
    app.save(new Collection({
      type: 'base', name: 'ns_events', ...locked,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, cascadeDelete: true },
        { name: 'kind', type: 'text', required: true, max: 60 },
        { name: 'summary', type: 'text', max: 1000 },
        { name: 'detail', type: 'json', maxSize: 40000 },
        { name: 'by', type: 'text', max: 300 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_ns_events_firm ON ns_events (firm, created)'],
    }));
  }
  if (!has(app, 'ns_import_map')) {
    app.save(new Collection({
      type: 'base', name: 'ns_import_map', ...locked,
      fields: [
        { name: 'source_collection', type: 'text', required: true, max: 80 },
        { name: 'source_id', type: 'text', required: true, max: 40 },
        { name: 'target_id', type: 'text', required: true, max: 40 },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_ns_import_map ON ns_import_map (source_collection, source_id)'],
    }));
  }
}, (app) => {
  for (const n of ['ns_import_map', 'ns_events', 'ns_firms']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
});
