/**
 * v4 PocketBase schema additions (idempotent, non-destructive).
 *
 * v4 is the FIRM tier: tenancy, retrieval, and the knowledge layer.
 *
 *   organizations         one firm — plan, seats, budget, capabilities, house style
 *   org_memberships       one person's place in it — role, practice group, seat cap
 *   ethical_walls         a matter screened from named users (conflicts / Chinese wall)
 *   document_chunks       passage-level index of vault documents (embeddings + page anchors)
 *   firm_clauses          the firm's own clause bank, with positions and fallbacks
 *   firm_precedents       vault documents promoted to firm-wide precedent
 *   addin_pairings        one-time codes that hand a web session to the Word add-in
 *   agent_runs.org_id     denormalized tenant id, so matter billback is one query
 *
 * EVERY collection here is SUPERUSER-ONLY (all five API rules null). For the
 * tenancy tables that is because a member must not be able to enumerate the
 * firm's roster, seat caps or conflicts screens from the browser. For
 * `document_chunks` it is because the obvious alternative rule is subtly wrong —
 * see the long comment at that collection. For `addin_pairings` it is because a
 * row holds a live session token.
 *
 * Access is therefore enforced in code, at exactly two places: server routes
 * check the caller's firm role (lib/org/org-server.ts), and retrieval proves
 * case access by reading the parent case with the CALLER's own token before it
 * touches the index (agent-worker/src/retrieval/access.ts).
 *
 *   PB_URL=https://staging.us.councilgpt.com PB_ADMIN_EMAIL=... PB_ADMIN_PASSWORD=... \
 *     node scripts/setup-v4.mjs
 *
 * Run it AFTER setup-v3.mjs. Safe to re-run.
 */
import PocketBase from 'pocketbase';

const PB_URL = process.env.PB_URL || process.env.POCKETBASE_URL || 'https://staging.us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('Set PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD (PocketBase superuser).');
  process.exit(1);
}

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

const text = (name, opts = {}) => ({ name, type: 'text', ...opts });
const json = (name, maxSize = 5_000_000) => ({ name, type: 'json', maxSize });
const number = (name, opts = {}) => ({ name, type: 'number', ...opts });
const bool = (name) => ({ name, type: 'bool' });
const select = (name, values, maxSelect = 1) => ({ name, type: 'select', maxSelect, values });
const created = { name: 'created', type: 'autodate', onCreate: true, onUpdate: false };
const updated = { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true };

async function collectionId(name) {
  const col = await pb.collections.getOne(name);
  return col.id;
}

async function addFields(collectionName, fields) {
  let col;
  try {
    col = await pb.collections.getOne(collectionName);
  } catch (err) {
    if (err?.status === 404) {
      console.log(`! ${collectionName}: does not exist, skipping field additions`);
      return;
    }
    throw err;
  }
  const have = new Set((col.fields || []).map((f) => f.name));
  const missing = fields.filter((f) => !have.has(f.name));
  if (!missing.length) {
    console.log(`= ${collectionName}: fields already present`);
    return;
  }
  await pb.collections.update(col.id, { fields: [...col.fields, ...missing] });
  console.log(`+ ${collectionName}: added ${missing.map((f) => f.name).join(', ')}`);
}

async function ensureCollection(def) {
  try {
    const existing = await pb.collections.getOne(def.name);
    const have = new Set((existing.fields || []).map((f) => f.name));
    const missing = def.fields.filter((f) => !have.has(f.name));
    const patch = {};
    if (missing.length) patch.fields = [...existing.fields, ...missing];
    if (def.indexes) patch.indexes = def.indexes;
    // Rules are re-asserted every run: a hand-edit in the PB admin UI that opens
    // up a tenancy collection is a security regression, and this script is the
    // reproducible baseline that closes it again.
    for (const rule of ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']) {
      if (rule in def && existing[rule] !== def[rule]) patch[rule] = def[rule];
    }
    if (Object.keys(patch).length) {
      await pb.collections.update(existing.id, patch);
      console.log(`~ ${def.name}: updated (${missing.map((f) => f.name).join(', ') || 'rules/indexes'})`);
    } else {
      console.log(`= ${def.name}: up to date`);
    }
  } catch (err) {
    if (err?.status !== 404) throw err;
    await pb.collections.create(def);
    console.log(`+ ${def.name}: created`);
  }
}

