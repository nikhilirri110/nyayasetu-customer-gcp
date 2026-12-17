/**
 * Manual smoke test for the CourtListener client functions against the live API.
 * Run: COURTLISTENER_API_KEY=... npx tsx scripts/test-courtlistener.mts
 */
import { searchCaseLaw, getOpinion, lookupCitations, findCourts } from '../src/tools/courtlistener-tools.js';

async function main() {
  console.log('=== 0. find_courts (local, no API) ===');
  for (const q of ['New Jersey', 'Ninth Circuit', 'Delaware Chancery']) {
    const courts = findCourts(q);
    console.log(`"${q}" -> ${courts.length} match(es)`);
    for (const c of courts.slice(0, 6)) console.log(`   ${c.id} | ${c.fullName} | ${c.jurisdiction}`);
  }

  console.log('\n=== 0b. Recent cases browse (New Jersey, dateFiled order) ===');
  const njIds = findCourts('New Jersey')
    .map((c) => c.id)
    .join(' ');
  const since = '2025-12-01';
  const recent = await searchCaseLaw({ query: '', court: njIds, filedAfter: since, orderBy: 'dateFiled', limit: 5 });
  console.log(`court="${njIds}" filedAfter=${since} -> count=${recent.count}`);
  for (const h of recent.hits) console.log(`- ${h.dateFiled} | ${h.caseName} | ${h.court}`);

  console.log('\n=== 1. Semantic search ===');
  const sem = await searchCaseLaw({
    query: 'police entered a home without a warrant citing exigent circumstances',
    semantic: true,
    limit: 3,
  });
  console.log(`count=${sem.count}`);
  for (const h of sem.hits) {
    console.log(`- ${h.caseName} | ${h.court} | ${h.dateFiled} | bm25=${h.score} semantic=${h.semanticScore}`);
    console.log(`  opinion_id=${h.opinionId} ${h.url}`);
  }

  console.log('\n=== 2. Keyword search ===');
  const kw = await searchCaseLaw({ query: 'Miranda warning custodial interrogation', semantic: false, limit: 3 });
  console.log(`count=${kw.count}`);
  for (const h of kw.hits) console.log(`- ${h.caseName} | ${h.court} | ${h.dateFiled}`);

  const firstId = sem.hits.find((h) => h.opinionId)?.opinionId;
  if (firstId) {
    console.log(`\n=== 3. Get opinion ${firstId} (first 400 chars) ===`);
    const text = await getOpinion(firstId);
    console.log(text.slice(0, 400).replace(/\n+/g, ' '));
  }

  console.log('\n=== 4. Citation lookup ===');
  const cites = await lookupCitations('See Brown v. Board, 347 U.S. 483 (1954) and Roe v. Wade, 410 U.S. 113.');
  console.log(cites);

  console.log('\nAll checks ran.');
}

main().catch((e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
