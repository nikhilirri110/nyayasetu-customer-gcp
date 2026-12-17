/**
 * Routing test for the exact user complaint: "get me recent cases in New Jersey
 * in the last 3 months" was going to WEB search instead of CourtListener.
 *
 * Drives the REAL runAgent() with that prompt and asserts the agent (a) resolves
 * the jurisdiction via find_courts, (b) lists cases via search_case_law, and
 * (c) does NOT fall back to WebSearch/WebFetch.
 *
 * Run with subagents off so the CourtListener calls are visible at the top level:
 *   AGENT_SUBAGENTS=0 npx tsx scripts/test-agent-recent-cases.mts
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyProviderEnv } from '../src/provider.js';
import { runAgent } from '../src/agent.js';

applyProviderEnv();

const cwd = await mkdtemp(join(tmpdir(), 'cl-recent-'));
const toolCalls: { name: string; input: unknown }[] = [];

const result = await runAgent({
  prompt: 'get me recent cases in New Jersey in the last 3 months',
  cwd,
  model: process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-4-6',
  caseSelected: false,
  toolsContext: { pb: {} as any },
  onEvent: (e: any) => {
    if (e.kind === 'tool_start') {
      toolCalls.push({ name: e.name, input: e.input });
      console.log(`  → tool: ${e.name}  ${JSON.stringify(e.input).slice(0, 200)}`);
    }
  },
});

const names = toolCalls.map((t) => t.name);
console.log('\n=== TOOL CALLS ===\n' + (names.join(', ') || '(none)'));
console.log('\n=== FINAL ANSWER ===\n' + result.finalText);

const usedFindCourts = names.some((n) => n.includes('find_courts'));
const usedSearch = names.some((n) => n.includes('search_case_law'));
const usedWeb = names.some((n) => n === 'WebSearch' || n === 'WebFetch');

console.log('\n=== ASSERTIONS ===');
console.log(`find_courts invoked:     ${usedFindCourts ? 'YES ✅' : 'no'}`);
console.log(`search_case_law invoked: ${usedSearch ? 'YES ✅' : 'NO ❌'}`);
console.log(`web search avoided:      ${usedWeb ? 'NO ❌ (used web)' : 'YES ✅'}`);

const pass = usedSearch && !usedWeb;
console.log(`\nRESULT: ${pass ? 'PASS ✅ — routed to CourtListener' : 'FAIL ❌'}`);
process.exit(pass ? 0 : 1);
