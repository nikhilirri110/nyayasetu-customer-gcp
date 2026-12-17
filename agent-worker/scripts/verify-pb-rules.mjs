/**
 * Compares the API rules declared in setup-pocketbase.mjs against the rules
 * actually live on a PocketBase instance, and reports any drift.
 *
 * Why this exists: collections marked `forceRules: true` have their rules
 * OVERWRITTEN by `setup:pb`. Several of them were hardened directly in the
 * PocketBase admin UI (case-membership scoping, admin-only writes, field
 * immutability) without the script being updated to match — so the next
 * `setup:pb` would have silently reverted that hardening in production.
 *
 * Run this before `setup:pb`, and after any rule edit made in the admin UI:
 *
 *   PB_ADMIN_TOKEN=... bun run scripts/verify-pb-rules.mjs
 *   PB_ADMIN_EMAIL=you@x.com PB_ADMIN_PASSWORD=*** bun run scripts/verify-pb-rules.mjs
 *
 * Exits non-zero on drift so it can gate a deploy.
 */
import PocketBase from 'pocketbase';
import { collections } from './setup-pocketbase.mjs';

const PB_URL =
  process.env.PB_URL ||
  process.env.POCKETBASE_URL ||
  process.env.NEXT_PUBLIC_POCKETBASE_URL ||
  'https://us.councilgpt.com';

const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'];

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

if (process.env.PB_ADMIN_TOKEN) {
  pb.authStore.save(process.env.PB_ADMIN_TOKEN, null);
} else if (process.env.PB_ADMIN_EMAIL && process.env.PB_ADMIN_PASSWORD) {
  await pb
    .collection('_superusers')
    .authWithPassword(process.env.PB_ADMIN_EMAIL, process.env.PB_ADMIN_PASSWORD);
} else {
  console.error('Set PB_ADMIN_TOKEN, or PB_ADMIN_EMAIL + PB_ADMIN_PASSWORD.');
  process.exit(1);
}

console.log(`Verifying rules against ${PB_URL}\n`);

let drifted = 0;
let checked = 0;
let skipped = 0;

for (const def of collections) {
  // Only `forceRules` collections are at risk — the script leaves every other
  // collection's rules untouched on update.
  if (!def.forceRules) continue;

  let live;
  try {
    live = await pb.collections.getOne(def.name);
  } catch {
    console.log(`?  ${def.name}: not present on this instance — skipped`);
    skipped++;
    continue;
  }

  checked++;
  const bad = RULES.filter((rule) => def[rule] !== undefined && live[rule] !== def[rule]);
  if (!bad.length) {
    console.log(`ok ${def.name}`);
    continue;
  }

  drifted++;
  console.log(`\nDRIFT ${def.name}`);
  for (const rule of bad) {
    console.log(`  ${rule}`);
    console.log(`    script: ${JSON.stringify(def[rule])}`);
    console.log(`    live:   ${JSON.stringify(live[rule])}`);
  }
  console.log('');
}

const summary = `${checked} checked, ${drifted} drifted${skipped ? `, ${skipped} skipped` : ''}`;
if (drifted) {
  console.error(
    `\n${summary}\n\nRunning setup:pb now would OVERWRITE the live rules above with the ` +
      `script's. Reconcile first: if the live rule is the intended one, port it into ` +
      `setup-pocketbase.mjs; if the script's is, apply it deliberately.`,
  );
  process.exit(1);
}

console.log(`\n${summary} — setup:pb would not change any rules.`);
