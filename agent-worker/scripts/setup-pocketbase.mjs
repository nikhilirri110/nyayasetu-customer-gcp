/**
 * Creates the `agent_runs` and `push_tokens` collections in PocketBase with the
 * right fields and owner-only API rules (so the client can realtime-subscribe to
 * its own runs). Idempotent — skips collections that already exist.
 *
 * Also seeds the editable model-pricing overrides into the existing `global`
 * collection (record id `pricing`, json field `data`) so prices can be changed
 * from the PocketBase admin UI without redeploying the worker. The seed only
 * runs if the record is absent; pass PB_RESEED_PRICING=1 to overwrite it with
 * the worker's current DEFAULT_PRICING.
 *
 * Run:
 *   PB_ADMIN_EMAIL=you@x.com PB_ADMIN_PASSWORD=*** bun run scripts/setup-pocketbase.mjs
 * (PB_URL defaults to POCKETBASE_URL / NEXT_PUBLIC_POCKETBASE_URL.)
 */
import PocketBase from 'pocketbase';
import { DEFAULT_PRICING, PRICING_GLOBAL_ID } from '../src/pricing.ts';
import { DEFAULT_LIMITS, LIMITS_GLOBAL_ID } from '../src/limits.ts';

const PB_URL =
  process.env.PB_URL ||
  process.env.POCKETBASE_URL ||
  process.env.NEXT_PUBLIC_POCKETBASE_URL ||
  'https://us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD;

// Only the direct `bun run scripts/setup-pocketbase.mjs` invocation writes to
// PocketBase. Importing this module (verify-pb-rules.mjs reads `collections`
// from it, so the two can never disagree) must not require credentials or
// mutate anything.
const IS_MAIN = import.meta.main ?? import.meta.url === `file://${process.argv[1]}`;

if (IS_MAIN && (!EMAIL || !PASSWORD)) {
  console.error('Set PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD (PocketBase superuser).');
  process.exit(1);
}

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

const OWNER = 'user_id = @request.auth.id';
// Every rule below starts here: signed in, approved (status), and verified.
const AUTHED =
  '@request.auth.id != "" && @request.auth.status = true && @request.auth.verified = true';

// Case-membership check for collections that carry a plain-text `caseId`: the
// requester must own the matching `cases` record (lawyerId) or hold an active
// row in the private `case_memberships` collection for it. PocketBase groups
// each `@collection.<name>.*` set into one join, so the conditions inside a
// branch all apply to the same matched record — this is how case scoping stays
// enforceable even though `caseId` isn't a relation field.
//
// `adminOnly` additionally requires the membership to carry role "admin". Reads
// are open to every member; writes are owner/admin only, matching
// ROLE_PERMISSIONS in lib/types/collaboration.ts (view and approver have no
// create/edit/delete permissions).
// `subject` is whose membership is being checked — usually the caller, but
// `notifications` also has to check the *recipient*. Two joins on the same
// collection in one rule must carry distinct `:alias` suffixes or PocketBase
// merges them into a single join and the two checks collapse into one.
const caseScopeFor = (subject, { adminOnly = false, alias = '' } = {}) => {
  const m = alias ? `@collection.case_memberships:${alias}` : '@collection.case_memberships';
  return (
    `((@collection.cases.id ?= caseId && @collection.cases.lawyerId ?= ${subject}) || ` +
    `(${m}.caseId ?= caseId && ${m}.userId ?= ${subject} && ${m}.status ?= "active"` +
    (adminOnly ? ` && ${m}.role ?= "admin"` : '') +
    '))'
  );
};

const caseScope = (adminOnly) => caseScopeFor('@request.auth.id', { adminOnly });

// Read rule: any active member of the case.
const CASE_MEMBER = `${AUTHED} && ${caseScope(false)}`;

