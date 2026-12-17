/// <reference path="../pb_data/types.d.ts" />
// Daily brief, tasks, hearing notes, closure and knowledge cards
// (LAWYER-WORKFLOW-PLAN.md Phases 2 to 5).
//
//  - briefs: a lawyer's morning or end-of-day brief, built from their data;
//    every line points at a record. Only the lawyer reads it.
//  - tasks: work for a person, on a matter or not, from a hearing note, an
//    email, a closure or by hand. Read by the assignee, the creator and the
//    matter team.
//  - hearing_notes: what happened in court, typed or dictated. Lisa extracts
//    outcome, next date, directions and tasks as proposals.
//  - matters: the closure checklist and who closed it (closed_from restores
//    the status on reopen, as archived_from does).
//  - work_products: closure report, lessons learned, hearing bundle.
//  - memories: a knowledge card (longer body, its source matter, the card
//    details and what the redaction pass removed). It stays "suggested" until a
//    knowledge lawyer, partner or admin approves it, as firm memories do today.
migrate((app) => {
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const deadlines = app.findCollectionByNameOrId('deadlines');
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];
  const has = (n) => { try { app.findCollectionByNameOrId(n); return true; } catch (_) { return false; } };

  if (!has('briefs')) {
    const OWN = LIVE + ' && user = @request.auth.id';
    app.save(new Collection({
      type: 'base', name: 'briefs', listRule: OWN, viewRule: OWN, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'kind', type: 'select', maxSelect: 1, values: ['morning', 'evening', 'on_demand'], required: true },
        { name: 'for_date', type: 'text', max: 10 },
        { name: 'items', type: 'json', maxSize: 200000 },
        { name: 'text', type: 'text', max: 20000 },
        { name: 'model', type: 'text', max: 200 },
        { name: 'cost_usd', type: 'number' },
        { name: 'delivered', type: 'json', maxSize: 2000 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_briefs_user ON briefs (user, created)'],
    }));
  }

  if (!has('tasks')) {
    const READ = LIVE + ' && firm = @request.auth.firm && (assignee = @request.auth.id || created_by = @request.auth.id || (matter != "" && matter.team.id ?= @request.auth.id))';
    app.save(new Collection({
      type: 'base', name: 'tasks', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: true },
        { name: 'title', type: 'text', max: 500, required: true },
        { name: 'detail', type: 'text', max: 4000 },
        { name: 'assignee', type: 'relation', collectionId: users.id, maxSelect: 1 },
        { name: 'created_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
        { name: 'due', type: 'date' },
        { name: 'status', type: 'select', maxSelect: 1, values: ['open', 'done', 'cancelled'], required: true },
        { name: 'priority', type: 'select', maxSelect: 1, values: ['high', 'normal', 'low'] },
        { name: 'origin', type: 'select', maxSelect: 1, values: ['manual', 'hearing_note', 'email', 'closure', 'voice', 'calendar'] },
        { name: 'origin_id', type: 'text', max: 40 },
        { name: 'approved_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
        { name: 'done_at', type: 'date' },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_tasks_assignee ON tasks (assignee, status, due)', 'CREATE INDEX idx_tasks_matter ON tasks (matter, status)'],
    }));
  }

  if (!has('hearing_notes')) {
    const TEAM = LIVE + ' && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id';
    app.save(new Collection({
      type: 'base', name: 'hearing_notes', listRule: TEAM, viewRule: TEAM, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true },
        { name: 'hearing', type: 'relation', collectionId: deadlines.id, maxSelect: 1 },
        { name: 'held_on', type: 'date' },
        { name: 'text', type: 'text', max: 60000, required: true },
        { name: 'origin', type: 'select', maxSelect: 1, values: ['typed', 'dictated', 'voice', 'phone'] },
        { name: 'status', type: 'select', maxSelect: 1, values: ['saved', 'extracting', 'extracted', 'failed'], required: true },
        { name: 'extracted', type: 'json', maxSize: 100000 },
        { name: 'error', type: 'text', max: 1000 },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_hearing_notes_matter ON hearing_notes (matter, created)'],
    }));
  }

  const m = app.findCollectionByNameOrId('matters');
  if (!m.fields.getByName('closed_from')) m.fields.add(new Field({ name: 'closed_from', type: 'text', max: 20 }));
  if (!m.fields.getByName('closed_at')) m.fields.add(new Field({ name: 'closed_at', type: 'date' }));
  if (!m.fields.getByName('closed_by')) m.fields.add(new Field({ name: 'closed_by', type: 'relation', collectionId: users.id, maxSelect: 1 }));
  if (!m.fields.getByName('closure')) m.fields.add(new Field({ name: 'closure', type: 'json', maxSize: 50000 }));
  if (!m.fields.getByName('cnr')) m.fields.add(new Field({ name: 'cnr', type: 'text', max: 40 }));
  app.save(m);

  const wp = app.findCollectionByNameOrId('work_products');
  const kind = wp.fields.getByName('kind');
  for (const v of ['closure_report', 'lessons_learned', 'hearing_bundle']) if (!kind.values.includes(v)) kind.values = kind.values.concat([v]);
  app.save(wp);

  const mem = app.findCollectionByNameOrId('memories');
  const mkind = mem.fields.getByName('kind');
  if (!mkind.values.includes('knowledge_card')) mkind.values = mkind.values.concat(['knowledge_card']);
  if (!mem.fields.getByName('body')) mem.fields.add(new Field({ name: 'body', type: 'text', max: 20000 }));
  if (!mem.fields.getByName('source_matter')) mem.fields.add(new Field({ name: 'source_matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false }));
  if (!mem.fields.getByName('card')) mem.fields.add(new Field({ name: 'card', type: 'json', maxSize: 20000 }));
  if (!mem.fields.getByName('approved_by')) mem.fields.add(new Field({ name: 'approved_by', type: 'relation', collectionId: users.id, maxSelect: 1 }));
  app.save(mem);
}, (app) => {
  for (const n of ['hearing_notes', 'tasks', 'briefs']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try {
    const m = app.findCollectionByNameOrId('matters');
    for (const n of ['closed_from', 'closed_at', 'closed_by', 'closure', 'cnr']) m.fields.removeByName(n);
    app.save(m);
  } catch (_) {}
  try {
    app.db().newQuery("UPDATE work_products SET kind = 'other' WHERE kind IN ('closure_report', 'lessons_learned', 'hearing_bundle')").execute();
    const wp = app.findCollectionByNameOrId('work_products');
    const k = wp.fields.getByName('kind');
    k.values = k.values.filter((v) => !['closure_report', 'lessons_learned', 'hearing_bundle'].includes(v));
    app.save(wp);
  } catch (_) {}
  try {
    app.db().newQuery("DELETE FROM memories WHERE kind = 'knowledge_card'").execute();
    const mem = app.findCollectionByNameOrId('memories');
    const k = mem.fields.getByName('kind');
    k.values = k.values.filter((v) => v !== 'knowledge_card');
    for (const n of ['body', 'source_matter', 'card', 'approved_by']) mem.fields.removeByName(n);
    app.save(mem);
  } catch (_) {}
});
