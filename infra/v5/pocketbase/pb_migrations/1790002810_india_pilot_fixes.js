/// <reference path="../pb_data/types.d.ts" />
// India pilot fixes (after the combined review):
//  - client_calls.audio keeps up to 50 recordings (one per try; a call that is
//    rescheduled and retried several times kept hitting the old cap of 10).
//  - client_calls.deferrals: how many times the line was busy and the dial was
//    put back five minutes (capped; see lib/os/phone/client-calls.ts).
//  - causelist_runs.halls_failed: halls listed but not read; an "ok" read with
//    halls missing is partial and the clock keeps looking (engine causelist.ts).
// Idempotent, with a down migration.
migrate((app) => {
  try {
    const runs = app.findCollectionByNameOrId('causelist_runs');
    if (!runs.fields.getByName('halls_failed')) {
      runs.fields.add(new Field({ name: 'halls_failed', type: 'number', onlyInt: true, min: 0 }));
      app.save(runs);
    }
  } catch (_) {}
  let cc;
  try { cc = app.findCollectionByNameOrId('client_calls'); } catch (_) { return; }
  let changed = false;
  const au = cc.fields.getByName('audio');
  if (au && (au.maxSelect || 1) < 50) { au.maxSelect = 50; changed = true; }
  if (!cc.fields.getByName('deferrals')) {
    cc.fields.add(new Field({ name: 'deferrals', type: 'number', onlyInt: true, min: 0 }));
    changed = true;
  }
  if (changed) app.save(cc);
}, (app) => {
  try {
    const runs = app.findCollectionByNameOrId('causelist_runs');
    runs.fields.removeByName('halls_failed');
    app.save(runs);
  } catch (_) {}
  try {
    const cc = app.findCollectionByNameOrId('client_calls');
    const au = cc.fields.getByName('audio');
    if (au) au.maxSelect = 10;
    cc.fields.removeByName('deferrals');
    app.save(cc);
  } catch (_) {}
});
