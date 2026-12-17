/**
 * Read-only billing reconciliation. For each user, compares the running-total
 * `users.usage` meter (what the sidebar shows) against the SUM of that user's
 * agent_runs.cost over all time. A large gap means billRunCost is dropping
 * charges (the run cost was computed but never added to users.usage).
 *
 *   PB_ADMIN_EMAIL=.. PB_ADMIN_PASSWORD=.. node scripts/diagnose-userbill.mjs
 */
import PocketBase from 'pocketbase';

const PB_URL =
  process.env.PB_URL || process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('Set PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD.');
  process.exit(1);
}

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);
const usd = (n) => '$' + (Math.round(n * 1e6) / 1e6).toFixed(4);

async function main() {
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  console.log(`\n=== Per-user billing reconciliation @ ${PB_URL} ===\n`);

  const runs = await pb.collection('agent_runs').getFullList({ sort: 'created' });
  const byUser = {};
  let grandTotalRunCost = 0;
  for (const r of runs) {
    const uid = r.user_id || '(none)';
    (byUser[uid] ??= { runs: 0, cost: 0, billable: 0, statuses: {} });
    byUser[uid].runs++;
    const c = Number(r.cost) || 0;
    byUser[uid].cost += c;
    if (c > 0) byUser[uid].billable += c;
    byUser[uid].statuses[r.status] = (byUser[uid].statuses[r.status] || 0) + 1;
    grandTotalRunCost += c;
  }

  const users = await pb.collection('users').getFullList({ fields: 'id,email,usage,usage_period,usage_period_start,monthly_cap' });
  const usersById = {};
  for (const u of users) usersById[u.id] = u;

  console.log('user                     runs  sum(run.cost)   users.usage   gap');
  let totalMeter = 0;
  const uids = Object.keys(byUser).sort((a, b) => byUser[b].cost - byUser[a].cost);
  for (const uid of uids) {
    const b = byUser[uid];
    const u = usersById[uid];
    const meter = u ? Number(u.usage) || 0 : 0;
    totalMeter += meter;
    const email = u ? (u.email || uid).slice(0, 22) : uid.slice(0, 22) + '(missing)';
    const gap = b.cost - meter;
    console.log(
      `${email.padEnd(24)} ${String(b.runs).padStart(4)}  ${usd(b.cost).padStart(13)}  ${usd(meter).padStart(12)}  ${(gap > 0.0001 ? usd(gap) : '').padStart(10)}`,
    );
  }

  console.log(`\nGRAND TOTAL run.cost (all users, all time): ${usd(grandTotalRunCost)}`);
  console.log(`GRAND TOTAL users.usage meters:             ${usd(totalMeter)}`);
  console.log(`\n=== done ===\n`);
}

main().catch((e) => {
  console.error('Reconcile failed:', e?.message || e);
  process.exit(1);
});
