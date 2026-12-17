/**
 * Manual smoke test for the Indian Kanoon client functions against the live API.
 * The search query below stands in for what the case-law-researcher-in subagent
 * would write itself from a user question — this script does not call any LLM.
 * Run: INDIAN_KANOON_API_KEY=... npx tsx scripts/test-indiankanoon.mts
 */
import { searchIndianCaseLaw, getIndianKanoonDocument } from '../src/tools/indiankanoon-tools.js';

async function main() {
  console.log('=== 0. Search (page 0) ===');
  const result = await searchIndianCaseLaw('forgery forged signature property sale deed land');
  console.log(`searchQuery: "${result.searchQuery}" (page ${result.pageNum})`);
  console.log(`totalResults=${result.totalResults} hits=${result.hits.length}`);
  for (const h of result.hits.slice(0, 5)) {
    console.log(`- ${h.title} | ${h.court} | ${h.publishDate} | doc_id=${h.id}`);
  }

  const firstId = result.hits[0]?.id;
  if (firstId) {
    console.log(`\n=== 1. Get document ${firstId} (first 400 chars) ===`);
    const text = await getIndianKanoonDocument(firstId);
    console.log(text.slice(0, 400).replace(/\n+/g, ' '));
  }

  console.log('\nAll checks ran.');
}

main().catch((e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
