/**
 * v3 PocketBase schema additions (idempotent, non-destructive):
 *
 *   agent_runs.routing        json    — the router's decision (mode/intent/model/effort/label)
 *   chats.assistant_mode      select  — quick | standard | deep (per-chat default; the
 *                                        app/mobile PATCH it; per-message _mode overrides)
 *   agent_sessions            base    — one row per chat: latest SDK session id + watermark
 *   agent_session_entries     base    — append-only transcript batches for that session
 *
 * The two session collections are superuser-only (no API rules): the worker
 * reads/writes them with its admin client; clients never see transcripts.
 *
 *   PB_URL=https://staging.us.councilgpt.com PB_ADMIN_EMAIL=... PB_ADMIN_PASSWORD=... \
 *     node scripts/setup-v3.mjs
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
const number = (name) => ({ name, type: 'number' });
const created = { name: 'created', type: 'autodate', onCreate: true, onUpdate: false };
const updated = { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true };

async function addFields(collectionName, fields) {
  const col = await pb.collections.getOne(collectionName);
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
    if (Object.keys(patch).length) {
      await pb.collections.update(existing.id, patch);
      console.log(`~ ${def.name}: updated (${missing.map((f) => f.name).join(', ') || 'indexes'})`);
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

  await addFields('agent_runs', [json('routing')]);
  await addFields('chats', [
    { name: 'assistant_mode', type: 'select', maxSelect: 1, values: ['quick', 'standard', 'deep'] },
  ]);

  await ensureCollection({
    name: 'agent_sessions',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text('chat_id'),
      text('session_id'),
      text('model'),
      text('effort'),
      number('message_count'),
      number('entries_bytes'),
      created,
      updated,
    ],
    indexes: ['CREATE INDEX idx_agent_sessions_chat ON agent_sessions (chat_id)'],
  });

  await ensureCollection({
    name: 'agent_session_entries',
    type: 'base',
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [text('session_id'), text('subpath'), number('seq'), json('entries', 20_000_000), created],
    indexes: ['CREATE INDEX idx_agent_session_entries_session ON agent_session_entries (session_id, subpath, seq)'],
  });

  console.log('v3 schema ready.');
}

main().catch((err) => {
  console.error(err?.response ?? err);
  process.exit(1);
});
