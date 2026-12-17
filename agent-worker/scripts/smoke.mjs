/**
 * End-to-end smoke test for the worker alone (no Next.js app needed).
 * Authenticates a real user, creates an agent_runs record, POSTs the local
 * worker, and polls until the run reaches a terminal status — printing the
 * streamed output. Validates Vertex auth + the Agent SDK + tools + persistence.
 *
 * Run (worker must be running with ALLOW_UNAUTHENTICATED=1):
 *   PB_USER_EMAIL=you@x.com PB_USER_PASSWORD=*** \
 *   PROMPT="Draft a one-paragraph demand letter for an unpaid $5,000 invoice." \
 *   bun run scripts/smoke.mjs
 */
import PocketBase from 'pocketbase';

const PB_URL = process.env.PB_URL || process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';
const WORKER_URL = process.env.WORKER_URL || 'http://localhost:8080';
const EMAIL = process.env.PB_USER_EMAIL;
const PASSWORD = process.env.PB_USER_PASSWORD;
// Optional: run as a PocketBase superuser (bypasses collection rules) — handy
// for a worker-only smoke test without a normal user's password.
const ADMIN_EMAIL = process.env.PB_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PB_ADMIN_PASSWORD;
const PROMPT = process.env.PROMPT || 'In one sentence, what is a statute of limitations?';
const CASE_ID = process.env.CASE_ID || undefined;

if (!EMAIL && !ADMIN_EMAIL) {
  console.error('Set PB_USER_EMAIL+PB_USER_PASSWORD (app user) or PB_ADMIN_EMAIL+PB_ADMIN_PASSWORD (superuser).');
  process.exit(1);
}

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let userId;
  if (ADMIN_EMAIL) {
    const auth = await pb.collection('_superusers').authWithPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
    userId = auth.record.id;
    console.log(`Superuser ${ADMIN_EMAIL} (${userId})`);
  } else {
    const auth = await pb.collection('users').authWithPassword(EMAIL, PASSWORD);
    userId = auth.record.id;
    console.log(`User ${EMAIL} (${userId})`);
  }

  const run = await pb.collection('agent_runs').create({
    chat_id: 'smoke-' + Date.now(),
    user_id: userId,
    ...(CASE_ID ? { case_id: CASE_ID } : {}),
    status: 'queued',
    input_message: { role: 'user', content: PROMPT },
    auth_token: pb.authStore.token,
    model: process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-4-6',
  });
  console.log(`Created run ${run.id}; POSTing worker at ${WORKER_URL} ...`);

  const res = await fetch(`${WORKER_URL}/tasks/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runId: run.id, authToken: pb.authStore.token }),
  });
  console.log(`worker responded ${res.status}`);

  let last = '';
  const terminal = ['completed', 'failed', 'cancelled'];
  for (let i = 0; i < 120; i++) {
    const r = await pb.collection('agent_runs').getOne(run.id);
    const text = r.content_json?.parts?.map((p) => p.text).join('\n') || r.partial_text || '';
    if (text && text !== last) {
      process.stdout.write('\x1b[2J\x1b[H'); // clear
      console.log(`[${r.status}]\n\n${text}`);
      last = text;
    }
    if (terminal.includes(r.status)) {
      console.log(`\n--- ${r.status} ---`);
      if (r.error) console.log('error:', r.error);
      if (r.usage) console.log('usage:', JSON.stringify(r.usage));
      return;
    }
    await sleep(1500);
  }
  console.log('Timed out waiting for terminal status.');
}

main().catch((err) => {
  console.error('Smoke failed:', err?.response?.data ?? err?.message ?? err);
  process.exit(1);
});
