/// <reference path="../pb_data/types.d.ts" />
// CouncilGPT OS (v5) — the matter-native schema.
//
// The matter is the security, context, workflow and audit boundary. Every
// matter-scoped collection carries a `matter` relation and can only be read by
// members of that matter's team. Clients never write directly: all mutations
// go through the app's server routes (which evaluate policy and emit an audit
// event) or through the Lisa execution engine (superuser). The audit trail
// (`events`) is append-only: no client can create, edit or delete it.

const AUTHED = '@request.auth.id != ""';
const TEAM = AUTHED + ' && matter.team.id ?= @request.auth.id';
const FIRM = AUTHED + ' && firm = @request.auth.firm';

function text(name, opts) { return Object.assign({ name, type: 'text', max: 20000 }, opts || {}); }
function bigText(name, max) { return { name, type: 'text', max: max || 2000000 }; }
function num(name, opts) { return Object.assign({ name, type: 'number' }, opts || {}); }
function bool(name) { return { name, type: 'bool' }; }
function date(name) { return { name, type: 'date' }; }
function json(name, maxSize) { return { name, type: 'json', maxSize: maxSize || 2000000 }; }
function select(name, values, opts) { return Object.assign({ name, type: 'select', maxSelect: 1, values }, opts || {}); }
function rel(name, collectionId, opts) {
  return Object.assign({ name, type: 'relation', collectionId, maxSelect: 1, cascadeDelete: false }, opts || {});
}
function stamps() {
  return [
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ];
}
function base(app, name, fields, rules, indexes) {
  const c = new Collection({
    type: 'base',
    name,
    listRule: rules.read,
    viewRule: rules.read,
    createRule: rules.create === undefined ? null : rules.create,
    updateRule: rules.update === undefined ? null : rules.update,
    deleteRule: null,
    fields: fields.concat(stamps()),
    indexes: indexes || [],
  });
  app.save(c);
  return app.findCollectionByNameOrId(name);
}

