#!/usr/bin/env node
// Nyaya Setu (v5-India): the product and the assistant are called Nyaya Setu.
//   node scripts/nyayasetu-rename.mjs          rewrite the files in place
//   node scripts/nyayasetu-rename.mjs --check  list what is left (exit 1 if any)
// Code names (LisaMark, lisa_state, ask_lisa, CouncilGPTMark) are left alone:
// only the whole words "Lisa" and "CouncilGPT" change. "CouncilGPT" stays where
// the vendor is meant (Ask CouncilGPT, by CouncilGPT, the super admin area, the
// marketing site, user agents).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const DIRS = ['app', 'components', 'lib', 'hooks', 'engine/src', 'engine/scripts', 'voice/src', 'infra/v5/pocketbase/pb_hooks', '__tests__', 'engine/__tests__', 'voice/__tests__'];
const EXT = /\.(tsx?|mjs|js|json|css|md|txt)$/;
/** Files where CouncilGPT is the vendor throughout. */
const VENDOR_FILES = [/^app\/\(marketing\)\//, /^components\/marketing\//, /^app\/platform\//, /^components\/platform\//, /^app\/api\/os\/platform\//, /^lib\/os\/platform/, /^components\/brand\.tsx$/, /^__tests__\/nyayasetu-brand\.test\.ts$/];
/** Phrases where CouncilGPT means the vendor. */
const VENDOR = [/\b([Aa]sk|[Cc]ontact|[Bb]y|[Ff]rom|[Tt]ell) CouncilGPT\b/g, /\bCouncilGPT (\(platform\)|support|set up|invited|team|Ltd|Inc)/g, /sentBy: 'CouncilGPT'/g];
const SKIP = new Set(['node_modules', '.next', 'dist', 'build']);

const LISA = /\bLisa(?![A-Za-z0-9_])/g;
const CGPT = /\bCouncilGPT(?![-A-Za-z0-9_])/g;

export function rename(text, { vendorFile = false } = {}) {
  let t = text.replace(/\bLisa \(CouncilGPT\)/g, 'Nyaya Setu').replace(/\[CouncilGPT note\]/g, '[Nyaya Setu note]');
  t = t.replace(LISA, 'Nyaya Setu');
  if (vendorFile) return t;
  const keep = [];
  for (const re of VENDOR) t = t.replace(re, (m) => { keep.push(m); return `\u0000${keep.length - 1}\u0000`; });
  t = t.replace(CGPT, 'Nyaya Setu');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
}

function* files(dir) {
  let names = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    const s = statSync(p);
    if (s.isDirectory()) yield* files(p);
    else if (EXT.test(n)) yield p;
  }
}

function left(text, vendorFile) {
  const out = [];
  text.split('\n').forEach((line, i) => {
    let l = line;
    for (const re of VENDOR) l = l.replace(re, '');
    if (LISA.test(line) || (!vendorFile && CGPT.test(l))) out.push(i + 1);
    LISA.lastIndex = 0; CGPT.lastIndex = 0;
  });
  return out;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const check = process.argv.includes('--check');
  let changed = 0;
  const remaining = [];
  for (const d of DIRS) {
    for (const f of files(join(ROOT, d))) {
      const rel = relative(ROOT, f).replaceAll('\\', '/');
      if (rel === 'scripts/nyayasetu-rename.mjs' || rel === '__tests__/nyayasetu-brand.test.ts' || rel === 'engine/__tests__/causelist-parsers.test.ts') continue;
      const vendorFile = VENDOR_FILES.some((re) => re.test(rel));
      const text = readFileSync(f, 'utf8');
      if (check) {
        for (const n of left(text, vendorFile)) remaining.push(`${rel}:${n}`);
        continue;
      }
      const next = rename(text, { vendorFile });
      if (next !== text) { writeFileSync(f, next); changed++; }
    }
  }
  if (check) {
    for (const r of remaining) console.log(r);
    console.log(`ok ${remaining.length} left`);
    process.exit(remaining.length ? 1 : 0);
  }
  console.log(`ok ${changed} files changed`);
}
