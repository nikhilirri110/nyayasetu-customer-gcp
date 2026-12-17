/**
 * Regenerate the bundled CourtListener court list at src/tools/data/courts.json.
 *
 * Why bundle it: find_courts resolves a jurisdiction name (e.g. "New Jersey") to
 * CourtListener court ids locally, with no API calls. The courts endpoint caps
 * page_size at 20 and the token allows only ~5 req/min, so resolving names live
 * would be slow and rate-limited. This list is static reference data — refresh it
 * occasionally (new courts are rare) by running:
 *
 *   COURTLISTENER_API_KEY=... npx tsx scripts/gen-courts.mts
 *
 * It paces requests to stay under the rate limit, so it takes a few minutes.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KEY = process.env.COURTLISTENER_API_KEY;
const BASE = (process.env.COURTLISTENER_BASE_URL ?? 'https://www.courtlistener.com').replace(/\/+$/, '');
if (!KEY) {
  console.error('Set COURTLISTENER_API_KEY');
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getPage(url: string): Promise<any> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Token ${KEY}` } });
    if (res.status === 429) {
      console.log('  429 — backing off 16s');
      await sleep(16000);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }
  throw new Error('rate limited repeatedly');
}

async function main() {
  const out: Array<Record<string, string>> = [];
  let url: string | null = `${BASE}/api/rest/v4/courts/?in_use=true&page_size=100`;
  let pages = 0;
  while (url && pages < 60) {
    const d = await getPage(url);
    for (const r of d.results ?? []) {
      if (!r?.id) continue;
      out.push({
        id: r.id,
        full_name: r.full_name || r.short_name || r.id,
        citation_string: r.citation_string || '',
        jurisdiction: r.jurisdiction || '',
      });
    }
    url = typeof d.next === 'string' ? d.next : null;
    pages++;
    console.log(`page ${pages}: total ${out.length}`);
    if (url) await sleep(13000); // stay under ~5 req/min
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  const dest = fileURLToPath(new URL('../src/tools/data/courts.json', import.meta.url));
  writeFileSync(dest, JSON.stringify(out), 'utf8');
  console.log(`Wrote ${out.length} courts to ${dest}`);
}

main().catch((e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
