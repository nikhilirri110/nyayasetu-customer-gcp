/**
 * v3 end-to-end check against a running worker (local or deployed):
 * routing (mode × intent), conversation continuity (session resume + prompt
 * cache), and — with a case — document production through the docx skill.
 *
 *   PB_ADMIN_EMAIL=... PB_ADMIN_PASSWORD=... POCKETBASE_URL=https://staging.us.councilgpt.com \
 *   USER_ID=<pb user id> CASE_ID=<case id> WORKER_URL=http://localhost:8090 \
 *   MODE=standard node scripts/e2e-v3.mjs "first message" "second message" ...
 *
 * Each argument is one turn in the SAME chat. The user message is persisted to
 * chat_messages first (as the app does), then a run is created and POSTed to
 * the worker, then the run is polled to completion. Prints the routing label,
 * whether the turn resumed the stored session, token/cache usage, cost, the
 * tool trail, and the answer.
 */
import PocketBase from 'pocketbase';

const PB_URL = process.env.POCKETBASE_URL || process.env.PB_URL || 'https://staging.us.councilgpt.com';
const WORKER_URL = process.env.WORKER_URL || 'http://localhost:8090';
const ADMIN_EMAIL = process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD;
const USER_ID = process.env.USER_ID;
const CASE_ID = process.env.CASE_ID || undefined;
const MODE = process.env.MODE || 'standard';
let CHAT_ID = process.env.CHAT_ID || '';
const turns = process.argv.slice(2);

if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !USER_ID || !turns.length) {
  console.error('Need PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD, USER_ID and at least one message argument.');
  process.exit(1);
}

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runTurn(text, i) {
  console.log(`\n━━━ turn ${i + 1}: ${JSON.stringify(text)} (mode=${MODE}, chat=${CHAT_ID})`);
  await pb.collection('chat_messages').create({ chat_id: CHAT_ID, role: 'user', content: text, content_json: { parts: [{ type: 'text', text }] } });
  const run = await pb.collection('agent_runs').create({
    chat_id: CHAT_ID,
    user_id: USER_ID,
    ...(CASE_ID ? { case_id: CASE_ID } : {}),
    status: 'queued',
    input_message: { role: 'user', content: text, _mode: MODE },
    auth_token: pb.authStore.token,
    model: 'claude-sonnet-5',
  });
  const t0 = Date.now();
  const res = await fetch(`${WORKER_URL}/tasks/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runId: run.id, authToken: pb.authStore.token }),
  });
  console.log(`worker responded ${res.status} after ${((Date.now() - t0) / 1000).toFixed(1)}s: ${await res.text()}`);
  let r;
  for (let n = 0; n < 900; n++) {
    r = await pb.collection('agent_runs').getOne(run.id);
    if (['completed', 'failed', 'cancelled'].includes(r.status)) break;
    await sleep(2000);
  }
  const events = Array.isArray(r.events) ? r.events : [];
  const tools = events.filter((e) => e.kind === 'tool_start').map((e) => e.name);
  const u = r.usage || {};
  console.log(`status=${r.status} model=${r.model} routing=${r.routing?.label} [${r.routing?.intent}/${r.routing?.mode}] ${r.routing?.reason ?? ''}`);
  console.log(
    `usage: in=${u.input_tokens ?? 0} out=${u.output_tokens ?? 0} cacheRead=${u.cache_read_input_tokens ?? 0} cacheWrite=${u.cache_creation_input_tokens ?? 0} ctx=${u.context_tokens ?? '?'} cost=$${Number(r.cost ?? 0).toFixed(4)}`,
  );
  console.log(`tools (${tools.length}): ${tools.join(' → ') || '—'}`);
  if (r.error) console.log(`error: ${r.error}`);
  const answer = r.content_json?.parts?.find((p) => p.type === 'text')?.text ?? r.partial_text ?? '';
  console.log(`answer (${answer.length} chars):\n${answer.slice(0, 1500)}${answer.length > 1500 ? '\n…' : ''}`);
  const sess = await pb.collection('agent_sessions').getList(1, 1, { filter: `chat_id = "${CHAT_ID}"` });
  const s = sess.items[0];
  if (s) {
    const entries = await pb.collection('agent_session_entries').getList(1, 1, { filter: `session_id = "${s.session_id}"` });
    console.log(`session: ${s.session_id} model=${s.model} watermark=${s.message_count} bytes=${s.entries_bytes} batches=${entries.totalItems}`);
  } else {
    console.log('session: none stored');
  }
  return r;
}

async function main() {
  await pb.collection('_superusers').authWithPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
  console.log(`superuser on ${PB_URL}; worker ${WORKER_URL}; user ${USER_ID}; case ${CASE_ID ?? '(none)'}`);
  if (!CHAT_ID) {
    // chat_messages.chat_id is a relation, so the chat must exist (as the app's
    // /api/assistant/create would make it). Superuser bypasses the create rule.
    const chat = await pb.collection('chats').create({
      userId: USER_ID,
      ...(CASE_ID ? { caseId: CASE_ID } : {}),
      assistant_mode: MODE,
      metadata: { title: `v3 e2e ${new Date().toISOString()}` },
    });
    CHAT_ID = chat.id;
    console.log(`created chat ${CHAT_ID}`);
  }
  for (let i = 0; i < turns.length; i++) await runTurn(turns[i], i);
}

main().catch((err) => {
  console.error(err?.response ?? err);
  process.exit(1);
});
