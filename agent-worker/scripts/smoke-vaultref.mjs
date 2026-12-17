/**
 * E2E for VAULT-PICK attachments: input_message._attachedDocs = [{name,id}] with a
 * case selected and NO inline parts. Validates prepareAttachments' vault-fetch →
 * native document/image block path (the agent should read the file natively, not
 * have to call fetch_file_content).
 *
 * Usage: CASE_ID=xxx FILE="Complaint.pdf" PROMPT="..." bun run scripts/smoke-vaultref.mjs
 */
import PocketBase from 'pocketbase';

const PB_URL = process.env.POCKETBASE_URL || 'https://staging.us.councilgpt.com';
const WORKER_URL = process.env.WORKER_URL || 'http://localhost:8080';
const CASE_ID = process.env.CASE_ID;
const FILE = process.env.FILE;
const PROMPT = process.env.PROMPT || 'Summarize the attached document.';

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);
const auth = await pb.collection('_superusers').authWithPassword(process.env.PB_ADMIN_EMAIL, process.env.PB_ADMIN_PASSWORD);

const docs = await pb.collection('documents').getFullList({ filter: `caseId = "${CASE_ID}" && name = "${FILE}"`, fields: 'id,name' });
if (!docs.length) { console.error(`No file ${FILE} in ${CASE_ID}`); process.exit(1); }
const d = docs[0];
console.log(`Vault-ref attaching ${d.name} (id ${d.id}) via _attachedDocs, case ${CASE_ID}`);

const run = await pb.collection('agent_runs').create({
  chat_id: 'smoke-vref-' + Date.now(),
  user_id: auth.record.id,
  case_id: CASE_ID,
  status: 'queued',
  input_message: { role: 'user', content: PROMPT, _attachedDocs: [{ name: d.name, id: d.id }] },
  auth_token: pb.authStore.token,
  model: process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-4-6',
});
console.log(`Created run ${run.id}; POSTing worker ...`);
await fetch(`${WORKER_URL}/tasks/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId: run.id }) })
  .then((r) => console.log(`worker responded ${r.status}`));

const terminal = ['completed', 'failed', 'cancelled'];
let last = '';
for (let i = 0; i < 120; i++) {
  const r = await pb.collection('agent_runs').getOne(run.id);
  const text = r.content_json?.parts?.map((p) => p.text).join('\n') || r.partial_text || '';
  if (text && text !== last) { console.log(`\n[${r.status}]\n${text}`); last = text; }
  if (terminal.includes(r.status)) { console.log(`\n--- ${r.status} ---`); if (r.error) console.log('error:', r.error); process.exit(0); }
  await new Promise((res) => setTimeout(res, 1500));
}
console.log('timed out');