// Write rule builder. `own` binds a record field to the caller (so a create
// can't be attributed to someone else); `immutable` freezes fields that must
// never change after creation — without `caseId:changed = false` an admin on
// case A could move a record into case B and escape their own scope.
//
// Clause order is significant only in that it must reproduce the strings
// already live on PocketBase byte-for-byte: these collections carry
// `forceRules: true`, so any divergence here is silently written to the server
// on the next `setup:pb`. Verify with scripts/verify-pb-rules.mjs before
// changing anything in this block.
const caseWrite = ({ own, immutable = [] } = {}) =>
  [
    AUTHED,
    own && `${own} = @request.auth.id`,
    caseScope(true),
    ...immutable.map((field) => `@request.body.${field}:changed = false`),
  ]
    .filter(Boolean)
    .join(' && ');

const text = (name, opts = {}) => ({ name, type: 'text', ...opts });
const json = (name) => ({ name, type: 'json', maxSize: 5_000_000 });
const created = { name: 'created', type: 'autodate', onCreate: true, onUpdate: false };
const updated = { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true };

export const collections = [
  {
    name: 'agent_runs',
    type: 'base',
    listRule: OWNER,
    viewRule: OWNER,
    createRule: OWNER,
    updateRule: OWNER,
    deleteRule: OWNER,
    fields: [
      text('chat_id'),
      text('user_id'),
      text('case_id'),
      // Job routing: which handler runs this row. Absent/'' (all historical
      // rows) means the assistant agent — fully backward compatible.
      { name: 'kind', type: 'select', maxSelect: 1, values: ['assistant', 'intake', 'review', 'doc_check', 'doc_edit', 'extract'] },
      // The domain record this job operates on (intakeSessions id / tableReview
      // id). Plain text so the app can filter active runs per record cheaply.
      text('ref_id'),
      json('payload'), // kind-specific job input, e.g. { sessionId } / { tableId, columnIds }
      json('progress'), // kind-specific live progress, e.g. { total, completed, failed }
      { name: 'status', type: 'select', maxSelect: 1, values: ['queued', 'running', 'completed', 'failed', 'cancelled'] },
      json('input_message'),
      text('auth_token'),
      text('model'),
      text('partial_text', { max: 2000000 }), // streamed answer can be long
      json('events'),
      json('content_json'),
      json('usage'),
      { name: 'cost', type: 'number' },
      text('error', { max: 2000000 }),
      { name: 'cancel_requested', type: 'bool' },
      text('started_at'),
      text('finished_at'),
      created,
      updated,
    ],
  },
  {
    name: 'push_tokens',
    type: 'base',
    listRule: OWNER,
    viewRule: OWNER,
    createRule: OWNER,
    updateRule: OWNER,
    deleteRule: OWNER,
    fields: [
      text('user_id'),
      text('token'),
      { name: 'platform', type: 'select', maxSelect: 1, values: ['web', 'ios', 'android'] },
      created,
      updated,
    ],
  },
  {
    // Per-device presence: which chat (if any) a client is *actively viewing*
    // right now. The worker reads this before sending a run-complete push and
    // SKIPS the push when the user is currently watching that chat live (so we
    // don't notify someone for an answer appearing on their screen). One row per
    // (user_id, client_id); `chat_id` is '' when the client is on a different
    // screen / backgrounded. Freshness comes from the auto `updated` timestamp,
    // which the client heartbeats — a stale row (app closed) counts as "away".
    name: 'chat_presence',
    type: 'base',
    listRule: OWNER,
    viewRule: OWNER,
    createRule: OWNER,
    updateRule: OWNER,
    deleteRule: OWNER,
    fields: [
      text('user_id'),
      text('client_id'),
      text('chat_id'),
      { name: 'platform', type: 'select', maxSelect: 1, values: ['web', 'ios', 'android'] },
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_chat_presence_user_chat ON chat_presence (user_id, chat_id)',
      'CREATE UNIQUE INDEX idx_chat_presence_client ON chat_presence (user_id, client_id)',
    ],
  },
  {
    // Durable monthly usage ledger for invoicing: one immutable row per
    // (user_id, period='YYYY-MM') accumulating spend + run count. Written by the
    // worker via the ADMIN client, so writes are admin-only (createRule etc. =
    // null) to keep billing tamper-proof; users can READ their own rows for an
    // invoices/usage history view (viewRule/listRule = owner).
    name: 'usage_periods',
    type: 'base',
    listRule: OWNER,
    viewRule: OWNER,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text('user_id'),
      text('period'), // 'YYYY-MM' (UTC)
      text('period_start'), // 'YYYY-MM-01' (UTC)
      { name: 'amount', type: 'number' }, // total USD billed this period
      { name: 'requests', type: 'number' }, // run count this period
      created,
      updated,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_usage_periods_user_period ON usage_periods (user_id, period)',
    ],
  },
  {
    // Case-scoped rich-text documents for the Editor tool (Phase 2.5). Unlike
    // `tableReview`/`intakeSessions`/`documents` — which predate this script
    // and live on the PB with rules this script doesn't manage or know for
    // certain — this is a brand-new collection, so its rules are set here.
    // NOTE: gated owner-only (creator only), not shared with case
    // collaborators. This mirrors this script's own convention for
    // case-adjacent collections it fully owns (agent_runs, push_tokens,
    // chat_presence all use OWNER-only rules despite being tied to a shared
    // case) — `caseId` is plain text here (not a relation), so a
    // collaborator-aware rule (`caseId.collaborators ?= @request.auth.id`)
    // isn't expressible without turning it into a relation field. If a later
    // phase wants editor docs visible to case collaborators, that's the
    // change to make (relation field + updated rule), not a workaround here.
    name: 'editor_docs',
    type: 'base',
    // Unified-docs (2026-07-17): READ opened beyond the owner so case
    // collaborators can open shared docs — but scoped to actual case members
    // via the @collection.cases join (any-signed-in-user was a cross-case
    // leak). Writes are owner/admin only; approver and view members edit
    // nothing, and collaborator edits flow through the collab server's admin
    // client regardless.
    listRule: CASE_MEMBER,
    viewRule: CASE_MEMBER,
    createRule: caseWrite({ own: 'userId' }),
    updateRule: caseWrite({ immutable: ['caseId', 'userId'] }),
    deleteRule: caseWrite(),
    forceRules: true,
    fields: [
      text('caseId'),
      text('userId'),
      text('title'),
      { name: 'content', type: 'json', maxSize: 2_000_000 }, // tiptap JSON document
      text('snippet'), // derived plain-text preview (~160 chars) for the list view
      // Unified-docs linkage (2026-07-17 spec): the vault `documents` record
      // this editable doc is the canonical working version of ('' = a doc
      // created directly in the editor, no source file).
      text('fileId'),
      // Yjs CRDT state (base64-encoded update) — source of truth once the
      // collab server has touched the doc; `content` stays the derived tiptap
      // JSON for search/export/AI. Written by the Hocuspocus server.
      text('ydoc', { max: 10_000_000 }),
      // Live-presence summary `[{id,name,color}]` refreshed by the collab
      // server so Files rows can show "N in this doc" via plain PB queries.
      { name: 'activeUsers', type: 'json', maxSize: 100_000 },
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_editor_docs_case ON editor_docs (caseId)',
      'CREATE INDEX idx_editor_docs_user ON editor_docs (userId)',
      'CREATE INDEX idx_editor_docs_file ON editor_docs (fileId)',
    ],
  },
  {
    // EXISTS in every real deployment (the vault collection, created by the
    // app long ago) — like intakeSessions below, this entry only ADDS the
    // unified-docs field. `docKind`: '' /absent = historical upload,
    // 'uploaded' = upload with a linked editable doc, 'editable' = created
    // as an editable doc (no source file).
    name: 'documents',
    type: 'base',
    fields: [
      text('docKind'),
    ],
  },
  {
    // Cached extracted text for a vault document — one row per document.
    //
    // Without this, readDocumentText re-downloads and re-parses the file on EVERY
    // read, and re-runs Claude vision OCR on every scanned PDF. An 80-document case
    // therefore cost 80 downloads and up to 80 OCR calls per message, which is what
    // made a case-wide corpus unusable. Extraction now happens once.
    //
    // Deliberately a SEPARATE collection rather than a field on `documents`:
    // PocketBase returns all fields by default, so an 80-doc vault listing would
    // otherwise drag megabytes of text with it on every page load.
    //
    // `status` distinguishes "extracted, genuinely empty" from "could not extract"
    // so the agent never reports an unreadable document as a blank one.
    name: 'document_text',
    type: 'base',
    listRule: CASE_MEMBER,
    viewRule: CASE_MEMBER,
    createRule: caseWrite(),
    updateRule: caseWrite({ immutable: ['caseId'] }),
    deleteRule: caseWrite(),
    forceRules: true,
    fields: [
      text('docId'),
      text('caseId'),
      // Bounded well above MAX_EXTRACT_CHARS so a long document is never truncated
      // by the storage layer rather than by an explicit, reported cap.
      { name: 'text', type: 'text', maxSize: 5_000_000 },
      // How the text was obtained: a real text layer, or vision transcription.
      { name: 'method', type: 'select', maxSelect: 1, values: ['text', 'ocr'] },
      { name: 'status', type: 'select', maxSelect: 1, values: ['ok', 'empty', 'failed'] },
      { name: 'chars', type: 'number' },
      // Why extraction failed, surfaced to the agent so it can tell the user.
      text('note'),
      created,
      updated,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_document_text_doc ON document_text (docId)',
    ],
  },
  {
    // Cached CourtListener opinion text. Opinions are immutable public record, so a
    // hit is always safe — and the account's free tier allows only 125 requests/DAY
    // across every user and instance, so re-fetching something we already have is
    // quota a real question can't use. The in-process cache alone loses everything
    // on each Cloud Run scale event; this survives restarts and is shared.
    //
    // Not case-scoped and not user data: it holds nothing but public court opinions.
    // Every rule is admin-only because the only reader/writer is the worker's admin
    // client (see tools/opinion-cache.ts) — no end user touches it directly.
    name: 'courtlistener_opinions',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    forceRules: true,
    fields: [
      { name: 'opinionId', type: 'number' },
      // Bounded above OPINION_TEXT_MAX so storage never truncates ahead of the
      // explicit, reported cap in courtlistener-tools.ts.
      { name: 'text', type: 'text', maxSize: 1_000_000 },
      { name: 'chars', type: 'number' },
      created,
      updated,
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_cl_opinions_id ON courtlistener_opinions (opinionId)',
    ],
  },
  {
    // Point-in-time snapshots of an editable doc (unified-docs spec §1):
    // written on export, on explicit "Save version", and (Phase 3) at most
    // daily by the collab server. Case members can browse history (a
    // creator-only list rule hid every collaborator's — and the auto —
    // snapshots from everyone else); creates must be by the author AND on a
    // case they belong to.
    name: 'doc_versions',
    type: 'base',
    listRule: CASE_MEMBER,
    viewRule: CASE_MEMBER,
    createRule: caseWrite({ own: 'createdBy' }),
    updateRule: null, // snapshots are immutable by design
    deleteRule: caseWrite(),
    forceRules: true,
    fields: [
      text('docId'),
      text('caseId'),
      { name: 'content', type: 'json', maxSize: 2_000_000 },
      text('label'),
      text('createdBy'),
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_doc_versions_doc ON doc_versions (docId)',
    ],
  },
  {
    // Threaded comments anchored to text ranges in an editable doc
    // (unified-docs spec §3). `anchor` is a serialized Yjs relative position
    // (survives concurrent edits); `parentId` threads replies; `resolvedAt`
    // set = resolved. Reads and creates are scoped to members of the
    // comment's case; edits/deletes stay author-only.
    name: 'doc_comments',
    type: 'base',
    listRule: CASE_MEMBER,
    viewRule: CASE_MEMBER,
    createRule: caseWrite({ own: 'authorId' }),
    updateRule: caseWrite({ own: 'authorId', immutable: ['caseId', 'docId', 'authorId'] }),
    deleteRule: caseWrite({ own: 'authorId' }),
    forceRules: true,
    fields: [
      text('docId'),
      text('caseId'),
      text('authorId'),
      text('authorName'), // denormalized (authorId is plain text, no expand)
      text('body', { max: 20_000 }),
      { name: 'anchor', type: 'json', maxSize: 20_000 },
      text('parentId'),
      { name: 'resolvedAt', type: 'date' },
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_doc_comments_doc ON doc_comments (docId)',
    ],
  },
  {
    // Minimal in-app notification inbox (first consumer: doc comment
    // @mentions). Owner-read, owner update (mark read). Creates carry the
    // case they originate from, and both the sender AND the recipient must
    // be members of that case — an unrestricted create rule let any user
    // inject arbitrary (e.g. phishing-link) notifications into any inbox.
    name: 'notifications',
    type: 'base',
    listRule: `${AUTHED} && user_id = @request.auth.id`,
    viewRule: `${AUTHED} && user_id = @request.auth.id`,
    // The sender must be an owner/admin of the originating case, AND the
    // recipient must be a member of that same case — otherwise any user could
    // inject arbitrary (e.g. phishing-link) notifications into any inbox.
    createRule:
      `${AUTHED} && ` +
      `${caseScopeFor('@request.auth.id', { adminOnly: true, alias: 'actor' })} && ` +
      `${caseScopeFor('user_id', { alias: 'recipient' })}`,
    // Recipients may only mark their own notification read/acknowledged; every
    // field carrying the payload is frozen so the body can't be rewritten
    // after delivery.
    updateRule:
      `${AUTHED} && user_id = @request.auth.id && ` +
      ['user_id', 'type', 'title', 'body', 'link', 'caseId', 'mandatory', 'dedupeKey']
        .map((field) => `@request.body.${field}:changed = false`)
        .join(' && '),
    deleteRule: `${AUTHED} && user_id = @request.auth.id`,
    forceRules: true,
    fields: [
      text('user_id'),
      text('caseId'),
      text('type'),
      text('title'),
      text('body', { max: 2000 }),
      text('link'),
      { name: 'readAt', type: 'date' },
      // Referenced by the rules above, so they must exist before the rules are
      // applied — on a blank PB the create branch would otherwise be rejected.
      { name: 'mandatory', type: 'bool' },
      { name: 'acknowledgedAt', type: 'date' },
      text('dedupeKey'),
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_notifications_user ON notifications (user_id)',
    ],
  },
  {
    // EXISTS in every real deployment (created by the app long ago) — this
    // entry only ADDS the `documents` field used by the background intake
    // worker (uploaded PDFs/DOCX/TXT ride on the session record so the worker
    // can download them). The create-if-missing branch would produce an
    // incomplete collection on a blank PB; that's fine for local throwaways.
    name: 'intakeSessions',
    type: 'base',
    fields: [
      { name: 'documents', type: 'file', maxSelect: 20, maxSize: 52428800 },
    ],
  },
  {
    // Actionable artifacts derived from an intake summary (intake citations +
    // artifacts spec, 2026-07-17): deadlines, next-step tasks, follow-ups, and
    // parties become individual check-off-able records. All operations are
    // scoped to members of the item's case so collaborators can tick items
    // off — but strangers can't read or tamper with another case's
    // deadlines (the worker writes via the admin client, unaffected).
    name: 'intake_items',
    type: 'base',
    listRule: CASE_MEMBER,
    viewRule: CASE_MEMBER,
    createRule: caseWrite({ own: 'userId' }),
    updateRule: caseWrite({ immutable: ['caseId', 'userId', 'sessionId'] }),
    deleteRule: caseWrite(),
    forceRules: true,
    fields: [
      text('sessionId'),
      text('caseId'),
      text('userId'),
      { name: 'type', type: 'select', maxSelect: 1, values: ['deadline', 'task', 'follow_up', 'party'] },
      text('title'),
      text('detail', { max: 4000 }),
      { name: 'status', type: 'select', maxSelect: 1, values: ['open', 'done'] },
      text('dueDate'),
      { name: 'citation', type: 'json', maxSize: 20_000 },
      { name: 'order', type: 'number' },
      created,
      updated,
    ],
    indexes: [
      'CREATE INDEX idx_intake_items_session ON intake_items (sessionId)',
      'CREATE INDEX idx_intake_items_case ON intake_items (caseId)',
    ],
  },
];

