/**
 * Copy non-TS assets that `tsc` does not emit into dist/ so the compiled worker
 * can read them at runtime. Currently: the bundled CourtListener court list
 * (src/tools/data/*.json), read by tools/courtlistener-tools.ts via import.meta.url.
 *
 * Cross-platform (fs.cpSync) so it runs the same in the Linux Docker build and on
 * a Windows dev box. Idempotent.
 */
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pairs = [['src/tools/data', 'dist/tools/data']];

for (const [from, to] of pairs) {
  const src = new URL(`../${from}/`, import.meta.url);
  if (!existsSync(fileURLToPath(src))) {
    console.warn(`[copy-assets] skip: ${from} does not exist`);
    continue;
  }
  const dest = new URL(`../${to}/`, import.meta.url);
  mkdirSync(fileURLToPath(dest), { recursive: true });
  cpSync(fileURLToPath(src), fileURLToPath(dest), { recursive: true });
  console.log(`[copy-assets] ${from} -> ${to}`);
}
void root;
