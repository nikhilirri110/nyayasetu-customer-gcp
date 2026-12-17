// Nyaya Setu: copy one firm's cases from the shared India site into its
// private instance. Two phases, so neither side ever sees the other's network:
//
//   export  read the shared site (GET only, plus the superuser sign-in and a
//           file token) and write records and files to a folder
//   import  read that folder and create the records in the instance
//
//   npx tsx scripts/ns-import-shared.ts export --firm <id> --out /data [--dry-run]
//     env SOURCE_PB_URL, SOURCE_PB_EMAIL, SOURCE_PB_PASSWORD
//   npx tsx scripts/ns-import-shared.ts import --in /data --admin-email <email>
//     env TARGET_PB_URL, TARGET_PB_EMAIL, TARGET_PB_PASSWORD
//
// Copied: the firm's people (as deactivated accounts: they cannot sign in and
// get nothing), clients, contacts, cases and their documents with files,
// issues, deadlines and hearings, tasks, journey, notes, hearing notes, cause
// list items, work product, memories, the firm library and proposals. Not
// copied: chat history, audit history, plans and steps (they would start
// running), mail and calendar connections, synced mail, recordings, devices,
// sign-in codes and tokens. Every link is remapped to the new ids; the
// instance admin joins every case's team. ns_import_map remembers what was
// copied, so a second run creates nothing new.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export interface Field { name: string; type: string; collection?: string; multi?: boolean }
export interface Coll { name: string; type: string; fields: Field[] }
export interface SourcePb {
  collections(): Promise<Coll[]>;
  list(c: string, filter: { firm?: string; matters?: string[]; byId?: string }): Promise<any[]>;
  file(c: string, rec: any, name: string): Promise<Buffer>;
}
export interface TargetPb {
  collections(): Promise<Coll[]>;
  firmId(): Promise<string>;
  adminId(email: string): Promise<string>;
  mapped(c: string, sourceId: string): Promise<string>;
  remember(c: string, sourceId: string, targetId: string): Promise<void>;
  findUserByEmail(email: string): Promise<string>;
  create(c: string, data: Record<string, unknown>, files?: { field: string; name: string; data: Buffer }[]): Promise<string>;
  update(c: string, id: string, data: Record<string, unknown>): Promise<void>;
  audit(summary: string): Promise<void>;
}

/** What is copied, in dependency order. Collections the source lacks are skipped. */
export const INCLUDE = ['users', 'clients', 'contacts', 'matters', 'sources', 'issues', 'deadlines', 'tasks', 'matter_events', 'matter_notes', 'hearing_notes', 'causelist_items', 'work_products', 'memories', 'library_documents', 'clauses', 'playbooks', 'proposals'];
/** Never copied, whatever the collection (secrets and sign-in state). */
const DROP_FIELDS = new Set(['id', 'created', 'updated', 'password', 'passwordConfirm', 'tokenKey', 'totp_secret', 'totp_pending', 'totp_enabled', 'totp_last_step', 'recovery_hashes', 'platform_admin', 'suspended_with_firm', 'phone_pin_hash', 'ics_token_hash', 'push_token']);

export interface Dump {
  firm: string;
  colls: Coll[];
  records: Record<string, any[]>;
  /** key "<collection>/<id>/<file>" */
  blobs?: Map<string, Buffer>;
}

const fileFields = (c: Coll) => c.fields.filter((f) => f.type === 'file');
const relFields = (c: Coll) => c.fields.filter((f) => f.type === 'relation');
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);

