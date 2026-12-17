/// <reference path="../pb_data/types.d.ts" />
// India pilot (docs/superpowers/specs/2026-10-19-india-pilot-design.md): every
// collection and field the pilot needs, in one migration so the parallel
// workstreams never collide.
//
//  - conversations: the collection already exists (Lisa's memory of phone and
//    voice calls, 1790001900). It is extended, not replaced: listening and
//    interactive intake records carry `mode`, `started_by` and the fields
//    below; the memory records keep `user`, `channel`, `turns` and `asks`
//    (`user` and `channel` are no longer required, a listening record leaves
//    them empty). A lawyer reads their own memory records, the conversation
//    they started while it is unfiled, and any conversation on a matter whose
//    team they are on (not walled, matter not deleted). Writes: API only.
//  - clients: phone, language (te/hi/en), email. contacts: phone.
//  - users: causelist_names (string[]), enrolment_no (not hidden: the user and
//    their firm read them). firms: causelist_names (senior counsel and the like).
//  - matters: court_code (TSHC/APHC/other), case_numbers (string[], TYPE/NUM/YEAR).
//  - causelist_items, causelist_runs: the High Court daily lists (engine writes);
//    firm members read their firm's items (not ones on a matter they are walled from).
//  - client_calls: Lisa calling a client for missing facts (app and engine write);
//    one audio file per attempt, retries via attempts and next_attempt_at.
//  - deadlines: origin "causelist", item_no, court_hall, bench.
//  - sources.origin: "listening" (a conversation filed to a matter) and
//    "client_call" (a client call's transcript and audio).
//  - lisa_jobs.kind: "conversation_process".
//  - phone_callbacks: client_call (a follow-up call to a client, not the lawyer).
//
// Idempotent (every step checks first) with a down migration.
const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
const ON_TEAM = '(matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id && matter.status != "deleted")';
const CONV_READ = LIVE + ' && firm = @request.auth.firm && ((mode = "" && user = @request.auth.id) || (matter = "" && started_by = @request.auth.id) || (matter != "" && ' + ON_TEAM + '))';
const CONV_OLD = '@request.auth.id != "" && user = @request.auth.id';
const COURTS = ['TSHC', 'APHC', 'other'];
const stamps = [
  { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
  { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
];

function has(app, name) {
  try { app.findCollectionByNameOrId(name); return true; } catch (_) { return false; }
}

/** Add fields that are missing; returns true when anything changed. */
function addFields(c, defs) {
  let changed = false;
  for (const d of defs) {
    if (c.fields.getByName(d.name)) continue;
    c.fields.add(new Field(d));
    changed = true;
  }
  return changed;
}

function addValues(app, collection, field, values) {
  const c = app.findCollectionByNameOrId(collection);
  const f = c.fields.getByName(field);
  if (!f) return;
  let changed = false;
  for (const v of values) if (!f.values.includes(v)) { f.values = f.values.concat([v]); changed = true; }
  if (changed) app.save(c);
}

function removeValues(app, collection, field, values) {
  try {
    const c = app.findCollectionByNameOrId(collection);
    const f = c.fields.getByName(field);
    if (!f) return;
    f.values = f.values.filter((v) => !values.includes(v));
    app.save(c);
  } catch (_) {}
}

function removeFields(app, collection, names) {
  try {
    const c = app.findCollectionByNameOrId(collection);
    for (const n of names) c.fields.removeByName(n);
    app.save(c);
  } catch (_) {}
}

const CONV_FIELDS = [
  'matter', 'started_by', 'mode', 'status', 'languages', 'segments', 'speakers', 'summary', 'extraction', 'match', 'gaps', 'audio', 'files', 'source', 'error',
];

migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const clients = app.findCollectionByNameOrId('clients');
  const sources = app.findCollectionByNameOrId('sources');

  // ── conversations (extend the existing collection) ──────────────────────
  const conv = app.findCollectionByNameOrId('conversations');
  for (const n of ['user', 'channel']) { const f = conv.fields.getByName(n); if (f) f.required = false; }
  addFields(conv, [
    { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false },
    { name: 'started_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
    { name: 'mode', type: 'select', maxSelect: 1, values: ['listening', 'interactive'] },
    // "discarded": the lawyer chose not to file it; the data is kept (pilot).
    { name: 'status', type: 'select', maxSelect: 1, values: ['recording', 'processing', 'ready', 'filed', 'failed', 'discarded'] },
    { name: 'languages', type: 'json', maxSize: 2000 },
    // [{i, speaker, role, start, end, text, lang}]
    { name: 'segments', type: 'json', maxSize: 5000000 },
    // [{label, role: advocate|client|other, name?, confidence}]
    { name: 'speakers', type: 'json', maxSize: 20000 },
    { name: 'summary', type: 'text', max: 20000 },
    // The intake result plus court, case_type, case_numbers[], client_phone.
    { name: 'extraction', type: 'json', maxSize: 400000 },
    // {matter, score, reasons[]} or null
    { name: 'match', type: 'json', maxSize: 20000 },
    // [{id, field, question, question_client, why, answered, answer, quote, source}]
    { name: 'gaps', type: 'json', maxSize: 100000 },
    // [{source?, file, seconds}]
    { name: 'audio', type: 'json', maxSize: 200000 },
    { name: 'files', type: 'file', maxSelect: 2000, maxSize: 52428800, protected: true },
    // The transcript source on the matter once filed.
    { name: 'source', type: 'relation', collectionId: sources.id, maxSelect: 1, cascadeDelete: false },
    { name: 'error', type: 'text', max: 1000 },
  ]);
  conv.listRule = CONV_READ;
  conv.viewRule = CONV_READ;
  const convIdx = ['CREATE INDEX idx_conversations_matter ON conversations (matter, created)', 'CREATE INDEX idx_conversations_started ON conversations (started_by, created)'];
  for (const i of convIdx) if (!conv.indexes.includes(i)) conv.indexes = conv.indexes.concat([i]);
  app.save(conv);

  // ── clients, contacts, users, matters ───────────────────────────────────
  if (addFields(clients, [
    { name: 'phone', type: 'text', max: 20 },
    { name: 'language', type: 'select', maxSelect: 1, values: ['te', 'hi', 'en'] },
    { name: 'email', type: 'text', max: 320 },
  ])) app.save(clients);

  if (has(app, 'contacts')) {
    const contacts = app.findCollectionByNameOrId('contacts');
    if (addFields(contacts, [{ name: 'phone', type: 'text', max: 20 }])) app.save(contacts);
  }

  if (addFields(users, [
    { name: 'causelist_names', type: 'json', maxSize: 4000 },
    { name: 'enrolment_no', type: 'text', max: 60 },
  ])) app.save(users);

  // Extra names the firm's advocates appear under on cause lists (senior counsel).
  if (addFields(firms, [{ name: 'causelist_names', type: 'json', maxSize: 8000 }])) app.save(firms);

  if (addFields(matters, [
    { name: 'court_code', type: 'select', maxSelect: 1, values: COURTS },
    { name: 'case_numbers', type: 'json', maxSize: 4000 },
  ])) app.save(matters);

  // ── deadlines from the cause list ───────────────────────────────────────
  addValues(app, 'deadlines', 'origin', ['causelist']);
  const deadlines = app.findCollectionByNameOrId('deadlines');
  if (addFields(deadlines, [
    { name: 'item_no', type: 'text', max: 40 },
    { name: 'court_hall', type: 'text', max: 120 },
    { name: 'bench', type: 'json', maxSize: 4000 },
  ])) app.save(deadlines);

  // ── sources, jobs, call backs ───────────────────────────────────────────
  addValues(app, 'sources', 'origin', ['listening', 'client_call']);
  addValues(app, 'lisa_jobs', 'kind', ['conversation_process']);

  // ── causelist_items ─────────────────────────────────────────────────────
  if (!has(app, 'causelist_items')) {
    // The firm's people read the firm's list (it is the court's public list), except items on a matter they are walled from.
    const READ = LIVE + ' && firm = @request.auth.firm && (matter = "" || (matter.walled_users.id != @request.auth.id && matter.status != "deleted"))';
    app.save(new Collection({
      type: 'base', name: 'causelist_items', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'date', type: 'date', required: true },
        { name: 'court_code', type: 'select', maxSelect: 1, values: COURTS, required: true },
        { name: 'court_hall', type: 'text', max: 120 },
        { name: 'item_no', type: 'text', max: 40 },
        { name: 'case_number', type: 'text', max: 120 },
        { name: 'bench', type: 'json', maxSize: 4000 },
        { name: 'heading', type: 'text', max: 1000 },
        { name: 'section', type: 'text', max: 1000 },
        { name: 'petitioner', type: 'text', max: 2000 },
        { name: 'respondent', type: 'text', max: 2000 },
        { name: 'pet_advocates', type: 'json', maxSize: 8000 },
        { name: 'res_advocates', type: 'json', maxSize: 8000 },
        { name: 'hearing', type: 'text', max: 2000 },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: false },
        { name: 'users', type: 'json', maxSize: 4000 },
        { name: 'source_sha256', type: 'text', max: 64 },
        { name: 'fetched_at', type: 'date' },
        // Set when a later list (the morning refresh) no longer has the item.
        { name: 'removed_at', type: 'date' },
        ...stamps,
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_causelist_items_once ON causelist_items (firm, date, court_code, court_hall, item_no, case_number)',
        'CREATE INDEX idx_causelist_items_matter ON causelist_items (matter, date)',
      ],
    }));
  } else {
    const ci = app.findCollectionByNameOrId('causelist_items');
    if (addFields(ci, [{ name: 'removed_at', type: 'date' }])) app.save(ci);
  }

  // ── causelist_runs ──────────────────────────────────────────────────────
  if (!has(app, 'causelist_runs')) {
    app.save(new Collection({
      type: 'base', name: 'causelist_runs', listRule: LIVE, viewRule: LIVE, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'court_code', type: 'select', maxSelect: 1, values: COURTS, required: true },
        { name: 'date', type: 'date', required: true },
        { name: 'status', type: 'select', maxSelect: 1, values: ['ok', 'failed', 'captcha'], required: true },
        { name: 'items', type: 'number', onlyInt: true, min: 0 },
        { name: 'error', type: 'text', max: 1000 },
        { name: 'fetched_at', type: 'date' },
        ...stamps,
      ],
      indexes: ['CREATE INDEX idx_causelist_runs_court ON causelist_runs (court_code, date)'],
    }));
  }

  // ── client_calls ────────────────────────────────────────────────────────
  if (!has(app, 'client_calls')) {
    const READ = LIVE + ' && firm = @request.auth.firm && ' + ON_TEAM;
    const fields = [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'client', type: 'relation', collectionId: clients.id, maxSelect: 1, cascadeDelete: false },
    ];
    if (has(app, 'contacts')) fields.push({ name: 'contact', type: 'relation', collectionId: app.findCollectionByNameOrId('contacts').id, maxSelect: 1, cascadeDelete: false });
    app.save(new Collection({
      type: 'base', name: 'client_calls', listRule: READ, viewRule: READ, createRule: null, updateRule: null, deleteRule: null,
      fields: fields.concat([
        { name: 'phone', type: 'text', max: 20 },
        { name: 'language', type: 'select', maxSelect: 1, values: ['te', 'hi', 'en'] },
        { name: 'requested_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        { name: 'gaps', type: 'json', maxSize: 20000 },
        { name: 'status', type: 'select', maxSelect: 1, values: ['queued', 'calling', 'completed', 'no_answer', 'rescheduled', 'failed', 'cancelled'], required: true },
        { name: 'scheduled_for', type: 'date' },
        { name: 'attempts', type: 'number', onlyInt: true, min: 0 },
        { name: 'next_attempt_at', type: 'date' },
        { name: 'transcript', type: 'json', maxSize: 400000 },
        { name: 'answers', type: 'json', maxSize: 100000 },
        { name: 'summary', type: 'text', max: 8000 },
        // One recording per attempt (a call back is a new recording).
        { name: 'audio', type: 'file', maxSelect: 10, maxSize: 52428800, protected: true },
        { name: 'plivo_call', type: 'text', max: 120 },
        { name: 'cost_usd', type: 'number' },
        { name: 'notify_advocate', type: 'select', maxSelect: 1, values: ['push', 'call'] },
        ...stamps,
      ]),
      indexes: ['CREATE INDEX idx_client_calls_matter ON client_calls (matter, created)', 'CREATE INDEX idx_client_calls_due ON client_calls (status, scheduled_for)'],
    }));
  } else {
    // An earlier shape of client_calls: bring it up to this one.
    const cc = app.findCollectionByNameOrId('client_calls');
    addFields(cc, [{ name: 'next_attempt_at', type: 'date' }, { name: 'attempts', type: 'number', onlyInt: true, min: 0 }]);
    const st = cc.fields.getByName('status');
    if (st && !st.values.includes('cancelled')) st.values = st.values.concat(['cancelled']);
    const au = cc.fields.getByName('audio');
    if (au && (au.maxSelect || 1) < 10) au.maxSelect = 10;
    app.save(cc);
  }

  if (has(app, 'phone_callbacks')) {
    const cb = app.findCollectionByNameOrId('phone_callbacks');
    if (addFields(cb, [{ name: 'client_call', type: 'relation', collectionId: app.findCollectionByNameOrId('client_calls').id, maxSelect: 1, cascadeDelete: true }])) app.save(cb);
  }
}, (app) => {
  removeFields(app, 'phone_callbacks', ['client_call']);
  for (const n of ['client_calls', 'causelist_runs', 'causelist_items']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try { app.db().newQuery("DELETE FROM lisa_jobs WHERE kind = 'conversation_process'").execute(); } catch (_) {}
  removeValues(app, 'lisa_jobs', 'kind', ['conversation_process']);
  try { app.db().newQuery("UPDATE sources SET origin = 'upload' WHERE origin IN ('listening', 'client_call')").execute(); } catch (_) {}
  removeValues(app, 'sources', 'origin', ['listening', 'client_call']);
  try { app.db().newQuery("UPDATE deadlines SET origin = 'manual' WHERE origin = 'causelist'").execute(); } catch (_) {}
  removeValues(app, 'deadlines', 'origin', ['causelist']);
  removeFields(app, 'deadlines', ['item_no', 'court_hall', 'bench']);
  removeFields(app, 'matters', ['court_code', 'case_numbers']);
  removeFields(app, 'users', ['causelist_names', 'enrolment_no']);
  removeFields(app, 'firms', ['causelist_names']);
  removeFields(app, 'contacts', ['phone']);
  removeFields(app, 'clients', ['phone', 'language', 'email']);
  try {
    // Listening records have no user or channel; the memory collection needs both again.
    app.db().newQuery("DELETE FROM conversations WHERE mode != ''").execute();
    const conv = app.findCollectionByNameOrId('conversations');
    for (const n of CONV_FIELDS) conv.fields.removeByName(n);
    for (const n of ['user', 'channel']) { const f = conv.fields.getByName(n); if (f) f.required = true; }
    conv.indexes = conv.indexes.filter((i) => !/idx_conversations_(matter|started)/.test(i));
    conv.listRule = CONV_OLD;
    conv.viewRule = CONV_OLD;
    app.save(conv);
  } catch (_) {}
});
