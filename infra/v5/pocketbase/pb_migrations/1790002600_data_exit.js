/// <reference path="../pb_data/types.d.ts" />
// Firm exit: export and deletion (launch checklist blocker 8, DPDP erasure).
//
//  - matters: a "deleted" status (soft delete: hidden everywhere, restorable
//    for 30 days), who deleted it and when the engine purges it. A legal hold
//    blocks deleting and purging.
//  - firms: offboarding. The platform owner schedules a purge after a grace
//    period (the firm must be suspended or cancelled first); purged_at marks a
//    firm whose data is gone. The firm record itself stays, stripped, so its
//    billing records (kept for tax) still point somewhere.
//  - data_exports: a zip of one matter or the whole firm, built by the engine.
//    Only the person who asked can see it; downloads go through the app
//    (/api/os/data/exports/:id/download), which checks expiry and audits.
//  - deletion_tombstones: what is left after a purge: ids, who, when, counts
//    and the hashes of the audit events removed (so the firm's audit chain
//    still verifies). No content. Server only.
//
// Written by the app (server routes, audited) and the engine. Clients never write.
const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';

migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const add = (c, f) => { if (!c.fields.getByName(f.name)) c.fields.add(new Field(f)); };

  const status = matters.fields.getByName('status');
  if (!status.values.includes('deleted')) status.values = status.values.concat(['deleted']);
  add(matters, { name: 'deleted_from', type: 'text', max: 20 });
  add(matters, { name: 'deleted_at', type: 'date' });
  add(matters, { name: 'deleted_by', type: 'relation', collectionId: users.id, maxSelect: 1 });
  add(matters, { name: 'purge_after', type: 'date' });
  add(matters, { name: 'legal_hold', type: 'bool' });
  add(matters, { name: 'legal_hold_note', type: 'text', max: 1000 });
  add(matters, { name: 'legal_hold_by', type: 'relation', collectionId: users.id, maxSelect: 1 });
  add(matters, { name: 'legal_hold_at', type: 'date' });
  app.save(matters);

  add(firms, { name: 'offboard_after', type: 'date' });
  add(firms, { name: 'offboard_requested_at', type: 'date' });
  add(firms, { name: 'offboard_by', type: 'text', max: 40, hidden: true });
  add(firms, { name: 'offboard_export', type: 'text', max: 40 });
  add(firms, { name: 'offboard_note', type: 'text', max: 500, hidden: true });
  add(firms, { name: 'purged_at', type: 'date' });
  app.save(firms);

  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];
  const has = (n) => { try { app.findCollectionByNameOrId(n); return true; } catch (_) { return false; } };

  if (!has('data_exports')) {
    // The requester only, inside their firm; a matter export also needs the
    // requester still on the team, not walled, and the matter not deleted.
    const READ = LIVE + ' && firm = @request.auth.firm && requested_by = @request.auth.id && (matter = "" || (matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id && matter.status != "deleted"))';
    app.save(new Collection({
      type: 'base', name: 'data_exports', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: true },
        { name: 'scope', type: 'select', maxSelect: 1, values: ['matter', 'firm'], required: true },
        { name: 'purpose', type: 'select', maxSelect: 1, values: ['export', 'offboarding'], required: true },
        { name: 'requested_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: 'status', type: 'select', maxSelect: 1, values: ['queued', 'running', 'ready', 'failed', 'expired'], required: true },
        { name: 'progress', type: 'number', min: 0, max: 100 },
        { name: 'note', type: 'text', max: 500 },
        // 10 GiB: a whole firm in one zip. Files inside are 50 MB at most each.
        { name: 'file', type: 'file', maxSelect: 1, maxSize: 10737418240, protected: true },
        { name: 'filename', type: 'text', max: 300 },
        { name: 'size', type: 'number' },
        { name: 'counts', type: 'json', maxSize: 20000 },
        { name: 'withheld', type: 'json', maxSize: 20000 },
        { name: 'expires', type: 'date' },
        { name: 'lease_until', type: 'date' },
        { name: 'attempts', type: 'number', onlyInt: true },
        { name: 'error', type: 'text', max: 1000 },
        { name: 'downloads', type: 'number', onlyInt: true },
        // Emailed link (offboarding only: the firm's people are signed out) and the in-app one-time ticket.
        { name: 'token_hash', type: 'text', max: 64, hidden: true },
        { name: 'ticket_hash', type: 'text', max: 64, hidden: true },
        { name: 'ticket_expires', type: 'date', hidden: true },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_data_exports_firm ON data_exports (firm, created)', 'CREATE INDEX idx_data_exports_status ON data_exports (status, expires)'],
    }));
  }

  if (!has('deletion_tombstones')) {
    // Plain text ids: the firm, matter and people they name may be gone.
    app.save(new Collection({
      type: 'base', name: 'deletion_tombstones', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'kind', type: 'select', maxSelect: 1, values: ['matter', 'firm'], required: true },
        { name: 'firm', type: 'text', max: 40, required: true },
        { name: 'target', type: 'text', max: 40, required: true },
        { name: 'requested_by', type: 'text', max: 40 },
        { name: 'requested_at', type: 'date' },
        { name: 'purged_at', type: 'date' },
        { name: 'counts', type: 'json', maxSize: 20000 },
        { name: 'removed_hashes', type: 'json', maxSize: 20000000 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_tombstones_firm ON deletion_tombstones (firm)'],
    }));
  }
}, (app) => {
  for (const n of ['deletion_tombstones', 'data_exports']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  app.db().newQuery("UPDATE matters SET status = CASE WHEN deleted_from IN ('onboarding', 'active', 'on_hold', 'closed', 'archived') THEN deleted_from ELSE 'active' END WHERE status = 'deleted'").execute();
  const matters = app.findCollectionByNameOrId('matters');
  const status = matters.fields.getByName('status');
  status.values = status.values.filter((v) => v !== 'deleted');
  for (const n of ['deleted_from', 'deleted_at', 'deleted_by', 'purge_after', 'legal_hold', 'legal_hold_note', 'legal_hold_by', 'legal_hold_at']) matters.fields.removeByName(n);
  app.save(matters);
  const firms = app.findCollectionByNameOrId('firms');
  for (const n of ['offboard_after', 'offboard_requested_at', 'offboard_by', 'offboard_export', 'offboard_note', 'purged_at']) firms.fields.removeByName(n);
  app.save(firms);
});