export async function exportFirm(src: SourcePb, firm: string, sink?: (key: string, data: Buffer) => Promise<void>, opts: { dryRun?: boolean } = {}): Promise<Dump> {
  const all = await src.collections();
  const byName = new Map(all.map((c) => [c.name, c]));
  const colls = INCLUDE.map((n) => byName.get(n)).filter((c): c is Coll => !!c);
  const dump: Dump = { firm, colls, records: {}, blobs: sink ? undefined : new Map() };
  let matterIds: string[] = [];
  for (const c of colls) {
    const rels = relFields(c);
    let rows: any[] = [];
    if (rels.some((f) => f.name === 'firm' && f.collection === 'firms')) rows = await src.list(c.name, { firm });
    else if (rels.some((f) => f.name === 'matter' && f.collection === 'matters') && matterIds.length) rows = await src.list(c.name, { matters: matterIds });
    if (c.name === 'matters') matterIds = rows.map((r) => r.id);
    dump.records[c.name] = rows;
    if (opts.dryRun) continue;
    for (const r of rows) {
      for (const f of fileFields(c)) {
        for (const name of asList(r[f.name])) {
          const data = await src.file(c.name, r, name);
          const key = `${c.name}/${r.id}/${name}`;
          if (sink) await sink(key, data); else dump.blobs!.set(key, data);
        }
      }
    }
  }
  return dump;
}

export interface Report { counts: Record<string, { source: number; copied: number }>; files: number; skipped: string[] }

export async function importFirm(tgt: TargetPb, dump: Dump, opts: { adminEmail: string; load?: (key: string) => Promise<Buffer> }): Promise<Report> {
  const load = opts.load || (async (k: string) => dump.blobs!.get(k)!);
  const targetColls = new Map((await tgt.collections()).map((c) => [c.name, c]));
  const firmT = await tgt.firmId();
  const adminT = await tgt.adminId(opts.adminEmail);
  const report: Report = { counts: {}, files: 0, skipped: [] };
  const idMap = async (coll: string, id: string): Promise<string> => {
    if (coll === 'firms') return id === dump.firm ? firmT : '';
    return tgt.mapped(coll, id);
  };
  const created: { coll: Coll; source: any; target: string }[] = [];

  const relValue = async (f: Field, v: unknown) => {
    const ids: string[] = [];
    for (const id of asList(v)) { const t = await idMap(f.collection || '', id); if (t) ids.push(t); }
    return f.multi ? ids : ids[0] || '';
  };

  for (const c of dump.colls) {
    const tc = targetColls.get(c.name);
    if (!tc) { report.skipped.push(c.name); continue; }
    const targetFields = new Set(tc.fields.map((f) => f.name));
    const rows = dump.records[c.name] || [];
    report.counts[c.name] = { source: rows.length, copied: 0 };
    for (const r of rows) {
      if (await tgt.mapped(c.name, r.id)) continue;
      if (c.name === 'users') {
        const existing = await tgt.findUserByEmail(String(r.email || ''));
        if (existing) { await tgt.remember(c.name, r.id, existing); continue; }
      }
      const data: Record<string, unknown> = {};
      for (const f of c.fields) {
        if (DROP_FIELDS.has(f.name) || !targetFields.has(f.name) || f.type === 'file' || f.type === 'autodate') continue;
        data[f.name] = f.type === 'relation' ? await relValue(f, r[f.name]) : r[f.name];
      }
      if (c.name === 'users') {
        const pw = randomBytes(24).toString('base64url');
        Object.assign(data, { password: pw, passwordConfirm: pw, disabled: true, verified: true, emailVisibility: r.emailVisibility ?? false });
      }
      if (c.name === 'matters' && adminT) data.team = Array.from(new Set([...(asList(data.team)), adminT]));
      const files: { field: string; name: string; data: Buffer }[] = [];
      for (const f of fileFields(c)) {
        if (!targetFields.has(f.name)) continue;
        for (const name of asList(r[f.name])) { files.push({ field: f.name, name, data: await load(`${c.name}/${r.id}/${name}`) }); report.files++; }
      }
      const id = await tgt.create(c.name, data, files);
      await tgt.remember(c.name, r.id, id);
      created.push({ coll: c, source: r, target: id });
      report.counts[c.name].copied++;
    }
  }

  // Second pass, over every copied record (this run's and any earlier,
  // interrupted run's): links to records that were copied after the record itself.
  for (const coll of dump.colls) {
    if (!targetColls.has(coll.name)) continue;
    const rels = relFields(coll).filter((f) => !DROP_FIELDS.has(f.name));
    if (!rels.length) continue;
    for (const source of dump.records[coll.name] || []) {
      const target = await tgt.mapped(coll.name, source.id);
      if (!target) continue;
      const patch: Record<string, unknown> = {};
      for (const f of rels) {
        const want = asList(source[f.name]).length;
        if (!want) continue;
        const now = await relValue(f, source[f.name]);
        if (asList(now).length === want) patch[f.name] = coll.name === 'matters' && f.name === 'team' && adminT ? Array.from(new Set([...asList(now), adminT])) : now;
      }
      if (Object.keys(patch).length) await tgt.update(coll.name, target, patch);
    }
  }

  const cases = report.counts.matters?.copied || 0;
  const docs = report.counts.sources?.copied || 0;
  if (created.length) await tgt.audit(`Copied from the shared India site on ${new Date().toISOString().slice(0, 10)}: ${cases} cases, ${docs} documents, ${report.files} files`);
  return report;
}

