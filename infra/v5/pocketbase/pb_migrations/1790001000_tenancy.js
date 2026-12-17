/// <reference path="../pb_data/types.d.ts" />
// Several firms on one deployment: hard tenant walls and the platform layer.
//
// 1. Accounts are only ever written by the server. The PocketBase defaults let
//    anyone sign up and let a user edit their own record, which would let a user
//    set their own `firm`, `role` or `platform_admin`. All three rules are closed;
//    profile and password changes go through /api/os/tokens/profile.
// 2. Every read rule checks the firm as well as the matter team, and requires an
//    account that is not disabled. `@request.auth.*` is loaded fresh on every
//    request, so disabling a person (or suspending their firm, which disables its
//    people) cuts off their open sessions at once, not when the token expires.
// 3. A firm can only read its own firm record.
// 4. Platform fields: firm subscription and status, `platform_admin` on users,
//    and `last_seen` for usage analytics. The platform owner sees counts and
//    usage, never matter content.

const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
const FIRM = LIVE + ' && firm = @request.auth.firm';
const TEAM = LIVE + ' && matter.firm = @request.auth.firm && matter.team.id ?= @request.auth.id';

const TEAM_SCOPED = ['sources', 'source_texts', 'plans', 'plan_steps', 'issues', 'work_products', 'evidence', 'approvals', 'deadlines', 'messages', 'outbox'];
const FIRM_SCOPED = ['clients', 'playbooks', 'compliance_controls', 'firm_intake', 'evaluations', 'clauses', 'library_documents'];

function setRead(c, rule) { c.listRule = rule; c.viewRule = rule; }

migrate((app) => {
  const users = app.findCollectionByNameOrId('users');
  users.createRule = null;
  users.updateRule = null;
  users.deleteRule = null;
  users.listRule = FIRM;
  users.viewRule = LIVE + ' && (id = @request.auth.id || firm = @request.auth.firm)';
  users.fields.add(new Field({ name: 'platform_admin', type: 'bool' }));
  users.fields.add(new Field({ name: 'last_seen', type: 'date' }));
  // Set when a firm is suspended, so reactivating it only re-enables those people.
  users.fields.add(new Field({ name: 'suspended_with_firm', type: 'bool', hidden: true }));
  // Second factor (authenticator app) for the platform owner. Hidden fields are
  // never returned to a browser, only to the server's superuser client.
  users.fields.add(new Field({ name: 'totp_enabled', type: 'bool' }));
  users.fields.add(new Field({ name: 'totp_secret', type: 'text', max: 200, hidden: true }));
  users.fields.add(new Field({ name: 'totp_pending', type: 'text', max: 200, hidden: true }));
  users.fields.add(new Field({ name: 'totp_last_step', type: 'number', hidden: true }));
  users.fields.add(new Field({ name: 'recovery_hashes', type: 'json', maxSize: 20000, hidden: true }));
  app.save(users);

  const firms = app.findCollectionByNameOrId('firms');
  setRead(firms, LIVE + ' && id = @request.auth.firm');
  firms.fields.add(new Field({ name: 'status', type: 'select', maxSelect: 1, values: ['trial', 'active', 'suspended', 'cancelled'] }));
  firms.fields.add(new Field({ name: 'plan', type: 'text', max: 100 }));
  firms.fields.add(new Field({ name: 'seats', type: 'number', onlyInt: true, min: 0 }));
  firms.fields.add(new Field({ name: 'trial_ends', type: 'date' }));
  firms.fields.add(new Field({ name: 'renews_on', type: 'date' }));
  firms.fields.add(new Field({ name: 'price_monthly', type: 'number', min: 0 }));
  firms.fields.add(new Field({ name: 'currency', type: 'text', max: 3 }));
  firms.fields.add(new Field({ name: 'ai_budget_usd', type: 'number', min: 0 }));
  firms.fields.add(new Field({ name: 'billing_email', type: 'text', max: 300 }));
  firms.fields.add(new Field({ name: 'onboarded_at', type: 'date' }));
  // Platform owner's own notes; never sent to the firm's people.
  firms.fields.add(new Field({ name: 'platform_notes', type: 'text', max: 5000, hidden: true }));
  app.save(firms);

  const matters = app.findCollectionByNameOrId('matters');
  setRead(matters, FIRM + ' && team.id ?= @request.auth.id');
  app.save(matters);

  for (const n of TEAM_SCOPED) {
    const c = app.findCollectionByNameOrId(n);
    setRead(c, TEAM);
    app.save(c);
  }
  for (const n of FIRM_SCOPED) {
    const c = app.findCollectionByNameOrId(n);
    setRead(c, FIRM);
    app.save(c);
  }

  const events = app.findCollectionByNameOrId('events');
  setRead(events, FIRM + ' && (matter.team.id ?= @request.auth.id || matter = "")');
  app.save(events);

  const memories = app.findCollectionByNameOrId('memories');
  setRead(memories, FIRM + ' && (scope = "firm" || matter.team.id ?= @request.auth.id)');
  app.save(memories);

  const tokens = app.findCollectionByNameOrId('api_tokens');
  setRead(tokens, LIVE + ' && user = @request.auth.id');
  app.save(tokens);

  // Metered usage that is not an audit event (transcription minutes, voice
  // minutes): one row per firm, day and kind. Server only.
  app.save(new Collection({
    type: 'base', name: 'usage_daily', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      { name: 'day', type: 'text', max: 10, required: true },
      { name: 'kind', type: 'text', max: 40, required: true },
      { name: 'quantity', type: 'number' },
      { name: 'calls', type: 'number' },
      { name: 'cost_usd', type: 'number' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE UNIQUE INDEX idx_usage_daily ON usage_daily (firm, day, kind)'],
  }));

  // Existing firms were set up before subscriptions existed: treat them as active.
  for (const f of app.findAllRecords('firms')) {
    if (!f.get('status')) f.set('status', 'active');
    if (!f.get('currency')) f.set('currency', f.get('region') === 'IN' ? 'INR' : 'USD');
    app.save(f);
  }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('usage_daily')); } catch (_) {}
  const users = app.findCollectionByNameOrId('users');
  for (const n of ['platform_admin', 'last_seen', 'suspended_with_firm', 'totp_enabled', 'totp_secret', 'totp_pending', 'totp_last_step', 'recovery_hashes']) users.fields.removeByName(n);
  app.save(users);
  const firms = app.findCollectionByNameOrId('firms');
  for (const n of ['status', 'plan', 'seats', 'trial_ends', 'renews_on', 'price_monthly', 'currency', 'ai_budget_usd', 'billing_email', 'onboarded_at', 'platform_notes']) firms.fields.removeByName(n);
  setRead(firms, '@request.auth.id != ""');
  app.save(firms);
});
