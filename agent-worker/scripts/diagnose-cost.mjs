/**
 * Read-only cost/usage audit. For recent agent_runs, prints the stored `cost`
 * and the raw token `usage` we captured, and recomputes a cost from that usage
 * so we can see whether (a) we're capturing tokens at all and (b) the stored
 * cost matches the tokens. No message text is printed.
 *
 * Usage (from agent-worker/):
 *   PB_ADMIN_EMAIL=.. PB_ADMIN_PASSWORD=.. node scripts/diagnose-cost.mjs [hours]
 */
import PocketBase from 'pocketbase';

const PB_URL =
  process.env.PB_URL || process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD;
const HOURS = Number(process.argv[2] || 72);

if (!EMAIL || !PASSWORD) {
  console.error('Set PB_ADMIN_EMAIL and PB_ADMIN_PASSWORD (PocketBase superuser).');
  process.exit(1);
}

// Mirror of pricing.ts DEFAULT_PRICING (USD per MTok).
const PRICING = {
  'opus-4.8': { input: 5, output: 25, cw5: 6.25, cw1h: 10, cr: 0.5 },
  'opus-4.5': { input: 5, output: 25, cw5: 6.25, cw1h: 10, cr: 0.5 },
  'sonnet-4.6': { input: 3, output: 15, cw5: 3.75, cw1h: 6, cr: 0.3 },
  'haiku-4.5': { input: 1, output: 5, cw5: 1.25, cw1h: 2, cr: 0.1 },
};
function ratesFor(model) {
  const m = (model || '').toLowerCase();
  if (/opus.?4.?8/.test(m)) return PRICING['opus-4.8'];
  if (/opus/.test(m)) return PRICING['opus-4.5'];
  if (/sonnet/.test(m)) return PRICING['sonnet-4.6'];
  if (/haiku/.test(m)) return PRICING['haiku-4.5'];
  return PRICING['opus-4.8'];
}
function priceRaw(u, model) {
  const r = ratesFor(model);
  const inp = u.input_tokens ?? 0;
  const out = u.output_tokens ?? 0;
  const cr = u.cache_read_input_tokens ?? 0;
  const cw = u.cache_creation_input_tokens ?? 0;
  return (inp * r.input + out * r.output + cr * r.cr + cw * r.cw5) / 1e6;
}

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);
const usd = (n) => '$' + (Math.round(n * 1e6) / 1e6).toFixed(6);

async function main() {
  await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);
  const sinceIso = new Date(Date.now() - HOURS * 3600 * 1000).toISOString();
  console.log(`\n=== Cost audit @ ${PB_URL} — last ${HOURS}h ===\n`);

  const runs = await pb.collection('agent_runs').getFullList({
    filter: `created >= "${sinceIso}"`,
    sort: 'created',
  });
  console.log(`Total runs: ${runs.length}\n`);

  let sumStored = 0;
  let sumRecomputed = 0;
  const byStatus = {};
  let nullUsage = 0;
  let zeroCost = 0;

  for (const r of runs) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    const u = r.usage && typeof r.usage === 'object' ? r.usage : null;
    const stored = Number(r.cost) || 0;
    sumStored += stored;
    if (!u) {
      nullUsage++;
      if (stored === 0) zeroCost++;
      continue;
    }
    const recomputed = priceRaw(u, r.model);
    sumRecomputed += recomputed;
    if (stored === 0) zeroCost++;
  }

  console.log('Status:', JSON.stringify(byStatus));
  console.log(`Runs with NULL usage: ${nullUsage} | runs with cost==0: ${zeroCost}\n`);

  // Per-run detail for the most expensive / most token-heavy runs.
  const rows = runs
    .map((r) => {
      const u = r.usage && typeof r.usage === 'object' ? r.usage : {};
      return {
        id: r.id,
        status: r.status,
        model: r.model,
        stored: Number(r.cost) || 0,
        recomputed: r.usage ? priceRaw(u, r.model) : 0,
        inp: u.input_tokens ?? 0,
        out: u.output_tokens ?? 0,
        cr: u.cache_read_input_tokens ?? 0,
        cw: u.cache_creation_input_tokens ?? 0,
        ctx: u.context_tokens ?? '',
      };
    })
    .sort((a, b) => b.recomputed - a.recomputed)
    .slice(0, 20);

  console.log('Top 20 runs by recomputed-from-usage cost:');
  console.log('  status      model              stored$     recomp$   in/out/cacheRead/cacheWrite');
  for (const r of rows) {
    console.log(
      `  ${(r.status || '').padEnd(11)} ${(r.model || '').slice(0, 16).padEnd(16)} ` +
        `${usd(r.stored).padStart(11)} ${usd(r.recomputed).padStart(11)}   ` +
        `${r.inp}/${r.out}/${r.cr}/${r.cw}`,
    );
  }

  console.log(`\nSUM stored cost (what we billed):      ${usd(sumStored)}`);
  console.log(`SUM recomputed from raw usage (lower-bound, main-loop only): ${usd(sumRecomputed)}`);
  console.log('\n=== done ===\n');
}

main().catch((e) => {
  console.error('Audit failed:', e?.message || e);
  process.exit(1);
});
