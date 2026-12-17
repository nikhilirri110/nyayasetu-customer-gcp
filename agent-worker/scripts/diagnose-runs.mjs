/**
 * Diagnose recent agent runs to confirm the three reported problems:
 *   1. direct file attachments (dropped content)
 *   2. slow responses
 *   3. interruptions / restarts while waiting
 *
 * Read-only. Authenticates as a PocketBase superuser and prints an anonymized
 * report — no message text, no file bytes, no tokens are printed.
 *
 * Usage (from agent-worker/):
 *   PB_ADMIN_EMAIL=you@x.com PB_ADMIN_PASSWORD=*** node scripts/diagnose-runs.mjs [hours]
 *   (PB_URL defaults to POCKETBASE_URL / NEXT_PUBLIC_POCKETBASE_URL; hours defaults to 24)
 */
import PocketBase from 'pocketbase';

const PB_URL =
  process.env.PB_URL || process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD;
const HOURS = Number(process.argv[2] || 24);

if (!EMAIL || !PASSWORD) {
  console.error('Set PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD (PocketBase superuser).');
  process.exit(1);
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const secs = (a, b) => (a && b ? (new Date(b) - new Date(a)) / 1000 : null);
const num = (n) => (n == null ? '—' : Math.round(n * 10) / 10);

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

async function main() {
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  const sinceIso = new Date(Date.now() - HOURS * 3600 * 1000).toISOString();
  console.log(`\n=== LISA run diagnostics @ ${PB_URL} — last ${HOURS}h (since ${sinceIso}) ===\n`);

  const runs = await pb.collection('agent_runs').getFullList({ filter: `created >= "${sinceIso}"`, sort: 'created' });
  console.log(`Total runs: ${runs.length}`);
  if (!runs.length) return;

  // ---- status + timing ----
  const byStatus = {};
  const durations = [];
  const queueWaits = [];
  let slow120 = 0;
  let slow300 = 0;
  const deadlineErrors = [];
  for (const r of runs) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    const d = secs(r.started_at, r.finished_at);
    if (d != null) {
      durations.push(d);
      if (d > 120) slow120++;
      if (d > 300) slow300++;
    }
    const q = secs(r.created, r.started_at);
    if (q != null) queueWaits.push(q);
    if (r.status === 'failed' && r.error) deadlineErrors.push(String(r.error).slice(0, 120));
  }
  console.log('Status:', JSON.stringify(byStatus));
  console.log(
    `Duration s  (started→finished): p50=${num(pct(durations, 50))} p95=${num(pct(durations, 95))} max=${num(
      Math.max(0, ...durations),
    )}  | >120s: ${slow120}  >300s: ${slow300}`,
  );
  console.log(`Queue wait s (created→started): p50=${num(pct(queueWaits, 50))} p95=${num(pct(queueWaits, 95))}`);

  // ---- models ----
  const byModel = {};
  for (const r of runs) byModel[r.model || '(none)'] = (byModel[r.model || '(none)'] || 0) + 1;
  console.log('Models:', JSON.stringify(byModel));

  // ---- attachments (complaint 1) ----
  let directAttach = 0;
  let vaultAttach = 0;
  let directAttachBadAnswer = 0;
  let biggestInputKB = 0;
  for (const r of runs) {
    const im = r.input_message || {};
    const parts = Array.isArray(im.parts) ? im.parts : [];
    const hasFile = parts.some((p) => p && (p.type === 'file' || p.type === 'image'));
    if (hasFile) directAttach++;
    if (Array.isArray(im._attachedDocs) && im._attachedDocs.length) vaultAttach++;
    const kb = Math.round(JSON.stringify(im).length / 1024);
    if (kb > biggestInputKB) biggestInputKB = kb;
    // crude "bad answer" proxy: had a direct file but the agent never used a file tool
    if (hasFile) {
      const evs = Array.isArray(r.events) ? r.events : [];
      const usedFileTool = evs.some((e) => /fetch_file_content|search_case_files|list_vault/.test(JSON.stringify(e?.name || e?.tool || '')));
      if (!usedFileTool) directAttachBadAnswer++;
    }
  }
  console.log(
    `\n[1] Attachments — direct file/image parts: ${directAttach} run(s) | vault refs: ${vaultAttach} | ` +
      `direct-attach runs where agent used NO file tool: ${directAttachBadAnswer} | biggest input_message: ${biggestInputKB}KB`,
  );

  // ---- tool / subagent usage (complaint 2) ----
  let withTools = 0;
  let withSubagents = 0;
  let withOcrCandidates = 0;
  for (const r of runs) {
    const evs = Array.isArray(r.events) ? r.events : [];
    const blob = JSON.stringify(evs);
    if (evs.some((e) => e?.kind === 'tool_start')) withTools++;
    if (/Task|agent|researcher/i.test(blob)) withSubagents++;
    if (/fetch_file_content/.test(blob)) withOcrCandidates++;
  }
  console.log(
    `[2] Latency — runs using tools: ${withTools} | runs delegating to subagents: ${withSubagents} | ` +
      `runs reading vault files: ${withOcrCandidates}`,
  );

  // ---- interruptions / restarts (complaint 3) ----
  const cancelled = byStatus.cancelled || 0;
  const cancelReq = runs.filter((r) => r.cancel_requested).length;
  const byChat = {};
  for (const r of runs) (byChat[r.chat_id] ||= []).push(r);
  let rapidPairs = 0;
  for (const list of Object.values(byChat)) {
    list.sort((a, b) => new Date(a.created) - new Date(b.created));
    for (let i = 1; i < list.length; i++) {
      if (secs(list[i - 1].created, list[i].created) < 20) rapidPairs++;
    }
  }
  // auto-retry / plan restarts look like a follow-up user message of exactly these texts
  let continueRetries = 0;
  try {
    const msgs = await pb
      .collection('chat_messages')
      .getFullList({ filter: `created >= "${sinceIso}" && role = "user"`, sort: 'created', fields: 'content' });
    continueRetries = msgs.filter(
      (m) => m.content === 'continue' || m.content === 'Approved — proceed with the plan.',
    ).length;
  } catch (e) {
    continueRetries = -1;
  }
  console.log(
    `[3] Interruptions — cancelled: ${cancelled} | cancel_requested: ${cancelReq} | ` +
      `runs <20s apart in same chat (re-runs/auto-continue): ${rapidPairs} | ` +
      `'continue'/'Approved' auto-retry messages: ${continueRetries}`,
  );
  if (deadlineErrors.length) {
    console.log(`\nFailed-run errors (first 5):`);
    for (const e of deadlineErrors.slice(0, 5)) console.log('  -', e);
  }
  console.log('\n=== done ===\n');
}

main().catch((e) => {
  console.error('Diagnostic failed:', e?.message || e);
  process.exit(1);
});
