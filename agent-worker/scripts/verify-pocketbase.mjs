/**
 * READ-ONLY verification of the PocketBase schema the app + worker depend on.
 * Mutates nothing — just reports what's present/missing so you can decide whether
 * to run setup-pocketbase.mjs. Mirrors the expected schema in that script.
 *
 * Run (checks one instance):
 *   PB_URL=https://staging.us.councilgpt.com PB_ADMIN_EMAIL=.. PB_ADMIN_PASSWORD=.. \
 *     bun run scripts/verify-pocketbase.mjs
 */
import PocketBase from 'pocketbase';

const PB_URL = process.env.PB_URL || process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL;
const EMAIL = process.env.PB_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD;

if (!PB_URL || !EMAIL || !PASSWORD) {
  console.error('Set PB_URL, PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD.');
  process.exit(1);
}

// (collection -> required fields). Rules checked separately for the owner-scoped ones.
const expect = {
  agent_runs: ['chat_id', 'user_id', 'case_id', 'status', 'input_message', 'auth_token', 'model',
    'partial_text', 'events', 'content_json', 'usage', 'cost', 'error', 'cancel_requested',
    'started_at', 'finished_at'],
  push_tokens: ['user_id', 'token', 'platform'],
  chat_presence: ['user_id', 'client_id', 'chat_id', 'platform'],
  usage_periods: ['user_id', 'period', 'period_start', 'amount', 'requests'],
};
const usersLimitFields = ['usage_period', 'usage_period_start', 'monthly_cap', 'unlimited'];
const globalSeedRecords = ['pricing', 'limits'];

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

let problems = 0;
const flag = (msg) => { problems++; console.log('   ✗ ' + msg); };

async function main() {
  console.log(`\n=== ${PB_URL} ===`);
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  console.log('authenticated as superuser');

  for (const [name, fields] of Object.entries(expect)) {
    let coll;
    try { coll = await pb.collections.getOne(name); }
    catch { flag(`collection "${name}" MISSING`); continue; }
    const have = new Set((coll.fields || []).map((f) => f.name));
    const missing = fields.filter((f) => !have.has(f));
    if (missing.length) flag(`${name}: missing fields [${missing.join(', ')}]`);
    else console.log(`   ✓ ${name}: all fields present`);
  }

  // users limit fields
  try {
    const users = await pb.collections.getOne('users');
    const have = new Set((users.fields || []).map((f) => f.name));
    const missing = usersLimitFields.filter((f) => !have.has(f));
    if (missing.length) flag(`users: missing limit fields [${missing.join(', ')}]`);
    else console.log('   ✓ users: limit fields present');
  } catch { flag('users collection MISSING (unexpected)'); }

  // global collection + seed records
  try {
    const g = await pb.collections.getOne('global');
    const have = new Set((g.fields || []).map((f) => f.name));
    if (!have.has('data')) flag('global: missing "data" json field');
    else console.log('   ✓ global: "data" field present');
    for (const id of globalSeedRecords) {
      try { await pb.collection('global').getOne(id); console.log(`   ✓ global/${id}: seeded`); }
      catch { flag(`global/${id}: record MISSING`); }
    }
  } catch { flag('global collection MISSING (create it + run setup)'); }

  console.log(problems === 0
    ? '\n✅ All required schema present.'
    : `\n⚠️  ${problems} issue(s) — run setup-pocketbase.mjs against this instance.`);
  return problems;
}

main().then((p) => process.exit(p ? 2 : 0))
  .catch((err) => { console.error('Verify failed:', err?.response?.data ?? err?.message ?? err); process.exit(1); });
