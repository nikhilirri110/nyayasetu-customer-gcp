/// <reference path="../pb_data/types.d.ts" />
// Lawyer workflow foundations (docs/v5/LAWYER-WORKFLOW-PLAN.md, Phase 0).
//
//  - proposals: a change Lisa suggests from an email, a hearing note, a closure
//    or a calendar event (add a deadline, a task, link a source...). Nothing is
//    applied until a lawyer approves it in Approvals, Proposed updates. Separate
//    from `approvals`, which stay tied to plan steps.
//  - lisa_jobs: background work the engine claims (extract a hearing note,
//    draft a closure, build a hearing bundle, write a brief). Same claim pattern
//    as plan steps: queued -> running (with a lease) -> done or failed.
//  - schedules: per-lawyer timed jobs (morning brief, end-of-day brief,
//    deadline reminders) in the lawyer's own time zone.
//  - users.timezone: IANA zone for briefs, reminders and the calendar.
//
// Additive only. Written by the app (server routes, audited) and the engine.
migrate((app) => {
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];

  if (!users.fields.getByName('timezone')) {
    users.fields.add(new Field({ name: 'timezone', type: 'text', max: 64 }));
    app.save(users);
  }

  try { app.findCollectionByNameOrId('proposals'); } catch (_) {
    // A matter's proposals are the team's; one without a matter (a new lead, a
    // calendar link) belongs to the lawyer it was made for.
    const READ = LIVE + ' && firm = @request.auth.firm && ((matter = "" && user = @request.auth.id) || (matter != "" && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id))';
    app.save(new Collection({
      type: 'base', name: 'proposals', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: 'source_kind', type: 'select', maxSelect: 1, values: ['email', 'hearing_note', 'closure', 'calendar', 'voice', 'system'], required: true },
        { name: 'source_id', type: 'text', max: 40 },
        { name: 'change', type: 'select', maxSelect: 1, required: true, values: ['add_deadline', 'update_deadline', 'add_task', 'attach_source', 'link_event', 'link_email', 'update_status', 'add_note', 'publish_knowledge'] },
        { name: 'title', type: 'text', max: 500, required: true },
        { name: 'payload', type: 'json', maxSize: 200000 },
        { name: 'payload_hash', type: 'text', max: 64 },
        { name: 'rationale', type: 'text', max: 4000 },
        { name: 'evidence', type: 'json', maxSize: 50000 },
        { name: 'confidence', type: 'number' },
        { name: 'required_role', type: 'select', maxSelect: 1, values: ['any', 'associate', 'partner'] },
        { name: 'status', type: 'select', maxSelect: 1, values: ['pending', 'approved', 'rejected', 'expired', 'failed'], required: true },
        { name: 'decided_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
        { name: 'decided_at', type: 'date' },
        { name: 'result', type: 'json', maxSize: 20000 },
        { name: 'error', type: 'text', max: 1000 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_proposals_firm ON proposals (firm, status)', 'CREATE INDEX idx_proposals_matter ON proposals (matter, status)', 'CREATE INDEX idx_proposals_source ON proposals (source_kind, source_id)'],
    }));
  }

  try { app.findCollectionByNameOrId('lisa_jobs'); } catch (_) {
    const READ = LIVE + ' && firm = @request.auth.firm && (user = @request.auth.id || (matter != "" && matter.team.id ?= @request.auth.id))';
    app.save(new Collection({
      type: 'base', name: 'lisa_jobs', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: true },
        { name: 'kind', type: 'select', maxSelect: 1, required: true, values: ['hearing_extract', 'closure_draft', 'hearing_prep', 'email_read', 'brief'] },
        { name: 'ref', type: 'text', max: 40 },
        { name: 'input', type: 'json', maxSize: 200000 },
        { name: 'status', type: 'select', maxSelect: 1, values: ['queued', 'running', 'done', 'failed'], required: true },
        { name: 'lease_until', type: 'date' },
        { name: 'attempts', type: 'number', onlyInt: true },
        { name: 'output', type: 'json', maxSize: 400000 },
        { name: 'error', type: 'text', max: 1000 },
        { name: 'cost_usd', type: 'number' },
        { name: 'finished_at', type: 'date' },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_lisa_jobs_status ON lisa_jobs (status, created)', 'CREATE INDEX idx_lisa_jobs_ref ON lisa_jobs (kind, ref)'],
    }));
  }

  try { app.findCollectionByNameOrId('schedules'); } catch (_) {
    const OWN = LIVE + ' && user = @request.auth.id';
    app.save(new Collection({
      type: 'base', name: 'schedules', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'kind', type: 'select', maxSelect: 1, required: true, values: ['brief_morning', 'brief_evening', 'deadline_reminders'] },
        { name: 'enabled', type: 'bool' },
        { name: 'at', type: 'text', max: 5 },
        { name: 'tz', type: 'text', max: 64 },
        { name: 'weekdays', type: 'json', maxSize: 200 },
        { name: 'channels', type: 'json', maxSize: 200 },
        { name: 'last_run', type: 'date' },
        { name: 'next_run', type: 'date' },
        { name: 'lease_until', type: 'date' },
        ...stamps,
      ],
      indexes: ['CREATE UNIQUE INDEX idx_schedules_user_kind ON schedules (user, kind)', 'CREATE INDEX idx_schedules_next ON schedules (enabled, next_run)'],
    }));
  }
}, (app) => {
  for (const n of ['schedules', 'lisa_jobs', 'proposals']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try { const users = app.findCollectionByNameOrId('users'); users.fields.removeByName('timezone'); app.save(users); } catch (_) {}
});
