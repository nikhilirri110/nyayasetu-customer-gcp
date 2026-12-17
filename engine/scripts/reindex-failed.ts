// Re-run local extraction (now with OCR) for sources that failed or were interrupted.
//   npx tsx scripts/reindex-failed.ts [--firm <slug>]
// Prints counts only.
import { db } from '../src/pb.js';
import { assertLocal } from '../src/config.js';
import { ingestSource } from '../src/capabilities/ingest.js';
import { stopOcr } from '../src/ocr.js';

assertLocal();
const i = process.argv.indexOf('--firm');
const slug = i > 0 ? process.argv[i + 1] : '';
const pb = await db();
const filter = slug ? pb.filter('(status = "failed" || status = "extracting") && matter.firm.slug = {:s}', { s: slug }) : 'status = "failed" || status = "extracting"';
const failed = await pb.collection('sources').getFullList<any>({ filter, expand: 'matter' });
console.log('to reindex', failed.length);
let ok = 0, still = 0;
for (const s of failed) {
  try { await ingestSource(s, s.expand?.matter?.firm); ok++; } catch { still++; }
  if ((ok + still) % 25 === 0) console.log(`  … ${ok + still}`);
}
console.log(JSON.stringify({ indexed: ok, stillFailed: still }));
await stopOcr();
process.exit(0);
