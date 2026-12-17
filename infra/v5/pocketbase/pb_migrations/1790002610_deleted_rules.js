/// <reference path="../pb_data/types.d.ts" />
// A deleted matter (soft delete, 30 days to restore) is hidden from /pb/api and
// realtime for everyone: the matter rule and every rule that reads through a
// matter also require that the matter is not deleted. The app's own server
// routes (superuser) check the same in requireMatter and teamMatter.
//
// `matter.status != "deleted"` passes for a record with no matter (PocketBase
// compares an empty relation as ""), so personal tasks, firm memories and
// firm-level audit events stay visible. The rewrite wraps the old rule in
// parentheses and is idempotent; down unwraps it.
const MATTER_GATE = 'status != "deleted"';
const REL_GATE = 'matter.status != "deleted"';
const THROUGH_MATTER = [
  'sources', 'source_texts', 'plans', 'plan_steps', 'issues', 'work_products', 'evidence', 'approvals', 'deadlines',
  'messages', 'outbox', 'matter_graphs', 'hearing_notes', 'browser_tasks', 'proposals', 'lisa_jobs', 'tasks', 'memories', 'events',
];

function gate(app, name, clause) {
  let c;
  try { c = app.findCollectionByNameOrId(name); } catch (_) { return; }
  let changed = false;
  for (const k of ['listRule', 'viewRule']) {
    const r = c[k];
    if (typeof r !== 'string' || !r || r.endsWith(') && ' + clause)) continue;
    c[k] = '(' + r + ') && ' + clause;
    changed = true;
  }
  if (changed) app.save(c);
}

function ungate(app, name, clause) {
  let c;
  try { c = app.findCollectionByNameOrId(name); } catch (_) { return; }
  let changed = false;
  const tail = ') && ' + clause;
  for (const k of ['listRule', 'viewRule']) {
    const r = c[k];
    if (typeof r !== 'string' || !r.startsWith('(') || !r.endsWith(tail)) continue;
    c[k] = r.slice(1, r.length - tail.length);
    changed = true;
  }
  if (changed) app.save(c);
}

migrate((app) => {
  gate(app, 'matters', MATTER_GATE);
  for (const n of THROUGH_MATTER) gate(app, n, REL_GATE);
}, (app) => {
  ungate(app, 'matters', MATTER_GATE);
  for (const n of THROUGH_MATTER) ungate(app, n, REL_GATE);
});
