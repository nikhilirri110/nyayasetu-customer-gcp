// One-off: move all-day rows stored at 00:00 UTC to 12:00 UTC of the same date
// (H-2 in docs/launch/03-code-review-reliability.md). Calendar sync used to store
// all-day events at midnight UTC, which a US local day (starting 04:00 or 05:00 UTC)
// reads as the day before. Deadlines and tasks already use 12:00 UTC.
// Covers calendar_events and deadlines with all_day = true. Idempotent: rows already
// at 12:00 UTC (or at any other time) are left alone, so it is safe to run twice.
// Dry run by default; --apply writes. Runs where the app runs (PocketBase superuser env):
//   node scripts/allday-noon-backfill.mjs [--apply] [--firm <firmId>]
// Prints counts only, never titles.
const APPLY = process.argv.includes('--apply');
const fi = process.argv.indexOf('--firm');
const FIRM = fi > 0 ? String(process.argv[fi + 1] || '').replace(/[^a-z0-9]/g, '') : '';
const PB = process.env.PB_URL || process.env.OS_PB_URL || 'http://127.0.0.1:8090';
const email = process.env.PB_ADMIN_EMAIL || process.env.OS_PB_ADMIN_EMAIL;
const password = process.env.PB_ADMIN_PASSWORD || process.env.OS_PB_ADMIN_PASSWORD;

const { token } = await (await fetch(`${PB}/api/collections/_superusers/auth-with-password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: email, password }) })).json();
if (!token) throw new Error('superuser sign in failed');
const H = { authorization: token };
const q = (f) => encodeURIComponent(f);
const get = async (path) => { const r = await fetch(PB + path, { headers: H }); if (!r.ok) throw new Error(`${r.status} ${path.split('?')[0]}`); return r.json(); };
const patch = async (col, id, body) => {
  const r = await fetch(`${PB}/api/collections/${col}/records/${id}`, { method: 'PATCH', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${r.status} ${col}/${id}`);
};

/** "2026-10-15 00:00:00.000Z" -> "2026-10-15 12:00:00.000Z"; anything else -> null (leave it). */
const toNoon = (v) => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T]00:00:00(?:\.0+)?Z$/.exec(String(v || ''));
  return m ? `${m[1]} 12:00:00.000Z` : null;
};

async function run(col, fields, firmFilter) {
  const filter = `all_day = true${FIRM ? ` && ${firmFilter} = "${FIRM}"` : ''}`;
  let seen = 0, moved = 0, failed = 0;
  for (let page = 1; ; page++) {
    const r = await get(`/api/collections/${col}/records?perPage=500&page=${page}&skipTotal=1&sort=id&fields=${fields.join(',')}&filter=${q(filter)}`);
    for (const row of r.items) {
      seen++;
      const body = {};
      for (const f of fields.slice(1)) { const n = toNoon(row[f]); if (n) body[f] = n; }
      if (!Object.keys(body).length) continue;
      moved++;
      if (APPLY) await patch(col, row.id, body).catch((e) => { failed++; moved--; console.warn(`  ${e.message}`); });
    }
    if (r.items.length < 500) break;
  }
  console.log(JSON.stringify({ collection: col, allDay: seen, [APPLY ? 'moved' : 'wouldMove']: moved, failed }));
}

await run('calendar_events', ['id', 'start', 'end'], 'firm');
await run('deadlines', ['id', 'due'], 'matter.firm');
if (!APPLY) console.log('Dry run. Re-run with --apply to write.');