async function main() {
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  console.log(`Authenticated as superuser @ ${PB_URL}`);

  for (const def of collections) {
    try {
      const existing = await pb.collections.getOne(def.name);
      const haveNames = new Set((existing.fields || []).map((f) => f.name));
      const missing = def.fields.filter((f) => !haveNames.has(f.name));
      // Select fields whose def gained values (e.g. agent_runs.kind growing
      // new job kinds) get their value lists merged — values are only ever
      // ADDED, never removed, so existing rows stay valid.
      let selectGrew = false;
      const mergedFields = (existing.fields || []).map((f) => {
        const defField = def.fields.find((d) => d.name === f.name);
        if (!defField || f.type !== 'select' || !Array.isArray(defField.values)) return f;
        const have = new Set(f.values || []);
        const add = defField.values.filter((v) => !have.has(v));
        if (!add.length) return f;
        selectGrew = true;
        return { ...f, values: [...(f.values || []), ...add] };
      });
      const patch = {};
      if (missing.length || selectGrew) patch.fields = [...mergedFields, ...missing];
      // `forceRules: true` defs also sync their API rules on update (default
      // behavior remains fields-only so this script never clobbers rules it
      // doesn't own on pre-existing collections).
      if (def.forceRules) {
        for (const rule of ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']) {
          if (def[rule] !== undefined && existing[rule] !== def[rule]) patch[rule] = def[rule];
        }
      }
      if (Object.keys(patch).length) {
        await pb.collections.update(existing.id, patch);
        const what = [
          ...(missing.length ? [`fields ${missing.map((f) => f.name).join(', ')}`] : []),
          ...(Object.keys(patch).filter((k) => k !== 'fields').length ? ['rules'] : []),
        ].join(' + ');
        console.log(`✓ ${def.name}: updated ${what}`);
      } else {
        console.log(`• ${def.name}: up to date`);
      }
    } catch {
      const { forceRules: _forceRules, ...createDef } = def;
      await pb.collections.create(createDef);
      console.log(`✓ ${def.name}: created`);
    }
  }
  await setupGlobalPricing();
  await setupUsersLimits();
  await setupChatPrefs();
  await setupGlobalLimits();

  console.log('Done.');
}

