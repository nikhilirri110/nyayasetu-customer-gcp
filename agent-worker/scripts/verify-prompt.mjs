/**
 * Local quality check for the agent's system-prompt change (preset -> lean text).
 *
 * Runs the REAL runAgent() loop (same code path as production) but with a STUBBED
 * vault (no PocketBase, no prod writes) in a local temp workspace. Verifies the
 * leaner prompt still drives the build->run->fix loop and produces a valid .docx.
 *
 * Uses the ambient Claude Code subscription (LLM_PROVIDER=subscription) — no
 * metered API billing, same auth the app uses. Run:  bun run scripts/verify-prompt.mjs
 */
import { readdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Force a safe local workspace + subscription provider BEFORE config is imported.
process.env.WORKSPACE_ROOT = mkdtempSync(join(tmpdir(), 'lisa-verify-'));
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || 'subscription';
// .env points SKILLS_SRC_DIR at the container path (/app/skills); use the repo's
// local skills folder so the docx skill is actually available in this check.
process.env.SKILLS_SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills');

const { applyProviderEnv } = await import('../src/provider.js');
const { prepareWorkspace } = await import('../src/skills.js');
const { runAgent } = await import('../src/agent.js');

applyProviderEnv();

// Vault stub: save_to_vault reads the file from disk (proving it was built) BEFORE
// calling create(), so a fake create() that returns a doc id is enough.
const fakePb = {
  collection: () => ({
    create: async () => ({ id: 'verify-doc', file: 'verify.docx' }),
    getOne: async () => ({ name: 'stub', summary: '' }),
    getList: async () => ({ items: [] }),
  }),
};

const ws = await prepareWorkspace('verify-run');
let savedOk = false;
const toolCalls = [];

try {
  const result = await runAgent({
    prompt:
      'Draft a short demand letter for an unpaid $5,000 invoice (invoice #4471) from ' +
      'Acme Corp to John Doe, payment due 30 days ago. Two short paragraphs; firm but professional.',
    cwd: ws.cwd,
    model: process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-4-6',
    caseSelected: true,
    caseSummary: 'Collections matter — Acme Corp v. John Doe, unpaid invoice #4471 ($5,000).',
    toolsContext: { pb: fakePb, caseId: 'verify-case', userId: 'verify-user', token: 't', cwd: ws.cwd },
    onEvent: (e) => {
      if (e.kind === 'tool_start') {
        toolCalls.push(e.name);
        console.log(`  [tool] ${e.name}: ${JSON.stringify(e.input).slice(0, 100)}`);
      } else if (e.kind === 'tool_end') {
        if (e.output.includes('"status":"success"')) savedOk = true;
      }
    },
  });

  // Inspect the workspace for a real .docx before cleanup (PK = zip/docx magic).
  const docx = readdirSync(ws.cwd).filter((f) => f.toLowerCase().endsWith('.docx'));
  let validDocx = false;
  for (const f of docx) {
    const head = readFileSync(join(ws.cwd, f)).subarray(0, 2).toString('latin1');
    if (head === 'PK') validDocx = true;
  }

  console.log('\n================ VERIFY RESULT ================');
  console.log('tools used        :', [...new Set(toolCalls)].join(', ') || '(none)');
  console.log('docx files built  :', docx.join(', ') || '(none)');
  console.log('valid .docx (PK)  :', validDocx);
  console.log('save_to_vault ok  :', savedOk);
  console.log('final msg length  :', (result.finalText || '').length, 'chars');
  console.log('usage             :', JSON.stringify(result.usage));
  console.log('costUsd           :', result.costUsd);
  console.log('\n--- final message ---\n' + (result.finalText || '(empty)'));
  console.log('\nPASS:', validDocx && savedOk ? 'YES ✅' : 'NO ❌');
} finally {
  await ws.cleanup();
}
