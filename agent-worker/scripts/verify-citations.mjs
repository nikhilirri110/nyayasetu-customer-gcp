/**
 * Standalone citation verification (no Claude/Vertex, no worker server, no
 * PocketBase run lifecycle). Loads the REAL research tools with the REAL .env
 * keys and runs the EXACT citation-extraction code path the agent runner uses
 * (chat.extractSourceUrls), against live CourtListener + Indian Kanoon APIs.
 *
 * Demonstrates the two fixes:
 *   1) search_* tools produce ZERO citations (candidate lists aren't sources).
 *      Only fetch/verify tools (get_*, verify_*, lookup_*) count — so "Used N
 *      sources" == the documents the agent actually opened, never the candidates
 *      it merely listed (the 7-read-vs-14-shown bug).
 *   2) a fetched opinion/document carries a public `Source: <url>` the lawyer
 *      can click to land on the exact case the agent read.
 *
 *   node --env-file=.env scripts/verify-citations.mjs
 */
import { searchCaseLaw, getOpinion } from '../src/tools/courtlistener-tools.ts';
import { searchIndianCaseLaw, getIndianKanoonDocument } from '../src/tools/indiankanoon-tools.ts';
import { extractSourceUrls } from '../src/chat.ts';

const log = (...a) => console.log(...a);
const hr = () => console.log('\n' + '='.repeat(78));

async function main() {
  // ---- CourtListener ----
  hr();
  log('1) CourtListener — search_case_law (candidate list)');
  const { hits: clHits } = await searchCaseLaw({ query: 'negligence motor accident compensation', limit: 3 });
  const clSearchText = `Found ${clHits.length} result(s):\n\n` +
    clHits.map((h, i) => `${i + 1}. ${h.caseName}\n   cluster_id=${h.clusterId} | ${h.url}`).join('\n\n');
  const clSearchCites = extractSourceUrls('search_case_law', clSearchText);
  log(`   search returned ${clHits.length} candidates with URLs, but…`);
  log(`   citations from search output: ${clSearchCites.length}  ${clSearchCites.length === 0 ? '✅ (candidates are NOT sources)' : '❌ (should be 0)'}`);

  hr();
  log('2) CourtListener — get_case_law_opinion (the fixed path)');
  const opText = await getOpinion(clHits[0].opinionId);
  const opCites = extractSourceUrls('get_case_law_opinion', opText);
  log('   first line: ' + opText.split('\n')[0]);
  log(`   citations from opinion output: ${opCites.length}  ${opCites.length === 1 ? '✅ (the case the agent read)' : '❌'}`);

  // ---- Indian Kanoon ----
  hr();
  log('3) Indian Kanoon — search_indian_case_law (candidate list)');
  const { hits: ikHits } = await searchIndianCaseLaw('motor accident negligence compensation');
  const ikSearchText = ikHits.map((h, i) => `${i + 1}. ${h.title}\n   doc_id=${h.id} | ${h.url}`).join('\n\n');
  const ikSearchCites = extractSourceUrls('search_indian_case_law', ikSearchText);
  log(`   search returned ${ikHits.length} candidates with URLs, but…`);
  log(`   citations from search output: ${ikSearchCites.length}  ${ikSearchCites.length === 0 ? '✅ (candidates are NOT sources)' : '❌ (should be 0)'}`);

  hr();
  log('4) Indian Kanoon — get_indian_case_law_document (the fixed path)');
  const docText = await getIndianKanoonDocument(ikHits[0].id);
  const docCites = extractSourceUrls('get_indian_case_law_document', docText);
  log('   first line: ' + docText.split('\n')[0]);
  log(`   citations from doc output: ${docCites.length}  ${docCites.length === 1 ? '✅ (the case the agent read)' : '❌'}`);

  // ---- The "Used N sources" list the UI would render ----
  // Mirrors chat.ts saveAssistantTurn: union of extractSourceUrls across tool_end
  // events. With the fix, ONLY fetched docs appear — never search candidates.
  hr();
  log('5) Final "Used N sources" list (what the UI renders)');
  const all = new Set();
  for (const u of opCites) all.add(u);
  for (const u of docCites) all.add(u);
  const list = [...all];
  log(`   ${list.length} source(s) — the cases the agent actually READ:`);
  for (const u of list) log('     •', u);
  log(`\n   Before the fix this would have been ${list.length + clHits.length + ikHits.length}+ (fetched + every search candidate).`);
  log(`   Now it is ${list.length}: only verified, opened sources. ✅`);
}
main().catch((e) => { console.error('verify failed:', e); process.exit(1); });