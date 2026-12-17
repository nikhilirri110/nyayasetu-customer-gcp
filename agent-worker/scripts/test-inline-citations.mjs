/**
 * Test whether the live model actually emits [[@url]] inline-citation markers.
 *
 * Calls runAgent DIRECTLY (no HTTP server, no real user run, no PocketBase run
 * record) with a real legal-research question, the real research tool keys, and
 * the FULL agent system prompt (including the new # INLINE CITATIONS block).
 * Prints the raw final answer so we can see whether the model:
 *   - emits [[@<url>]] markers after sourced claims, and
 *   - whether those markers are well-formed (match the regex the renderer uses).
 *
 * This is the one piece the unit tests could NOT cover: model behavior. The
 * rendering pipeline is unit-tested; this tests whether the model feeds it.
 *
 *   node --env-file=.env scripts/test-inline-citations.mjs
 */
import { applyProviderEnv } from '../src/provider.ts';
import { runAgent } from '../src/agent.ts';
import { getCapabilities, refreshCapabilitiesFromGlobal } from '../src/capabilities.ts';
import { getAdmin } from '../src/pocketbase.ts';
import { config } from '../src/config.ts';
// The citation marker regex, duplicated from the frontend's remark plugin
// (lib/citations/remark-inline-citations.ts) — the worker doesn't export it.
const CITATION_MARKER = /\[\[@(https?:\/\/[^\s\]]+)\]\]/g;
function extractCitationUrls(text) {
  if (!text || !text.includes('[[@')) return [];
  const seen = new Set();
  const out = [];
  CITATION_MARKER.lastIndex = 0;
  let m;
  while ((m = CITATION_MARKER.exec(text)) !== null) {
    if (!seen.has(m[1])) { seen.add(m[1]); out.push(m[1]); }
  }
  return out;
}
// Also detect near-miss markers (the "half-compliance" risk): brackets with @
// that DON'T match the strict grammar, e.g. "[[@ url]]", "[[url]]", "[[@\nhttps".
const NEAR_MISS = /\[\[[^\]]{0,120}@?[^\]]{0,200}\]\]/g;
function findNearMisses(text) {
  if (!text) return [];
  const hits = text.match(NEAR_MISS) ?? [];
  // exclude well-formed markers
  return hits.filter((h) => !/\[\[@https?:\/\/[^\s\]]+\]\]/.test(h));
}
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

applyProviderEnv();

const QUESTION =
  process.argv[2] ||
  'I was rear-ended while stopped at a red light in New York. What cases establish that a rear driver is presumptively negligent, and what is the rule? Cite the leading cases.';

async function main() {
  // Capabilities default to all-on when no PB global record is read. Refresh
  // from PB if an admin client is available; otherwise the in-memory defaults
  // (legal_research/courtlistener/indiankanoon all enabled) apply.
  try {
    const admin = await getAdmin();
    if (admin) await refreshCapabilitiesFromGlobal(admin);
  } catch {
    /* defaults are fine */
  }

  const caps = getCapabilities();
  console.log(
    `[setup] provider=${config.llmProvider} model=${config.orchestratorModel} ` +
      `CL=${!!config.courtlistenerApiKey} IK=${!!config.indianKanoonApiKey} ` +
      `caps: legal_research=${caps.legal_research !== false} courtlistener=${caps.courtlistener !== false}`,
  );

  // A throwaway workspace (runAgent's file tools resolve paths against cwd).
  const cwd = `/tmp/lisa-citation-test-${process.pid}`;
  rmSync(cwd, { recursive: true, force: true });
  mkdirSync(cwd, { recursive: true });
  writeFileSync(`${cwd}/.gitkeep`, '');

  // Minimal ToolsContext. The pb client is only used for the opinion cache +
  // vault/connector tools; for a pure case-law question those degrade to
  // memory-only / unused. An admin client (if configured) lets the opinion
  // cache persist; null is fine and the run still works.
  const admin = await getAdmin();
  const pb = admin ?? (await getAdmin());

  const events = [];
  let streamedText = '';
  const onEvent = (e) => {
    events.push(e);
    if (e.kind === 'tool_start') console.log(`  [tool_start] ${e.name}`);
    if (e.kind === 'tool_end') console.log(`  [tool_end] ${e.id} (${String(e.output).length} chars)`);
  };
  // The cumulative streamed answer is the real user-facing text — capture it so
  // we inspect the actual answer even when finalText is empty (it is when the
  // main agent delegates to a subagent: the subagent's text never reaches the
  // top-level result string, but it IS streamed via onPartial).
  const onPartial = (text) => { streamedText = text; };

  console.log(`\n[run] question: ${QUESTION}\n`);
  const t0 = Date.now();
  const result = await runAgent({
    prompt: QUESTION,
    cwd,
    model: config.orchestratorModel,
    caseSelected: false,
    caseSearchEnabled: true,
    onPartial,
    toolsContext: {
      pb,
      userId: 'citation-test',
      chatId: 'citation-test-chat',
      runId: `citation-test-${process.pid}`,
      cwd,
    },
    onEvent,
  });
  const ms = Date.now() - t0;

  // Prefer the streamed cumulative text (the real answer); finalText is often
  // empty when the main agent delegates to a subagent.
  const answer = streamedText || result.finalText || '';
  console.log(`\n[done] ${ms}ms | error=${result.error || 'none'} | cost=$${result.costUsd?.toFixed(6) ?? '?'} | streamed=${streamedText.length} final=${(result.finalText||'').length}`);

  // The whole point: does the answer contain [[@url]] markers?
  const markers = extractCitationUrls(answer);
  const nearMisses = findNearMisses(answer);
  console.log(`\n========== INLINE-CITATION CHECK ==========`);
  console.log(`well-formed markers found: ${markers.length}`);
  if (markers.length) {
    for (const u of markers) console.log(`  • ${u}`);
  }
  console.log(`near-miss bracket tokens (half-compliance risk): ${nearMisses.length}`);
  if (nearMisses.length) {
    for (const h of [...new Set(nearMisses)].slice(0, 10)) console.log(`  ~ ${h}`);
  }
  console.log(`\n========== RAW ANSWER ==========`);
  console.log(answer);
  console.log(`\n========== END RAW ANSWER ==========`);

  rmSync(cwd, { recursive: true, force: true });

  if (result.error) {
    console.log(`\n[run ended in error: ${result.error}]`);
  }
}

main().catch((e) => {
  console.error('test failed:', e);
  process.exit(1);
});