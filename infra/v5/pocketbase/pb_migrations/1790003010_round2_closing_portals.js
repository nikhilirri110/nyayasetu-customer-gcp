/// <reference path="../pb_data/types.d.ts" />
// India pilot round 2, WS2 (docs/superpowers/specs/2026-10-20-india-pilot-round2-design.md
// sections 8 to 10): closing, acknowledgements and court portals.
//
//  - matters: outcome {disposal, result, decided_on, court, bench, our_side,
//    summary, judgment_source?, case_type?, court_level?, recorded_by, recorded_at};
//    certified_copy {applied_on?, ready_on?, received_on?};
//    client_instruction {decision, on, note, ack?, by};
//    followups [{kind, status, deadline?, due?, note?, rule?}];
//    filing_numbers [{portal, number, on, task?}].
//  - acknowledgements (new): the advocate's hard-stop OK before Lisa acts on a
//    real site or a real document goes out (section 9). The exact text, the
//    payload (site, action, fields, documents with sha256, fee), its hash, a
//    screenshot. Status: pending (Lisa asked, the advocate has not answered),
//    given (acknowledged, not used yet), used (the action ran; single use),
//    void (cancelled, or the payload changed after it was given).
//    The user it concerns and the matter's team read it; writes are API and
//    engine only.
//  - browser_tasks.portal {id, action, documents[]}: a court portal task
//    (lib/os/portals.ts), so the engine knows to record a filing number and
//    to offer status results as suggested journey events.
//  - deadlines: origin "closing", confirmed (computed dates stay unconfirmed
//    until the advocate confirms them) and rule (the limitation rule id). WS1's
//    1790003000 adds the same fields; both steps check first, so either order
//    works, and this down step leaves them to WS1's.
//
// Idempotent (every step checks first) with a down migration.
const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
const ON_TEAM = '(matter.team.id ?= @request.auth.id && matter.walled_users.id != @request.auth.id && matter.status != "deleted")';
const ACK_READ = LIVE + ' && firm = @request.auth.firm && (user = @request.auth.id || (matter != "" && ' + ON_TEAM + '))';
const ACK_KINDS = ['portal_submit', 'portal_upload', 'portal_pay', 'portal_sign', 'portal_agree', 'document_out', 'no_appeal'];
const MATTER_FIELDS = ['outcome', 'certified_copy', 'client_instruction', 'followups', 'filing_numbers'];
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

function removeFields(app, collection, names) {
  try {
    const c = app.findCollectionByNameOrId(collection);
    for (const n of names) c.fields.removeByName(n);
    app.save(c);
  } catch (_) {}
}

migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  const users = app.findCollectionByNameOrId('users');
  const matters = app.findCollectionByNameOrId('matters');

  // ── matters: the result and what follows it ─────────────────────────────
  if (addFields(matters, [
    { name: 'outcome', type: 'json', maxSize: 20000 },
    { name: 'certified_copy', type: 'json', maxSize: 2000 },
    { name: 'client_instruction', type: 'json', maxSize: 8000 },
    { name: 'followups', type: 'json', maxSize: 50000 },
    { name: 'filing_numbers', type: 'json', maxSize: 20000 },
  ])) app.save(matters);

  // ── deadlines: computed closing dates (shared with WS1's 1790003000) ────
  const deadlines = app.findCollectionByNameOrId('deadlines');
  let dChanged = addFields(deadlines, [
    { name: 'confirmed', type: 'bool' },
    { name: 'rule', type: 'text', max: 120 },
  ]);
  const origin = deadlines.fields.getByName('origin');
  if (origin && !origin.values.includes('closing')) { origin.values = origin.values.concat(['closing']); dChanged = true; }
  if (dChanged) app.save(deadlines);

  // ── browser_tasks: court portal tasks ───────────────────────────────────
  if (has(app, 'browser_tasks')) {
    const bt = app.findCollectionByNameOrId('browser_tasks');
    // {id: portal id, action: status|file, documents: [source ids]}
    if (addFields(bt, [{ name: 'portal', type: 'json', maxSize: 4000 }])) app.save(bt);
  }

  // ── acknowledgements ────────────────────────────────────────────────────
  if (!has(app, 'acknowledgements')) {
    const fields = [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'matter', type: 'relation', collectionId: matters.id, maxSelect: 1, cascadeDelete: true },
      // Who acknowledged (or, while pending, who is asked).
      { name: 'user', type: 'relation', collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: false },
      { name: 'kind', type: 'select', maxSelect: 1, values: ACK_KINDS, required: true },
      { name: 'text', type: 'text', max: 1000 },
      // {site, url?, action, fields: [{label, value}], documents: [{name, sha256, pages?, size?}], fee}
      { name: 'payload', type: 'json', maxSize: 200000 },
      { name: 'payload_hash', type: 'text', max: 64, required: true },
      { name: 'screenshot', type: 'file', maxSelect: 1, maxSize: 5242880, protected: true, mimeTypes: ['image/jpeg', 'image/png'] },
      { name: 'device', type: 'text', max: 300 },
      { name: 'status', type: 'select', maxSelect: 1, values: ['pending', 'given', 'used', 'void'], required: true },
      { name: 'given_at', type: 'date' },
      { name: 'used_at', type: 'date' },
      { name: 'void_reason', type: 'text', max: 300 },
    ];
    if (has(app, 'browser_tasks')) fields.push({ name: 'browser_task', type: 'relation', collectionId: app.findCollectionByNameOrId('browser_tasks').id, maxSelect: 1, cascadeDelete: false });
    app.save(new Collection({
      type: 'base', name: 'acknowledgements', listRule: ACK_READ, viewRule: ACK_READ, createRule: null, updateRule: null, deleteRule: null,
      fields: fields.concat(stamps),
      indexes: [
        'CREATE INDEX idx_acknowledgements_matter ON acknowledgements (matter, created)',
        'CREATE INDEX idx_acknowledgements_user ON acknowledgements (user, status)',
        'CREATE INDEX idx_acknowledgements_task ON acknowledgements (browser_task)',
      ],
    }));
  }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('acknowledgements')); } catch (_) {}
  removeFields(app, 'browser_tasks', ['portal']);
  removeFields(app, 'matters', MATTER_FIELDS);
  // deadlines.confirmed, rule and origin "closing" belong to WS1's 1790003000 as well: left to its down step.
});
