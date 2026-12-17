/// <reference path="../pb_data/types.d.ts" />
// India pilot round 2, core (docs/superpowers/specs/2026-10-20-india-pilot-round2-design.md
// sections 3 to 7 and 11; plan "Contracts, WS1"):
//
//  - users: advocate_ids [{kind, label?, value, norm}], courts [{code, district?,
//    name, primary}], portal_mobile, causelist_confirmed (exact printed names
//    the advocate said are them), causelist_rejected ("not me", never asked
//    again), identity_prompted_at. causelist_names and enrolment_no stay; an
//    existing enrolment_no is copied into advocate_ids (kind enrolment).
//  - causelist_items: suggest [{user, printed, score}] (fuzzy name matches
//    awaiting "Is this you?"; `users` keeps only certain matches) and
//    confirm_state {userId: me|not_me|my_case|added}.
//  - matter_events (new): the case journey. One row per event; `dedupe` is
//    unique per matter so events derived from other records are written once.
//    `history` keeps every edit ([{at, by, before}]).
//  - matter_notes (new): rich notes (Markdown body, attachments referenced as
//    attachment:<filename>), soft deleted with deleted_at (hidden by the rule,
//    kept). `hearing_note` points at the hearing_notes row Lisa extracted
//    proposals from, so the old hearing note is not listed twice.
//  - deadlines: origin gains hearing_update and closing; outcome (string[]),
//    updated_by, confirmed (computed deadlines stay false until confirmed),
//    rule (the rules-table id that produced it).
//  - lisa_jobs.kind: journey_backfill.
//
// Reads: matter-scoped rows follow the matter access rule (same firm, on the
// team, not walled, matter not deleted). Writes: API and engine only.
// Idempotent (every step checks first) with a down migration.
const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
const ON_TEAM = '(matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id && matter.status != "deleted")';
const TEAM_READ = LIVE + ' && firm = @request.auth.firm && ' + ON_TEAM;
const NOTES_READ = TEAM_READ + ' && deleted_at = ""';
const EVENT_KINDS = ['opened', 'intake', 'conversation', 'client_call', 'filing', 'hearing_listed', 'hearing_outcome', 'next_date', 'adjourned_suggested', 'order', 'judgment', 'deadline_set', 'closed', 'reopened', 'note', 'portal', 'other'];
const USER_FIELDS = ['advocate_ids', 'courts', 'portal_mobile', 'causelist_confirmed', 'causelist_rejected', 'identity_prompted_at'];
const ITEM_FIELDS = ['suggest', 'confirm_state'];
const DEADLINE_FIELDS = ['outcome', 'updated_by', 'confirmed', 'rule'];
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