// ---------------------------------------------------------------- HTTP side

async function signIn(base: string, email: string, password: string): Promise<string> {
  const r = await fetch(`${base}/api/collections/_superusers/auth-with-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identity: email, password }) });
  const j: any = await r.json();
  if (!j.token) throw new Error(`superuser sign-in failed at ${base}`);
  return j.token;
}

function toColl(c: any, names: Map<string, string>): Coll {
  return {
    name: c.name, type: c.type,
    fields: (c.fields || []).map((f: any) => ({ name: f.name, type: f.type, collection: f.collectionId ? names.get(f.collectionId) : undefined, multi: f.type === 'relation' ? (f.maxSelect || 1) > 1 : undefined })),
  };
}

async function getJson(base: string, token: string, path: string) {
  const r = await fetch(`${base}${path}`, { headers: { Authorization: token } });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

async function collectionsOf(base: string, token: string): Promise<Coll[]> {
  const j: any = await getJson(base, token, '/api/collections?perPage=500');
  const items = j.items || j;
  const names = new Map<string, string>(items.map((c: any) => [c.id, c.name]));
  return items.map((c: any) => toColl(c, names));
}

export async function httpSource(base: string, email: string, password: string): Promise<SourcePb> {
  const token = await signIn(base, email, password);
  let fileToken = '';
  let fileTokenAt = 0;
  const all = async (c: string, filter: string) => {
    const out: any[] = [];
    for (let page = 1; ; page++) {
      const j: any = await getJson(base, token, `/api/collections/${c}/records?perPage=200&page=${page}&skipTotal=1&filter=${encodeURIComponent(filter)}`);
      out.push(...j.items);
      if (j.items.length < 200) return out;
    }
  };
  return {
    collections: () => collectionsOf(base, token),
    async list(c, f) {
      const q = (s: string) => `"${s.replace(/[^A-Za-z0-9]/g, '')}"`;
      if (f.byId) return all(c, `id = ${q(f.byId)}`);
      if (f.firm) return all(c, `firm = ${q(f.firm)}`);
      const out: any[] = [];
      // PocketBase refuses filters over ~3500 characters: 50 ids at a time.
      for (let i = 0; i < (f.matters || []).length; i += 50) out.push(...await all(c, f.matters!.slice(i, i + 50).map((m) => `matter = ${q(m)}`).join(' || ')));
      return out;
    },
    async file(c, rec, name) {
      if (!fileToken || Date.now() - fileTokenAt > 60_000) {
        const r = await fetch(`${base}/api/files/token`, { method: 'POST', headers: { Authorization: token } });
        fileToken = ((await r.json()) as any).token || '';
        fileTokenAt = Date.now();
      }
      const r = await fetch(`${base}/api/files/${rec.collectionId || c}/${rec.id}/${encodeURIComponent(name)}?token=${fileToken}`);
      if (!r.ok) throw new Error(`file ${c}/${rec.id}/${name}: ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
  };
}