/**
 * Add the per-user spending-limit fields to the existing `users` auth collection.
 * Non-destructive: adds only the fields that are missing, so existing rows keep
 * working (the limits helpers treat absent fields as "new period / use default").
 *   usage_period       number  current-month spend in USD (distinct from lifetime `usage`)
 *   usage_period_start text    ISO YYYY-MM-01 marking the current period
 *   monthly_cap        number  per-user cap override; empty → use global default
 *   unlimited          bool    admin escape hatch — no cap when true
 */
async function setupUsersLimits() {
  let coll;
  try {
    coll = await pb.collections.getOne('users');
  } catch {
    console.log('• users: collection not found — skipping limit fields (unexpected)');
    return;
  }

  const want = [
    { name: 'usage_period', type: 'number' },
    text('usage_period_start'),
    { name: 'monthly_cap', type: 'number' },
    { name: 'unlimited', type: 'bool' },
  ];
  const haveNames = new Set((coll.fields || []).map((f) => f.name));
  const missing = want.filter((f) => !haveNames.has(f.name));
  if (missing.length) {
    await pb.collections.update(coll.id, { fields: [...coll.fields, ...missing] });
    console.log(`✓ users: added fields ${missing.map((f) => f.name).join(', ')}`);
  } else {
    console.log('• users: limit fields up to date');
  }
}

