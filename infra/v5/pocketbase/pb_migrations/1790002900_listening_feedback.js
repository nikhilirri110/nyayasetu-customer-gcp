/// <reference path="../pb_data/types.d.ts" />
// Listening mode, pilot feedback round 1 (2026-10-19,
// .superpowers/sdd/2026-10-19-listening-feedback/contract.md):
//
//  - conversations.discarded_at, discarded_by, prev_status: Discard moves a
//    recording to Recently discarded; Restore (within 24 hours) puts it back
//    to the status it had. Nothing is deleted (pilot).
//  - conversations.progress: {stage, pct, eta_seconds, updated} while Lisa
//    works through a recording (the app writes "transcribing", the engine job
//    the stages after it).
//  - conversations.suggestions: [{id, question, why, state}], "What did I miss?"
//  - conversations.suggestions_at: when the last suggestion model call
//    started (at most one every 20 seconds per conversation, across servers).
//  - speakers json items gain name_confidence and edited (no schema change).
//
// Read rules are unchanged: the starter reads their own unfiled conversation
// (discarded or not) and a matter's team reads the conversations on it, so the
// Recently discarded list is a plain PocketBase list with the filter
// status = "discarded" && discarded_at >= "<now - 24h>" && started_by = "<me>".
// Writes stay API only.
//
// Idempotent (every step checks first) with a down migration.
const INDEX = 'CREATE INDEX idx_conversations_discarded ON conversations (started_by, status, discarded_at)';
const NAMES = ['discarded_at', 'discarded_by', 'prev_status', 'progress', 'suggestions', 'suggestions_at'];

migrate((app) => {
  const conv = app.findCollectionByNameOrId('conversations');
  const users = app.findCollectionByNameOrId('users');
  const defs = [
    { name: 'discarded_at', type: 'date' },
    { name: 'discarded_by', type: 'relation', collectionId: users.id, maxSelect: 1, cascadeDelete: false },
    // The status before Discard: recording, ready or failed.
    { name: 'prev_status', type: 'text', max: 20 },
    // {stage: sending|transcribing|understanding|matching|gaps|done|failed, pct: 0..100, eta_seconds: number|null, updated: ISO}
    { name: 'progress', type: 'json', maxSize: 2000 },
    // [{id, question, why, state: open|asked|dismissed}]
    { name: 'suggestions', type: 'json', maxSize: 100000 },
    { name: 'suggestions_at', type: 'date' },
  ];
  let changed = false;
  for (const d of defs) {
    if (conv.fields.getByName(d.name)) continue;
    conv.fields.add(new Field(d));
    changed = true;
  }
  if (!conv.indexes.includes(INDEX)) {
    conv.indexes = conv.indexes.concat([INDEX]);
    changed = true;
  }
  if (changed) app.save(conv);
}, (app) => {
  try {
    const conv = app.findCollectionByNameOrId('conversations');
    for (const n of NAMES) conv.fields.removeByName(n);
    conv.indexes = conv.indexes.filter((i) => i !== INDEX);
    app.save(conv);
  } catch (_) {}
});
