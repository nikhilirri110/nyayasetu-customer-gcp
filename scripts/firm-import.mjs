// Import a firm exported by scripts/firm-export.mjs into this PocketBase, keeping ids.
//   node scripts/firm-import.mjs <exportDir> [--add-only]
// --add-only: a top-up into a firm people already use. Records that exist here
// are left exactly as they are (never updated, no files re-sent), and the ids
// it created are written to <exportDir>/added.json for firm-import-fix.py.
// Env: PB_URL (or OS_PB_URL), PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD (or the OS_PB_ADMIN_* pair).
// Safe to re-run: existing records are updated, not duplicated. Relations to records
// that are not here yet are set in a second pass; ones that never resolve are dropped
// and listed. Users get a random password here; scripts/firm-import-fix.py then copies
// their real password hashes and the original created/updated times.
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const dir = process.argv[2];
const ADD_ONLY = process.argv.includes('--add-only');
const CONCURRENCY = Number(process.env.IMPORT_CONCURRENCY) || 8;
const added = {};       // collection name -> ids created by this run
if (!dir) { console.error('usage: node scripts/firm-import.mjs <exportDir>'); process.exit(1); }
const PB = process.env.PB_URL || process.env.OS_PB_URL || 'http://127.0.0.1:8090';
const email = process.env.PB_ADMIN_EMAIL || process.env.OS_PB_ADMIN_EMAIL;
const password = process.env.PB_ADMIN_PASSWORD || process.env.OS_PB_ADMIN_PASSWORD;

const auth = await (await fetch(`${PB}/api/collections/_superusers/auth-with-password`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identity: email, password }),
})).json();
if (!auth.token) throw new Error('superuser sign in failed');
const H = { authorization: auth.token };
const schema = (await (await fetch(`${PB}/api/collections?perPage=200`, { headers: H })).json()).items;
const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));

const known = new Set(); // "collectionId:id" present on this server
const deferred = [];     // { col, id, field, value }
const dropped = [];

async function exists(colId, id) {
  const key = `${colId}:${id}`;
  if (known.has(key)) return true;
  const r = await fetch(`${PB}/api/collections/${colId}/records/${id}?fields=id`, { headers: H });
  if (r.ok) known.add(key);
  return r.ok;
}

async function send(method, path, body) {
  const r = await fetch(PB + path, { method, headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}

for (const name of manifest.order) {
  const col = schema.find((c) => c.name === name);
  if (!col || !existsSync(join(dir, `${name}.json`))) continue;
  const rows = JSON.parse(await readFile(join(dir, `${name}.json`), 'utf8'));
  const fields = col.fields.filter((f) => !f.system && f.type !== 'autodate' && f.type !== 'password' && f.name !== 'id');
  let created = 0, updated = 0, skipped = 0, failed = 0;

  await pool(rows, CONCURRENCY, async (rec) => {
    const fileFields = col.fields.filter((f) => f.type === 'file' && rec[f.name] && rec[f.name].length);
    const fileDir = join(dir, 'files', name, rec.id);
    async function sendFiles(only) {
      if (!fileFields.length || !existsSync(fileDir)) return;
      const form = new FormData();
      const present = new Set(await readdir(fileDir));
      for (const f of fileFields.filter((x) => !only || only.includes(x.name))) {
        for (const fname of [rec[f.name]].flat()) {
          if (!present.has(fname)) continue;
          form.append(f.name, new Blob([await readFile(join(fileDir, fname))]), fname);
        }
      }
      const up = await fetch(`${PB}/api/collections/${col.id}/records/${rec.id}`, { method: 'PATCH', headers: H, body: form });
      if (!up.ok) console.warn(`  file ${name}/${rec.id}: ${up.status} ${(await up.text()).slice(0, 200)}`);
    }
    if (ADD_ONLY && await exists(col.id, rec.id)) {
      // A run cut off mid-upload leaves records without their files: send only the empty ones.
      if (fileFields.length) {
        const here = await (await fetch(`${PB}/api/collections/${col.id}/records/${rec.id}?fields=${fileFields.map((f) => f.name).join(',')}`, { headers: H })).json();
        const empty = fileFields.filter((f) => ![here[f.name]].flat().filter(Boolean).length).map((f) => f.name);
        if (empty.length) { await sendFiles(empty); console.log(`  ${name}/${rec.id}: missing file sent`); }
      }
      skipped++; return;
    }
    const body = { id: rec.id };
    const later = [];
    for (const f of fields) {
      if (f.type === 'file' || !(f.name in rec)) continue;
      if (f.type === 'relation') {
        const ids = [rec[f.name]].flat().filter(Boolean);
        const ready = [];
        for (const id of ids) if (await exists(f.collectionId, id)) ready.push(id);
        if (ready.length < ids.length) later.push({ col: col.id, name, id: rec.id, field: f.name, value: rec[f.name], target: f.collectionId });
        body[f.name] = Array.isArray(rec[f.name]) ? ready : (ready[0] || '');
      } else body[f.name] = rec[f.name];
    }
    if (col.type === 'auth') {
      const pw = randomBytes(24).toString('base64url');
      Object.assign(body, { password: pw, passwordConfirm: pw, email: rec.email, emailVisibility: rec.emailVisibility, verified: rec.verified });
    }
    let r = await send('POST', `/api/collections/${col.id}/records`, body);
    if (r.ok) { created++; (added[name] ||= []).push(rec.id); }
    else if (!ADD_ONLY && await exists(col.id, rec.id)) {
      delete body.id; delete body.password; delete body.passwordConfirm;
      r = await send('PATCH', `/api/collections/${col.id}/records/${rec.id}`, body);
      if (r.ok) updated++;
    }
    if (!r.ok) { failed++; console.warn(`  ${name}/${rec.id}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return; }
    known.add(`${col.id}:${rec.id}`);
    deferred.push(...later);

    // Files, uploaded with their original names.
    await sendFiles();
  });
  console.log(`${name}: ${created} created, ${updated} updated${skipped ? `, ${skipped} already here (left as is)` : ''}${failed ? `, ${failed} FAILED` : ''}`);
}

// Second pass: relations whose targets now exist.
for (const d of deferred) {
  const ids = [d.value].flat().filter(Boolean);
  const ready = [];
  for (const id of ids) if (await exists(d.target, id)) ready.push(id); else dropped.push(`${d.name}/${d.id}.${d.field} -> ${id}`);
  if (!ready.length) continue;
  const r = await send('PATCH', `/api/collections/${d.col}/records/${d.id}`, { [d.field]: Array.isArray(d.value) ? ready : ready[0] });
  if (!r.ok) console.warn(`  relation ${d.name}/${d.id}.${d.field}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
}
console.log(`relations: ${deferred.length} set in a second pass, ${dropped.length} dropped (target not on this server)`);
for (const x of dropped.slice(0, 20)) console.log(`  dropped ${x}`);
if (ADD_ONLY) await writeFile(join(dir, 'added.json'), JSON.stringify(added));
