/**
 * Reproduce the case-law-researcher re-fetch loop and confirm the per-run CALL BUDGET
 * (courtlistener-tools.ts) bounds it. Passes an AbortSignal like server.ts does, so the
 * signal-keyed guard actually engages (without a signal it is skipped).
 *
 * Run: AGENT_SUBAGENTS=1 npx tsx scripts/test-loop-guard.mts
 */
import { applyProviderEnv } from '../src/provider.js';
import { runAgent } from '../src/agent.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

applyProviderEnv();
const cwd = await mkdtemp(join(tmpdir(), 'loopguard-'));
const counts: Record<string, number> = {};
const opinionIds: number[] = [];
const ac = new AbortController(); // mimic server.ts passing abort.signal

const result = await runAgent({
  prompt:
    'Find U.S. case law on (1) whether aerial crop dusting / pesticide spray drift is an ' +
    'abnormally dangerous activity triggering strict liability, and (2) whether an LLC member who ' +
    'personally directs a tort is personally liable. Verify and cite a few real cases with citations.',
  cwd,
  model: process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-4-6',
  caseSelected: false,
  toolsContext: { pb: {} as any },
  signal: ac.signal,
  onEvent: (e: any) => {
    if (e.kind === 'tool_start') {
      const n = String(e.name || '').replace(/^mcp__[a-z0-9_]+__/, '');
      counts[n] = (counts[n] || 0) + 1;
      if (n === 'get_case_law_opinion') opinionIds.push(e.input?.opinionId);
    }
  },
});

console.log('\n=== TOOL COUNTS ===');
console.log(JSON.stringify(counts, null, 2));
const distinct = new Set(opinionIds).size;
console.log(`\nget_case_law_opinion: ${opinionIds.length} calls, ${distinct} distinct`);
const search = counts['search_case_law'] || 0;
const web = (counts['WebSearch'] || 0) + (counts['WebFetch'] || 0);
console.log(`search_case_law: ${search} | web: ${web}`);
console.log('\n=== ANSWER (head) ===\n' + (result.finalText || '').slice(0, 1200));

// Pass criteria: opinion calls bounded (no 50+ loop), CourtListener used, no web for cases.
const opinionsBounded = opinionIds.length <= 30;
const usedCourtListener = search > 0 || opinionIds.length > 0;
console.log('\n=== RESULT ===');
console.log(`opinion calls bounded (<=30): ${opinionsBounded ? 'YES ✅' : `NO ❌ (${opinionIds.length})`}`);
console.log(`used CourtListener: ${usedCourtListener ? 'YES ✅' : 'NO ❌'}`);
console.log(`web used for cases: ${web ? 'YES ❌' : 'NO ✅'}`);
process.exit(opinionsBounded && usedCourtListener ? 0 : 1);