migrate((app) => {
  // ── Firm (tenant) ────────────────────────────────────────────────────────
  const firms = base(app, 'firms', [
    text('name', { required: true }),
    text('slug', { required: true }),
    select('region', ['US', 'IN']),
    json('settings'),
    json('intake'),
  ], { read: AUTHED }, ['CREATE UNIQUE INDEX idx_firms_slug ON firms (slug)']);

  // ── Users: roles + firm membership ───────────────────────────────────────
  const users = app.findCollectionByNameOrId('users');
  users.fields.add(new Field({ name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1 }));
  users.fields.add(new Field({ name: 'role', type: 'select', maxSelect: 1, values: ['partner', 'associate', 'paralegal', 'knowledge', 'admin'] }));
  users.fields.add(new Field({ name: 'title', type: 'text', max: 200 }));
  users.fields.add(new Field({ name: 'initials', type: 'text', max: 4 }));
  users.fields.add(new Field({ name: 'office', type: 'text', max: 200 }));
  users.listRule = AUTHED + ' && firm = @request.auth.firm';
  users.viewRule = AUTHED + ' && (id = @request.auth.id || firm = @request.auth.firm)';
  app.save(users);

  const clients = base(app, 'clients', [
    rel('firm', firms.id, { required: true }),
    text('name', { required: true }),
    text('industry'),
    json('ai_policy'),
    text('notes'),
  ], { read: FIRM });

  const playbooks = base(app, 'playbooks', [
    rel('firm', firms.id),
    text('name', { required: true }),
    text('practice'),
    text('description'),
    bigText('content', 400000),
    json('positions'),
    text('owner'),
    date('effective_date'),
  ], { read: FIRM });

  // ── Matter ───────────────────────────────────────────────────────────────
  const matters = base(app, 'matters', [
    rel('firm', firms.id, { required: true }),
    rel('client', clients.id),
    text('name', { required: true }),
    text('number'),
    text('practice'),
    text('matter_type'),
    json('jurisdictions'),
    select('region', ['US', 'IN']),
    select('classification', ['privileged_confidential', 'confidential', 'internal']),
    text('objective', { max: 5000 }),
    date('target_date'),
    select('status', ['onboarding', 'active', 'on_hold', 'closed']),
    text('phase'),
    rel('team', users.id, { maxSelect: 50 }),
    rel('responsible_partner', users.id),
    rel('walled_users', users.id, { maxSelect: 200 }),
    json('execution_policy'),
    json('client_ai_policy'),
    json('deal'),
    rel('playbook', playbooks.id),
    json('health'),
    select('lisa_state', ['idle', 'planning', 'running', 'waiting', 'blocked']),
    text('lisa_note', { max: 500 }),
    date('last_activity'),
    bigText('summary', 20000),
    rel('created_by', users.id),
  ], { read: AUTHED + ' && team.id ?= @request.auth.id' });

  // ── Sources (the matter record) ──────────────────────────────────────────
  const sources = base(app, 'sources', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    text('title', { required: true }),
    { name: 'file', type: 'file', maxSelect: 1, maxSize: 52428800, protected: true },
    text('filename'),
    text('folder'),
    select('kind', ['contract', 'corporate', 'finance', 'employment', 'real_estate', 'ip', 'litigation', 'regulatory', 'correspondence', 'playbook', 'other']),
    text('doc_type'),
    text('counterparty'),
    json('parties'),
    text('summary', { max: 4000 }),
    select('status', ['queued', 'extracting', 'indexed', 'reviewing', 'reviewed', 'failed']),
    text('version'),
    num('version_no'),
    text('content_hash'),
    text('mime'),
    num('size'),
    num('pages'),
    num('chars'),
    num('segments_count'),
    select('origin', ['upload', 'data_room', 'email', 'dms', 'generated']),
    date('received_at'),
    select('trust', ['untrusted', 'trusted']),
    json('injection_flags'),
    json('meta'),
    text('error'),
    rel('uploaded_by', users.id),
  ], { read: TEAM });
  const sourcesC = app.findCollectionByNameOrId('sources');
  sourcesC.fields.add(new Field({ name: 'supersedes', type: 'relation', collectionId: sources.id, maxSelect: 1 }));
  app.save(sourcesC);

  base(app, 'source_texts', [
    rel('source', sources.id, { required: true, cascadeDelete: true }),
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    bigText('text', 4000000),
    json('segments', 8000000),
  ], { read: TEAM }, ['CREATE UNIQUE INDEX idx_source_texts_source ON source_texts (source)']);

  // ── Plans & durable steps ────────────────────────────────────────────────
  const plans = base(app, 'plans', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    select('kind', ['objective', 'incremental', 'followup']),
    text('objective', { max: 5000 }),
    select('status', ['compiling', 'proposed', 'approved', 'running', 'paused', 'completed', 'cancelled', 'failed']),
    text('summary', { max: 5000 }),
    json('assumptions'),
    json('questions'),
    num('version'),
    rel('requested_by', users.id),
    rel('approved_by', users.id),
    date('approved_at'),
    date('completed_at'),
    text('model'),
    text('error'),
    num('cost_usd'),
  ], { read: TEAM });

  const steps = base(app, 'plan_steps', [
    rel('plan', plans.id, { required: true, cascadeDelete: true }),
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    text('key', { required: true }),
    num('seq'),
    text('title', { required: true }),
    text('description', { max: 4000 }),
    text('capability', { required: true }),
    json('params'),
    json('depends_on'),
    num('risk_class'),
    json('policy_decision'),
    bool('requires_approval'),
    select('status', ['queued', 'running', 'waiting_approval', 'waiting_judgment', 'completed', 'failed', 'skipped', 'cancelled', 'blocked']),
    num('progress'),
    text('progress_note', { max: 500 }),
    json('output', 4000000),
    date('started_at'),
    date('finished_at'),
    date('heartbeat_at'),
    num('attempts'),
    text('idempotency_key'),
    text('error', { max: 4000 }),
    num('cost_usd'),
  ], { read: TEAM }, ['CREATE UNIQUE INDEX idx_steps_idem ON plan_steps (idempotency_key) WHERE idempotency_key != ""']);

  // ── Issues & evidence ────────────────────────────────────────────────────
  const issues = base(app, 'issues', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    rel('source', sources.id),
    rel('plan', plans.id),
    rel('step', steps.id),
    text('key'),
    text('topic'),
    text('title', { required: true, max: 500 }),
    text('description', { max: 8000 }),
    select('severity', ['high', 'medium', 'low']),
    select('status', ['open', 'needs_judgment', 'resolved', 'accepted', 'dismissed', 'superseded']),
    select('consent_required', ['yes', 'no', 'ambiguous', 'n_a']),
    text('counterparty'),
    text('section'),
    text('playbook_ref'),
    text('playbook_position', { max: 4000 }),
    text('deviation', { max: 4000 }),
    text('recommendation', { max: 4000 }),
    text('action_required', { max: 2000 }),
    json('readings'),
    json('council'),
    select('change', ['new', 'changed', 'unchanged']),
    text('change_note', { max: 2000 }),
    bool('verified'),
    text('resolution', { max: 4000 }),
    rel('resolved_by', users.id),
    date('resolved_at'),
    rel('assignee', users.id),
  ], { read: TEAM });

  const workProducts = base(app, 'work_products', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    select('kind', ['diligence_memo', 'consent_matrix', 'issue_register', 'review_pack', 'email_draft', 'closing_checklist', 'research_note', 'change_report', 'other']),
    text('title', { required: true, max: 500 }),
    select('status', ['draft', 'in_review', 'approved', 'delivered', 'superseded']),
    num('version'),
    bigText('content', 1500000),
    json('data', 4000000),
    { name: 'file', type: 'file', maxSelect: 1, maxSize: 52428800, protected: true },
    text('content_hash'),
    rel('plan', plans.id),
    rel('step', steps.id),
    num('citations_total'),
    num('citations_verified'),
    select('author', ['lisa', 'user']),
    rel('approved_by', users.id),
    date('approved_at'),
  ], { read: TEAM });

  base(app, 'evidence', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    rel('issue', issues.id, { cascadeDelete: true }),
    rel('work_product', workProducts.id),
    rel('source', sources.id),
    text('source_hash'),
    text('version'),
    text('locator', { max: 300 }),
    num('page'),
    text('quote', { max: 6000 }),
    num('start'),
    num('end'),
    select('match', ['exact', 'normalized', 'fuzzy', 'unverified']),
    select('authority_type', ['client_document', 'firm_precedent', 'primary_authority', 'persuasive_authority', 'secondary_source', 'model_inference']),
    text('citation', { max: 500 }),
    text('url', { max: 1000 }),
    text('court', { max: 300 }),
    text('note', { max: 2000 }),
    bool('verified'),
    bool('human_reviewed'),
    rel('reviewed_by', users.id),
    date('reviewed_at'),
  ], { read: TEAM });

  // ── Approvals (the professional-control layer) ───────────────────────────
  const approvals = base(app, 'approvals', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    rel('plan', plans.id),
    rel('step', steps.id),
    rel('work_product', workProducts.id),
    text('action', { required: true }),
    num('risk_class'),
    text('title', { required: true, max: 500 }),
    text('summary', { max: 4000 }),
    text('reason', { max: 2000 }),
    text('policy', { max: 2000 }),
    json('payload'),
    num('basis_count'),
    num('unresolved_count'),
    select('status', ['pending', 'approved', 'rejected', 'returned', 'expired']),
    select('required_role', ['partner', 'associate', 'any']),
    rel('decided_by', users.id),
    date('decided_at'),
    text('decision_note', { max: 4000 }),
    text('payload_hash'),
  ], { read: TEAM });
  const stepsC = app.findCollectionByNameOrId('plan_steps');
  stepsC.fields.add(new Field({ name: 'approval', type: 'relation', collectionId: approvals.id, maxSelect: 1 }));
  app.save(stepsC);

  base(app, 'deadlines', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    text('title', { required: true, max: 500 }),
    date('due'),
    text('due_text', { max: 200 }),
    select('kind', ['signing', 'closing', 'internal', 'regulatory', 'contractual', 'condition', 'other']),
    select('status', ['open', 'met', 'missed', 'waived']),
    rel('source', sources.id),
    text('note', { max: 2000 }),
    bool('created_by_lisa'),
  ], { read: TEAM });

  // ── Conversation with Lisa (inside the matter) ───────────────────────────
  base(app, 'messages', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    select('role', ['user', 'lisa']),
    bigText('content', 200000),
    json('citations'),
    json('actions'),
    select('status', ['pending', 'running', 'complete', 'failed']),
    rel('user', users.id),
    text('error', { max: 2000 }),
    num('cost_usd'),
  ], { read: TEAM });

  // ── External-action outbox (local demo — never delivered) ────────────────
  base(app, 'outbox', [
    rel('matter', matters.id, { required: true, cascadeDelete: true }),
    rel('approval', approvals.id),
    select('channel', ['email']),
    json('to'),
    json('cc'),
    text('subject', { max: 1000 }),
    bigText('body', 200000),
    select('status', ['queued', 'sent', 'failed']),
    date('sent_at'),
    rel('approved_by', users.id),
    text('note', { max: 1000 }),
  ], { read: TEAM });

  // ── Audit trail: append-only ─────────────────────────────────────────────
  base(app, 'events', [
    rel('firm', firms.id),
    rel('matter', matters.id, { cascadeDelete: false }),
    select('actor_type', ['user', 'lisa', 'system', 'integration']),
    rel('actor', users.id),
    text('actor_label', { max: 200 }),
    text('type', { required: true, max: 100 }),
    text('summary', { max: 2000 }),
    json('detail'),
    text('resource_type', { max: 100 }),
    text('resource_id', { max: 100 }),
    json('policy'),
    text('model', { max: 100 }),
    num('cost_usd'),
    num('tokens_in'),
    num('tokens_out'),
    text('request_hash', { max: 128 }),
    text('result_hash', { max: 128 }),
    text('prev_hash', { max: 128 }),
    text('hash', { max: 128 }),
    text('region', { max: 10 }),
  ], { read: AUTHED + ' && (matter.team.id ?= @request.auth.id || (matter = "" && firm = @request.auth.firm))' });

  // ── Firm governance ──────────────────────────────────────────────────────
  base(app, 'compliance_controls', [
    rel('firm', firms.id),
    text('control_id', { required: true }),
    text('domain'),
    select('priority', ['Critical', 'High', 'Medium', 'Low']),
    text('requirement', { max: 4000 }),
    text('target', { max: 4000 }),
    text('verification', { max: 4000 }),
    text('owner'),
    select('status', ['Not Started', 'In Progress', 'Implemented', 'Verified', 'Not Applicable']),
    text('evidence', { max: 4000 }),
    text('source_url', { max: 1000 }),
    json('check'),
  ], { read: FIRM });

  base(app, 'firm_intake', [
    rel('firm', firms.id),
    text('field_id', { required: true }),
    text('section'),
    text('question', { max: 2000 }),
    text('required'),
    text('value', { max: 4000 }),
    text('allowed', { max: 2000 }),
    text('variable'),
    text('effect', { max: 2000 }),
    num('seq'),
  ], { read: FIRM });

  base(app, 'evaluations', [
    rel('firm', firms.id),
    text('name', { required: true }),
    text('dataset'),
    text('model'),
    json('metrics'),
    json('results', 8000000),
    date('run_at'),
    text('notes', { max: 4000 }),
  ], { read: FIRM });
}, (app) => {
  for (const n of ['evaluations', 'firm_intake', 'compliance_controls', 'events', 'outbox', 'messages', 'deadlines', 'approvals', 'evidence', 'work_products', 'issues', 'plan_steps', 'plans', 'source_texts', 'sources', 'matters', 'playbooks', 'clients']) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
});