async function main() {
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  console.log(`Authenticated as superuser on ${PB_URL}`);

  const usersId = await collectionId('users');
  const casesId = await collectionId('cases');
  const documentsId = await collectionId('documents');

  const rel = (name, collectionId_, opts = {}) => ({
    name,
    type: 'relation',
    collectionId: collectionId_,
    cascadeDelete: false,
    maxSelect: 1,
    ...opts,
  });

  // ---- Tenancy ----

  await ensureCollection({
    name: 'organizations',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text('name', { required: true, max: 200 }),
      text('slug', { required: true, max: 40 }),
      select('plan', ['trial', 'professional', 'enterprise']),
      number('seats'),
      number('monthly_budget_usd'),
      json('capabilities', 100_000),
      select('data_region', ['us', 'eu', 'in', 'uk', 'au']),
      json('security', 50_000),
      json('practice_groups', 50_000),
      json('house_style', 200_000),
      text('billing_email', { max: 200 }),
      text('notes', { max: 2000 }),
      created,
      updated,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_organizations_slug ON organizations (slug)'],
  });

  const orgsId = await collectionId('organizations');

  await ensureCollection({
    name: 'org_memberships',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel('org', orgsId, { required: true, cascadeDelete: true }),
      rel('user', usersId, { required: true, cascadeDelete: true }),
      select('role', ['owner', 'admin', 'member', 'guest']),
      select('status', ['active', 'invited', 'suspended']),
      text('practice_group', { max: 120 }),
      text('title', { max: 120 }),
      number('monthly_cap_usd'),
      rel('invited_by', usersId),
      text('invite_token', { max: 80, hidden: true }),
      created,
      updated,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_org_memberships_org_user ON org_memberships (org, user)',
      'CREATE INDEX idx_org_memberships_user ON org_memberships (user, status)',
    ],
  });

  await ensureCollection({
    name: 'ethical_walls',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel('org', orgsId, { cascadeDelete: true }),
      rel('caseId', casesId, { required: true, cascadeDelete: true }),
      rel('blocked_users', usersId, { maxSelect: 200 }),
      rel('allowed_users', usersId, { maxSelect: 200 }),
      text('reason', { max: 1000 }),
      rel('created_by', usersId),
      created,
      updated,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_ethical_walls_case ON ethical_walls (caseId)'],
  });

  // ---- Retrieval ----
  //
  // Superuser-only, deliberately. The obvious alternative — a listRule that
  // back-references case_memberships — needs two `?=` clauses (userId AND
  // caseId), and PocketBase evaluates each against the collection independently,
  // so they can be satisfied by two DIFFERENT membership rows. That rule reads as
  // if it scopes access and does not. Rather than ship a subtly wrong rule over
  // matter content, retrieval goes through the superuser client behind an
  // explicit access proof: the caller's own token must be able to read the parent
  // case first (assertCaseReadable in agent-worker/src/retrieval/access.ts), which
  // lets PocketBase's existing, already-audited `cases` rule make the decision.
  await ensureCollection({
    name: 'document_chunks',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel('caseId', casesId, { required: true, cascadeDelete: true }),
      rel('documentId', documentsId, { required: true, cascadeDelete: true }),
      rel('org', orgsId),
      number('chunk_index'),
      number('page_from'),
      number('page_to'),
      // The passage itself. 8k chars is well above the ~1,200-token target so a
      // heading-heavy chunk that overshoots is still stored, not silently cut.
      text('text', { max: 8000 }),
      text('heading', { max: 400 }),
      // int8-quantized embedding, base64. 512 dims -> 512 bytes -> ~684 chars.
      // Stored as text rather than json so PocketBase doesn't parse an array of
      // 512 numbers on every row of every search.
      text('embedding', { max: 4000 }),
      number('embedding_dims'),
      // Scale factor used to quantize; needed to dequantize on read.
      number('embedding_scale'),
      number('token_count'),
      // sha256 of the source text — lets a re-index skip unchanged documents.
      text('content_hash', { max: 64 }),
      text('model', { max: 80 }),
      // Set when the document is promoted to firm-wide precedent, so a
      // cross-matter precedent search can filter without a second join.
      bool('is_precedent'),
      created,
    ],
    indexes: [
      'CREATE INDEX idx_document_chunks_case ON document_chunks (caseId)',
      'CREATE INDEX idx_document_chunks_doc ON document_chunks (documentId, chunk_index)',
      'CREATE INDEX idx_document_chunks_precedent ON document_chunks (org, is_precedent)',
    ],
  });

  // Index bookkeeping, so the UI can show "12 of 40 documents indexed" without
  // counting chunks, and the indexer knows what it already did.
  await ensureCollection({
    name: 'document_index_state',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel('caseId', casesId, { required: true, cascadeDelete: true }),
      rel('documentId', documentsId, { required: true, cascadeDelete: true }),
      select('status', ['pending', 'indexing', 'indexed', 'failed', 'skipped']),
      number('chunk_count'),
      number('char_count'),
      text('content_hash', { max: 64 }),
      text('model', { max: 80 }),
      text('error', { max: 1000 }),
      number('cost_usd'),
      created,
      updated,
    ],
    indexes: ['CREATE UNIQUE INDEX idx_document_index_state_doc ON document_index_state (documentId)'],
  });

  // ---- Firm knowledge ----

  await ensureCollection({
    name: 'firm_clauses',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel('org', orgsId, { cascadeDelete: true }),
      text('title', { required: true, max: 300 }),
      text('category', { max: 120 }),
      text('jurisdiction', { max: 120 }),
      // Which side the wording favours — the axis a negotiator actually thinks in.
      select('position', ['favorable', 'balanced', 'concessive', 'fallback']),
      text('body', { max: 20000 }),
      text('guidance', { max: 4000 }),
      json('tags', 20_000),
      // Ordered fallback ladder: clause ids to offer as you concede ground.
      json('fallbacks', 20_000),
      rel('source_document', documentsId),
      rel('approved_by', usersId),
      bool('approved'),
      number('usage_count'),
      text('embedding', { max: 4000 }),
      number('embedding_dims'),
      number('embedding_scale'),
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_firm_clauses_org ON firm_clauses (org, category)',
      'CREATE INDEX idx_firm_clauses_approved ON firm_clauses (org, approved)',
    ],
  });

  await ensureCollection({
    name: 'firm_precedents',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel('org', orgsId, { cascadeDelete: true }),
      rel('documentId', documentsId, { required: true, cascadeDelete: true }),
      rel('sourceCase', casesId),
      text('title', { required: true, max: 300 }),
      text('doc_type', { max: 120 }),
      text('jurisdiction', { max: 120 }),
      text('practice_group', { max: 120 }),
      text('summary', { max: 4000 }),
      json('tags', 20_000),
      // A precedent is only trustworthy if a human said so. Unapproved rows are
      // never retrieved for drafting.
      bool('approved'),
      rel('approved_by', usersId),
      rel('added_by', usersId),
      number('usage_count'),
      // Deal metadata a lawyer would filter on when hunting for a precedent.
      text('counterparty_type', { max: 200 }),
      text('deal_value', { max: 80 }),
      created,
      updated,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_firm_precedents_doc ON firm_precedents (documentId)',
      'CREATE INDEX idx_firm_precedents_org ON firm_precedents (org, approved)',
    ],
  });

  // ---- Word add-in pairing ----
  //
  // Superuser-only and non-negotiable: a row holds a live session token. The
  // code is stored HASHED so the table is not a list of working codes, and both
  // sensitive fields are `hidden` so even a superuser listing does not print
  // them by accident. Rows are short-lived — see lib/addin/pairing.ts.
  await ensureCollection({
    name: 'addin_pairings',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text('code_hash', { required: true, max: 64, hidden: false }),
      text('token', { required: true, hidden: true }),
      rel('user', usersId, { required: true, cascadeDelete: true }),
      { name: 'expires', type: 'date', required: true },
      bool('used'),
      text('client', { max: 40 }),
      created,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_addin_pairings_code ON addin_pairings (code_hash)',
      'CREATE INDEX idx_addin_pairings_user ON addin_pairings (user, used)',
    ],
  });

  // ---- Denormalized tenant id for billback ----
  //
  // Matter cost rollups filter by org + period + case. Joining agent_runs ->
  // users -> org_memberships on every report is three round-trips per query;
  // stamping the tenant at run creation makes it one.
  await addFields('agent_runs', [rel('org_id', orgsId), text('practice_group', { max: 120 })]);

  // Client/matter identifiers so billback lines up with the firm's own billing
  // system instead of only with LISA's internal case ids.
  await addFields('cases', [
    text('client_matter_number', { max: 80 }),
    text('practice_group', { max: 120 }),
    text('billing_client_id', { max: 80 }),
    rel('org', orgsId),
  ]);

  console.log('\nv4 schema ready.');
  console.log('Next: node scripts/seed-firm-clauses.mjs --org <orgId>   (seeds the clause bank)');
}

main().catch((err) => {
  console.error(err?.response ?? err);
  process.exit(1);
});
