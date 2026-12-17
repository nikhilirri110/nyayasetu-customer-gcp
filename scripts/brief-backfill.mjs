// Write the matter brief (matters.summary) for every matter of a firm that has
// documents but no brief yet: imported matters arrive without plans or issues,
// so voice, phone and get_matter had nothing to say about them. Runs where the
// app runs (needs ENGINE_URL, ENGINE_KEY and the PocketBase superuser env):
//   node scripts/brief-backfill.mjs <firmId> [--limit N] [--force] [--concurrency 3]
// Prints counts only, never matter content.
const [firm] = process.argv.slice(2);
if (!firm) { console.error('usage: node scripts/brief-backfill.mjs <firmId> [--limit N] [--force]'); process.exit(1); }
const li = process.argv.indexOf('--limit');
const LIMIT = li > 0 ? Number(process.argv[li + 1]) : Infinity;
const FORCE = process.argv.includes('--force');
const ci = process.argv.indexOf('--concurrency');
const CONCURRENCY = Math.max(1, Math.min(6, ci > 0 ? Number(process.argv[ci + 1]) || 3 : 3));
const PB = process.env.PB_URL || process.env.OS_PB_URL || 'http://127.0.0.1:8090';
const ENGINE = process.env.ENGINE_URL || 'http://127.0.0.1:8787';
const KEY = process.env.ENGINE_KEY || '';
const email = process.env.PB_ADMIN_EMAIL || process.env.OS_PB_ADMIN_EMAIL;
const password = process.env.PB_ADMIN_PASSWORD || process.env.OS_PB_ADMIN_PASSWORD;

const { token } = await (await fetch(`${PB}/api/collections/_superusers/auth-with-password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: email, password }) })).json();
if (!token) throw new Error('superuser sign in failed');
const H = { authorization: token };
const get = async (path) => { const r = await fetch(PB + path, { headers: H }); if (!r.ok) throw new Error(`${r.status} ${path.split('?')[0]}`); return r.json(); };
const q = (f) => encodeURIComponent(f);

const matters = [];
for (let page = 1; ; page++) {
  const r = await get(`/api/collections/matters/records?perPage=200&page=${page}&skipTotal=1&fields=id,summary,status,responsible_partner,team&filter=${q(`firm="${firm}" && status != "archived"`)}`);
  matters.push(...r.items);
  if (r.items.length < 200) break;
}
// Lisa writes on behalf of someone on the matter (the engine meters the call to them).
const people = (await get(`/api/collections/users/records?perPage=200&fields=id,name,role&filter=${q(`firm="${firm}" && disabled=false`)}`)).items;
const byId = new Map(people.map((p) => [p.id, p]));
const todo = matters.filter((m) => FORCE || !String(m.summary || '').trim());
let written = 0, empty = 0, failed = 0, skipped = 0;
const queue = todo.slice(0, LIMIT);
async function one(m) {
  const docs = (await get(`/api/collections/sources/records?perPage=1&fields=id&filter=${q(`matter="${m.id}" && status != "failed"`)}`)).totalItems;
  if (!docs) { skipped++; return; }
  const who = byId.get(m.responsible_partner) || (m.team || []).map((id) => byId.get(id)).find(Boolean) || people.find((p) => p.role === 'partner');
  if (!who) { failed++; console.warn(`  ${m.id}: nobody to write as`); return; }
  const r = await fetch(`${ENGINE}/quick/brief`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-engine-key': KEY }, body: JSON.stringify({ firm, matter: m.id, force: FORCE, surface: 'backfill', user: { id: who.id, name: who.name } }), signal: AbortSignal.timeout(180_000) }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: e.message }) }));
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { failed++; console.warn(`  ${m.id}: ${r.status} ${String(d.error || '').slice(0, 120)}`); return; }
  if (d.empty) empty++; else written++;
  if ((written + empty) % 10 === 0) console.log(`  ${written} briefs written so far`);
}
await Promise.all(Array.from({ length: CONCURRENCY }, async () => { while (queue.length) await one(queue.shift()); }));
console.log(JSON.stringify({ matters: matters.length, needed: todo.length, written, emptyDocs: empty, noDocs: skipped, failed }));
