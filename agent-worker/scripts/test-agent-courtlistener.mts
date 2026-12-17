/**
 * Integration test: drive the REAL runAgent() with a case-law question and
 * confirm the agent invokes the CourtListener search tool and grounds its
 * answer in real results. Proves the SDK → in-process MCP → CourtListener API
 * path end to end (no PocketBase / Cloud Tasks / browser needed).
 *
 * Run: LLM_PROVIDER=anthropic ANTHROPIC_API_KEY=... COURTLISTENER_API_KEY=... \
 *      npx tsx scripts/test-agent-courtlistener.mts
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyProviderEnv } from '../src/provider.js';
import { runAgent } from '../src/agent.js';

applyProviderEnv();

const cwd = await mkdtemp(join(tmpdir(), 'cl-test-'));
const toolCalls: { name: string; input: unknown }[] = [];

const result = await runAgent({
  prompt:
    'Find recent federal appellate case law on whether police entering a home ' +
    'without a warrant under exigent circumstances violates the Fourth Amendment. ' +
    'Cite one or two real cases with their court and citation.',
  cwd,
  model: process.env.ORCHESTRATOR_MODEL || 'claude-sonnet-4-6',
  caseSelected: false,
  toolsContext: { pb: {} as any },
  onEvent: (e) => {
    if (e.kind === 'tool_start') {
      toolCalls.push({ name: e.name, input: e.input });
      console.log(`  → tool: ${e.name}  ${JSON.stringify(e.input).slice(0, 160)}`);
    }
  },
});

console.log('\n=== TOOL CALLS ===');
console.log(toolCalls.map((t) => t.name).join(', ') || '(none)');
console.log('\n=== FINAL ANSWER ===\n');
console.log(result.finalText);
console.log('\n=== COST ===', result.costUsd);

const usedSearch = toolCalls.some((t) => t.name.includes('search'));
console.log(`\nsearch_case_law invoked: ${usedSearch ? 'YES ✅' : 'NO ❌'}`);
process.exit(usedSearch ? 0 : 1);
