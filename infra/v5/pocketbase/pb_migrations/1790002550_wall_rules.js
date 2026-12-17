/// <reference path="../pb_data/types.d.ts" />
// Ethical walls in the read rules, not just in app code (security review P1).
//
// The matter rule and every rule that reads through a matter team now also
// require that the caller is not in the matter's walled_users. A person who is
// somehow both on the team and walled (a manual fix, an import) then reads
// nothing of that matter from /pb/api or realtime.
//
// `walled_users.id != X` on a multiple relation means "no item equals X"
// (PocketBase applies all-of semantics without the ? prefix), and an empty list
// passes. The rewrite is textual and idempotent; down reverses it.
const MATTER_TEAM = 'team.id ?= @request.auth.id';
const MATTER_WALLED = '(team.id ?= @request.auth.id && walled_users.id != @request.auth.id)';
const REL_TEAM = 'matter.team.id ?= @request.auth.id';
const REL_WALLED = '(matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id)';

const THROUGH_MATTER = [
  'sources', 'source_texts', 'plans', 'plan_steps', 'issues', 'work_products', 'evidence', 'approvals', 'deadlines',
  'messages', 'outbox', 'matter_graphs', 'hearing_notes', 'browser_tasks', 'proposals', 'lisa_jobs', 'tasks', 'memories', 'events',
];

function rewrite(app, name, from, to, up) {
  let c;
  try { c = app.findCollectionByNameOrId(name); } catch (_) { return; }
  let changed = false;
  for (const k of ['listRule', 'viewRule']) {
    const r = c[k];
    if (typeof r !== 'string' || !r.includes(from) || (up && r.includes('walled_users'))) continue;
    c[k] = r.split(from).join(to);
    changed = true;
  }
  if (changed) app.save(c);
}

migrate((app) => {
  rewrite(app, 'matters', MATTER_TEAM, MATTER_WALLED, true);
  for (const n of THROUGH_MATTER) rewrite(app, n, REL_TEAM, REL_WALLED, true);
}, (app) => {
  rewrite(app, 'matters', MATTER_WALLED, MATTER_TEAM);
  for (const n of THROUGH_MATTER) rewrite(app, n, REL_WALLED, REL_TEAM);
});
