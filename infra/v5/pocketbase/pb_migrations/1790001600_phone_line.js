/// <reference path="../pb_data/types.d.ts" />
// The phone line (Plivo + Gemini Live): lawyers call one shared number from
// their verified mobile and talk to Lisa (lib/os/phone/*, voice/src/phone.ts).
//
// Server only: every API rule is null. The app reads and writes these with the
// superuser client after its own checks; no browser can list or change them.

migrate((app) => {
  const users = app.findCollectionByNameOrId('users');
  const firms = app.findCollectionByNameOrId('firms');
  const rel = (name, c, opts = {}) => ({ name, type: 'relation', collectionId: c.id, maxSelect: 1, ...opts });
  const stamps = [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];
  const locked = { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };

  // A caller reaches Lisa only from a number bound here. The number routes the
  // call; the PIN (or a call back to it) proves who is speaking.
  app.save(new Collection({
    type: 'base', name: 'phone_bindings', ...locked,
    fields: [
      { name: 'phone', type: 'text', required: true, max: 16, pattern: '^\\+[1-9][0-9]{6,14}$' },
      rel('user', users, { required: true, cascadeDelete: true }),
      rel('firm', firms, { required: true, cascadeDelete: true }),
      { name: 'verified_at', type: 'date' },
      { name: 'enabled', type: 'bool' },
      // Outbound calls by an AI voice need recorded consent (US TCPA): exactly what was agreed, and when.
      { name: 'consent_text', type: 'text', max: 600 },
      { name: 'consent_at', type: 'date' },
      ...stamps,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_phone_bindings_phone ON phone_bindings (phone)',
      'CREATE UNIQUE INDEX idx_phone_bindings_user ON phone_bindings (user)',
    ],
  }));

  // Proving a number: the line calls it and reads a code. Only the hash is kept.
  app.save(new Collection({
    type: 'base', name: 'phone_verifications', ...locked,
    fields: [
      rel('user', users, { required: true, cascadeDelete: true }),
      { name: 'phone', type: 'text', required: true, max: 16 },
      { name: 'code_hash', type: 'text', required: true, max: 128 },
      { name: 'expires', type: 'date', required: true },
      { name: 'attempts', type: 'number', onlyInt: true, min: 0 },
      { name: 'call_uuid', type: 'text', max: 80 },
      { name: 'status', type: 'select', maxSelect: 1, values: ['calling', 'verified', 'failed', 'expired'] },
      ...stamps,
    ],
    indexes: ['CREATE INDEX idx_phone_verifications_user ON phone_verifications (user, created)'],
  }));

  // One row per offered call, admitted or not, keyed by the carrier's call id.
  app.save(new Collection({
    type: 'base', name: 'phone_calls', ...locked,
    fields: [
      { name: 'call_uuid', type: 'text', required: true, max: 80 },
      rel('user', users, { cascadeDelete: false }),
      rel('firm', firms, { cascadeDelete: false }),
      { name: 'direction', type: 'select', maxSelect: 1, values: ['inbound', 'outbound'] },
      { name: 'caller', type: 'text', max: 32 },
      { name: 'called', type: 'text', max: 32 },
      { name: 'decision', type: 'text', max: 60 },
      { name: 'callback', type: 'text', max: 30 },
      { name: 'max_ms', type: 'number', onlyInt: true, min: 0 },
      { name: 'unlocked', type: 'bool' },
      { name: 'pin_failures', type: 'number', onlyInt: true, min: 0 },
      { name: 'answered_at', type: 'date' },
      { name: 'ended_at', type: 'date' },
      { name: 'billed_seconds', type: 'number', onlyInt: true, min: 0 },
      { name: 'model_usd', type: 'number' },
      { name: 'model_final', type: 'bool' },
      { name: 'carrier_usd', type: 'number' },
      { name: 'cost_usd', type: 'number' },
      { name: 'settled_at', type: 'date' },
      { name: 'end_reason', type: 'text', max: 80 },
      ...stamps,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_phone_calls_uuid ON phone_calls (call_uuid)',
      'CREATE INDEX idx_phone_calls_user ON phone_calls (user, created)',
      'CREATE INDEX idx_phone_calls_open ON phone_calls (settled_at, ended_at)',
    ],
  }));

  // "Call me back in 20 minutes" and "call me when Lisa's answer is ready".
  // The number is copied from the binding, never from the model.
  app.save(new Collection({
    type: 'base', name: 'phone_callbacks', ...locked,
    fields: [
      rel('user', users, { required: true, cascadeDelete: true }),
      rel('firm', firms, { required: true, cascadeDelete: true }),
      { name: 'phone', type: 'text', required: true, max: 16 },
      { name: 'reason', type: 'text', max: 300 },
      // A finished Lisa answer to read on the call back (the firm's own data, in its own database).
      { name: 'payload', type: 'text', max: 8000 },
      { name: 'due_at', type: 'date', required: true },
      { name: 'status', type: 'select', maxSelect: 1, values: ['scheduled', 'dialing', 'answered', 'missed', 'failed', 'cancelled'] },
      { name: 'attempts', type: 'number', onlyInt: true, min: 0 },
      { name: 'request_uuid', type: 'text', max: 80 },
      { name: 'call_uuid', type: 'text', max: 80 },
      ...stamps,
    ],
    indexes: ['CREATE INDEX idx_phone_callbacks_due ON phone_callbacks (status, due_at)'],
  }));

  // The PIN a caller says before matter data or actions. Separate from the
  // binding so changing the number keeps it. Failures are counted per hour
  // across calls, so redialling does not reset them.
  app.save(new Collection({
    type: 'base', name: 'phone_pins', ...locked,
    fields: [
      rel('user', users, { required: true, cascadeDelete: true }),
      { name: 'pin_hash', type: 'text', required: true, max: 200 },
      { name: 'fail_count', type: 'number', onlyInt: true, min: 0 },
      { name: 'fail_started', type: 'date' },
      ...stamps,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_phone_pins_user ON phone_pins (user)'],
  }));
}, (app) => {
  for (const n of ['phone_pins', 'phone_callbacks', 'phone_calls', 'phone_verifications', 'phone_bindings']) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
});