/** Same rule as normaliseIdentity in lib/os/identity.ts: upper case, separators as "/", leading zeros kept. */
function normId(v) {
  return String(v || '').toUpperCase().trim()
    .replace(/([A-Z])(?=\d)/g, '$1/')
    .replace(/[\s._,:;\\|-]+/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');
}

migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');
  const deadlines = app.findCollectionByNameOrId('deadlines');

  // ── users: identity ─────────────────────────────────────────────────────
  if (addFields(users, [
    // [{kind: enrolment|tshc_code|aphc_code|other, label?, value, norm}]
    { name: 'advocate_ids', type: 'json', maxSize: 20000 },
    // [{code: TSHC|APHC|district, district?, name, primary}]
    { name: 'courts', type: 'json', maxSize: 8000 },
    { name: 'portal_mobile', type: 'text', max: 20 },
    // Exact printed names the advocate confirmed ("Yes, this is me").
    { name: 'causelist_confirmed', type: 'json', maxSize: 20000 },
    // Printed names the advocate said are not them: never suggested again.
    { name: 'causelist_rejected', type: 'json', maxSize: 20000 },
    { name: 'identity_prompted_at', type: 'date' },
  ])) app.save(users);

  // The old single enrolment number becomes the first identity number.
  try {
    const rows = app.findRecordsByFilter('users', "enrolment_no != ''", '', 0, 0);
    for (const r of rows) {
      let cur = '';
      try { cur = String(r.getString('advocate_ids') || ''); } catch (_) {}
      if (cur && cur !== 'null' && cur !== '[]') continue;
      const value = String(r.getString('enrolment_no') || '').trim();
      if (!value) continue;
      r.set('advocate_ids', [{ kind: 'enrolment', value: value, norm: normId(value) }]);
      app.save(r);
    }
  } catch (_) {}

  // ── causelist_items: suggestions and answers ───────────────────────────
  if (has(app, 'causelist_items')) {
    const ci = app.findCollectionByNameOrId('causelist_items');
    if (addFields(ci, [
      // [{user, printed, score}]
      { name: 'suggest', type: 'json', maxSize: 20000 },
      // {userId: me|not_me|my_case|added}
      { name: 'confirm_state', type: 'json', maxSize: 20000 },
    ])) app.save(ci);
  }

  // ── deadlines ───────────────────────────────────────────────────────────
  addValues(app, 'deadlines', 'origin', ['hearing_update', 'closing']);
  const dl = app.findCollectionByNameOrId('deadlines');
  if (addFields(dl, [
    // Outcomes recorded for a hearing (lib/os/journey.ts HEARING_OUTCOMES ids).
    { name: 'outcome', type: 'json', maxSize: 4000 },
    { name: 'updated_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
    { name: 'confirmed', type: 'bool' },
    { name: 'rule', type: 'text', max: 120 },
  ])) app.save(dl);

  // ── lisa_jobs ───────────────────────────────────────────────────────────
  addValues(app, 'lisa_jobs', 'kind', ['journey_backfill']);

  // ── matter_events ───────────────────────────────────────────────────────
  if (!has(app, 'matter_events')) {
    app.save(new Collection({
      type: 'base', name: 'matter_events', listRule: TEAM_READ, viewRule: TEAM_READ, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, required: true, cascadeDelete: true },
        { name: 'date', type: 'date', required: true },
        { name: 'kind', type: 'select', maxSelect: 1, values: EVENT_KINDS, required: true },
        { name: 'title', type: 'text', max: 200 },
        { name: 'detail', type: 'text', max: 2000 },
        { name: 'source', type: 'select', maxSelect: 1, values: ['lawyer', 'causelist', 'court_site', 'lisa', 'system'] },
        { name: 'status', type: 'select', maxSelect: 1, values: ['confirmed', 'suggested', 'dismissed'], required: true },
        { name: 'actor', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
        // {conversation?, client_call?, deadline?, causelist_item?, note?, source?, hearing_note?, browser_task?, ack?}
        { name: 'refs', type: 'json', maxSize: 4000 },
        // Kind-specific: outcomes[], next_date, court_hall, item_no, bench...
        { name: 'data', type: 'json', maxSize: 20000 },
        // Every edit: [{at, by, before: {date, title, detail, data, status}}]
        { name: 'history', type: 'json', maxSize: 100000 },
        { name: 'dedupe', type: 'text', max: 200, required: true },
        ...stamps,
      ],
      indexes: [
        'CREATE INDEX idx_matter_events_matter ON matter_events (matter, date)',
        'CREATE UNIQUE INDEX idx_matter_events_dedupe ON matter_events (matter, dedupe)',
      ],
    }));
  }

  // ── matter_notes ────────────────────────────────────────────────────────
  if (!has(app, 'matter_notes')) {
    const fields = [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'author', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: 'updated_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
      { name: 'kind', type: 'select', maxSelect: 1, values: ['note', 'hearing', 'idea'], required: true },
      { name: 'title', type: 'text', max: 300 },
      { name: 'body', type: 'text', max: 200000 },
      { name: 'files', type: 'file', maxSelect: 100, maxSize: 52428800, protected: true },
      { name: 'pinned', type: 'bool' },
      { name: 'hearing', type: 'relation', collectionId: deadlines.id, maxSelect: 1, cascadeDelete: false },
      { name: 'held_on', type: 'date' },
      { name: 'outcomes', type: 'json', maxSize: 4000 },
      { name: 'next_date', type: 'date' },
      { name: 'deleted_at', type: 'date' },
      { name: 'deleted_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
    ];
    if (has(app, 'hearing_notes')) fields.push({ name: 'hearing_note', type: 'relation', collectionId: app.findCollectionByNameOrId('hearing_notes').id, maxSelect: 1, cascadeDelete: false });
    app.save(new Collection({
      type: 'base', name: 'matter_notes', listRule: NOTES_READ, viewRule: NOTES_READ, createRule: null, updateRule: null, deleteRule: null,
      fields: fields.concat(stamps),
      indexes: ['CREATE INDEX idx_matter_notes_matter ON matter_notes (matter, created)'],
    }));
  }
}, (app) => {
  for (const n of ['matter_notes', 'matter_events']) { try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {} }
  try { app.db().newQuery("DELETE FROM lisa_jobs WHERE kind = 'journey_backfill'").execute(); } catch (_) {}
  removeValues(app, 'lisa_jobs', 'kind', ['journey_backfill']);
  try { app.db().newQuery("UPDATE deadlines SET origin = 'manual' WHERE origin IN ('hearing_update', 'closing')").execute(); } catch (_) {}
  removeValues(app, 'deadlines', 'origin', ['hearing_update', 'closing']);
  removeFields(app, 'deadlines', DEADLINE_FIELDS);
  removeFields(app, 'causelist_items', ITEM_FIELDS);
  removeFields(app, 'users', USER_FIELDS);
});