export async function httpTarget(base: string, email: string, password: string): Promise<TargetPb> {
  const token = await signIn(base, email, password);
  const h = { Authorization: token };
  const first = async (c: string, filter: string) => {
    const j: any = await getJson(base, token, `/api/collections/${c}/records?perPage=1&skipTotal=1&filter=${encodeURIComponent(filter)}`);
    return j.items[0];
  };
  const esc = (s: string) => s.replace(/["\\]/g, '');
  const send = async (method: string, path: string, data: Record<string, unknown>, files: { field: string; name: string; data: Buffer }[] = []) => {
    let body: any;
    let headers: Record<string, string> = { ...h };
    if (files.length) {
      body = new FormData();
      for (const [k, v] of Object.entries(data)) {
        if (Array.isArray(v)) { if (!v.length) body.append(k, ''); for (const x of v) body.append(k, typeof x === 'object' ? JSON.stringify(x) : String(x)); }
        else if (v !== null && typeof v === 'object') body.append(k, JSON.stringify(v));
        else if (v !== undefined && v !== null) body.append(k, String(v));
      }
      for (const f of files) body.append(f.field, new Blob([new Uint8Array(f.data)]), f.name);
    } else {
      body = JSON.stringify(data);
      headers = { ...headers, 'Content-Type': 'application/json' };
    }
    const r = await fetch(`${base}${path}`, { method, headers, body });
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 500)}`);
    return r.json() as Promise<any>;
  };
  return {
    collections: () => collectionsOf(base, token),
    firmId: async () => (await first('firms', ''))?.id || '',
    adminId: async (email) => (await first('users', `email = "${esc(email)}"`))?.id || '',
    mapped: async (c, id) => (await first('ns_import_map', `source_collection = "${esc(c)}" && source_id = "${esc(id)}"`))?.target_id || '',
    remember: async (c, id, t) => { await send('POST', '/api/collections/ns_import_map/records', { source_collection: c, source_id: id, target_id: t }); },
    findUserByEmail: async (email) => (email ? (await first('users', `email = "${esc(email)}"`))?.id || '' : ''),
    create: async (c, data, files) => (await send('POST', `/api/collections/${c}/records`, data, files)).id,
    update: async (c, id, data) => { await send('PATCH', `/api/collections/${c}/records/${id}`, data); },
    // The audit trail is a hash chain written by the app and engine: the copy is
    // recorded in the console's history (ns_events) and in ns_import_map instead.
    audit: async (summary) => { console.error(`[import] ${summary}`); },
  };
}

async function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const arg = (k: string) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : ''; };
  if (mode === 'export') {
    const firm = arg('firm'); const out = arg('out'); const dryRun = rest.includes('--dry-run');
    if (!firm || !out) throw new Error('export --firm <id> --out <dir> [--dry-run]');
    const src = await httpSource(process.env.SOURCE_PB_URL!, process.env.SOURCE_PB_EMAIL!, process.env.SOURCE_PB_PASSWORD!);
    await mkdir(join(out, 'files'), { recursive: true });
    let files = 0;
    const dump = await exportFirm(src, firm, async (key, data) => { const p = join(out, 'files', key.replace(/\//g, '__')); await writeFile(p, data); files++; }, { dryRun });
    const counts = Object.fromEntries(Object.entries(dump.records).map(([k, v]) => [k, v.length]));
    if (!dryRun) await writeFile(join(out, 'dump.json'), JSON.stringify({ firm: dump.firm, colls: dump.colls, records: dump.records }));
    console.log(JSON.stringify({ mode, dryRun, counts, files }));
    return;
  }
  if (mode === 'import') {
    const dir = arg('in'); const adminEmail = arg('admin-email');
    if (!dir || !adminEmail || !existsSync(join(dir, 'dump.json'))) throw new Error('import --in <dir with dump.json> --admin-email <email>');
    const dump: Dump = JSON.parse(await readFile(join(dir, 'dump.json'), 'utf8'));
    const tgt = await httpTarget(process.env.TARGET_PB_URL!, process.env.TARGET_PB_EMAIL!, process.env.TARGET_PB_PASSWORD!);
    const report = await importFirm(tgt, dump, { adminEmail, load: (key) => readFile(join(dir, 'files', key.replace(/\//g, '__'))) });
    console.log(JSON.stringify({ mode, ...report }));
    return;
  }
  throw new Error('usage: export|import (see the top of this file)');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(`ns-import-shared: ${e?.message || e}`); process.exit(1); });
}
