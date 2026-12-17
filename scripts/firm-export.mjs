// Export one firm from a PocketBase (records + files) into a folder, for
// scripts/firm-import.mjs on another server. Ids are kept.
//   node scripts/firm-export.mjs <firmId> <outDir> [--since "2026-10-12 19:00:00"]
// --since: only records created at or after that UTC time (a top-up after a
// second import), for firm-import.mjs --add-only.
// Env: PB_URL (http://127.0.0.1:8091), PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD.
// The folder holds client data: keep it outside the repo and delete it after.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [firm, out] = process.argv.slice(2);
const si = process.argv.indexOf('--since');
const since = si > 0 ? process.argv[si + 1] : '';
if (since && !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(since)) { console.error('--since takes "YYYY-MM-DD HH:MM:SS" (UTC)'); process.exit(1); }
if (!firm || !out) { console.error('usage: node scripts/firm-export.mjs <firmId> <outDir>'); process.exit(1); }
const PB = process.env.PB_URL || 'http://127.0.0.1:8091';
const email = process.env.PB_ADMIN_EMAIL || 'admin@councilgpt.local';
const password = process.env.PB_ADMIN_PASSWORD || 'councilgpt-local-admin';

// Parents before children. Call logs, verifications, tokens, invites and billing stay behind.
export const ORDER = [
  'firms', 'users', 'clients', 'playbooks', 'matters', 'sources', 'source_texts', 'plans', 'approvals', 'plan_steps',
  'issues', 'work_products', 'evidence', 'deadlines', 'messages', 'outbox', 'events', 'memories', 'clauses',
  'library_documents', 'usage_daily', 'matter_graphs', 'compliance_controls', 'firm_intake', 'evaluations',
  'phone_bindings', 'phone_pins',
];

const { token } = await (await fetch(`${PB}/api/collections/_superusers/auth-with-password`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: email, password }),
})).json();
const H = { authorization: token };
const get = async (path) => { const r = await fetch(PB + path, { headers: H }); if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r.json(); };

// Protected files need a file token; they last a few minutes, so renew often.
let ft = { token: '', at: 0 };
async function fileToken() {
  if (Date.now() - ft.at > 60_000) {
    const r = await fetch(`${PB}/api/files/token`, { method: 'POST', headers: H });
    ft = { token: (await r.json()).token, at: Date.now() };
  }
  return ft.token;
}

const schema = (await get('/api/collections?perPage=200')).items;
await mkdir(join(out, 'files'), { recursive: true });
const summary = {};

for (const name of ORDER) {
  const col = schema.find((c) => c.name === name);
  if (!col) continue;
  const fields = col.fields.map((f) => f.name);
  const scope = name === 'firms' ? `id="${firm}"` : fields.includes('firm') ? `firm="${firm}"` : fields.includes('matter') ? `matter.firm="${firm}"` : fields.includes('user') ? `user.firm="${firm}"` : null;
  if (!scope) continue;
  const filter = since ? `(${scope}) && created >= "${since.replace('T', ' ')}"` : scope;
  const rows = [];
  for (let page = 1; ; page++) {
    const r = await get(`/api/collections/${name}/records?perPage=200&page=${page}&skipTotal=1&sort=created&filter=${encodeURIComponent(filter)}`);
    rows.push(...r.items);
    if (r.items.length < 200) break;
  }
  const fileFields = col.fields.filter((f) => f.type === 'file').map((f) => f.name);
  let files = 0;
  for (const rec of rows) {
    for (const f of fileFields) {
      for (const fname of [rec[f]].flat().filter(Boolean)) {
        const res = await fetch(`${PB}/api/files/${col.id}/${rec.id}/${encodeURIComponent(fname)}?token=${await fileToken()}`, { headers: H });
        if (!res.ok) { console.warn(`  missing file ${name}/${rec.id}/${fname}: ${res.status}`); continue; }
        await mkdir(join(out, 'files', name, rec.id), { recursive: true });
        await writeFile(join(out, 'files', name, rec.id, fname), Buffer.from(await res.arrayBuffer()));
        files++;
      }
    }
  }
  await writeFile(join(out, `${name}.json`), JSON.stringify(rows));
  summary[name] = { records: rows.length, files };
  console.log(`${name}: ${rows.length} records${files ? `, ${files} files` : ''}`);
}
await writeFile(join(out, 'manifest.json'), JSON.stringify({ firm, since: since || null, exportedAt: new Date().toISOString(), order: ORDER, summary }, null, 2));