/**
 * Add the per-chat "Case search" field to the `chats` collection.
 * Every chat is isolated: a new chat always starts with case search OFF, and
 * toggling in one chat never affects another. Stored on the chat record (not
 * localStorage) so the web app and the mobile app share one source of truth.
 *   case_search_enabled  bool  user turned ON the "Case search" toggle for this
 *                              chat — the worker keeps the case-law search tools
 *                              wired up for the chat's runs
 */
async function setupChatPrefs() {
  let coll;
  try {
    coll = await pb.collections.getOne('chats');
  } catch {
    console.log('• chats: collection not found — skipping case search field (unexpected)');
    return;
  }

  const want = [{ name: 'case_search_enabled', type: 'bool' }];
  const haveNames = new Set((coll.fields || []).map((f) => f.name));
  const missing = want.filter((f) => !haveNames.has(f.name));
  if (missing.length) {
    await pb.collections.update(coll.id, { fields: [...coll.fields, ...missing] });
    console.log(`✓ chats: added fields ${missing.map((f) => f.name).join(', ')}`);
  } else {
    console.log('• chats: case search field up to date');
  }
}

/**
 * Seed the editable default limits into the `global` collection (record id
 * `limits`, json field `data`). Mirrors setupGlobalPricing — the `data` field is
 * added by that step if absent. Only creates the record if missing, unless
 * PB_RESEED_LIMITS=1.
 */
async function setupGlobalLimits() {
  let coll;
  try {
    coll = await pb.collections.getOne('global');
  } catch {
    console.log('• global: collection not found — skipping limits seed (create it first)');
    return;
  }

  const haveNames = new Set((coll.fields || []).map((f) => f.name));
  if (!haveNames.has('data')) {
    await pb.collections.update(coll.id, { fields: [...coll.fields, json('data')] });
    console.log('✓ global: added field data');
  }

  const reseed = process.env.PB_RESEED_LIMITS === '1';
  try {
    const existing = await pb.collection('global').getOne(LIMITS_GLOBAL_ID);
    if (reseed) {
      await pb.collection('global').update(existing.id, { data: DEFAULT_LIMITS });
      console.log('✓ global/limits: reseeded with worker DEFAULT_LIMITS');
    } else {
      console.log('• global/limits: exists (set PB_RESEED_LIMITS=1 to overwrite)');
    }
  } catch {
    await pb.collection('global').create({ id: LIMITS_GLOBAL_ID, data: DEFAULT_LIMITS });
    console.log('✓ global/limits: created with default limits');
  }
}

/**
 * Ensure the existing `global` collection can hold pricing overrides and seed
 * the default table. Non-destructive: adds the `data` field only if missing and
 * creates the `pricing` record only if absent (unless PB_RESEED_PRICING=1).
 */
async function setupGlobalPricing() {
  let coll;
  try {
    coll = await pb.collections.getOne('global');
  } catch {
    console.log('• global: collection not found — skipping pricing seed (create it first)');
    return;
  }

  const haveNames = new Set((coll.fields || []).map((f) => f.name));
  if (!haveNames.has('data')) {
    await pb.collections.update(coll.id, { fields: [...coll.fields, json('data')] });
    console.log('✓ global: added field data');
  }

  const reseed = process.env.PB_RESEED_PRICING === '1';
  try {
    const existing = await pb.collection('global').getOne(PRICING_GLOBAL_ID);
    if (reseed) {
      await pb.collection('global').update(existing.id, { data: DEFAULT_PRICING });
      console.log('✓ global/pricing: reseeded with worker DEFAULT_PRICING');
    } else {
      console.log('• global/pricing: exists (set PB_RESEED_PRICING=1 to overwrite)');
    }
  } catch {
    await pb.collection('global').create({ id: PRICING_GLOBAL_ID, data: DEFAULT_PRICING });
    console.log('✓ global/pricing: created with default table');
  }
}

if (IS_MAIN) {
  main().catch((err) => {
    console.error('Setup failed:', err?.response?.data ?? err?.message ?? err);
    process.exit(1);
  });
}
