// Firm exit: exports and purges (launch checklist blocker 8, DPDP erasure).
//
//  - Exports (data_exports): a zip of one matter or the whole firm, built here
//    one document at a time into a temp file, then stored on the record (S3
//    through PocketBase storage). The app hands out downloads and audits them.
//    A matter export is checked against the requester's access again here;
//    a firm export by an admin leaves out matters the admin is walled from
//    (their ids are listed in the manifest). An offboarding export (started by
//    the platform owner) holds everything and is emailed to the firm's admins
//    and billing contact with a one-time-token link, because they are signed out.
//  - Matter purge: 30 days after a soft delete (lib/os/data-exit.ts), unless on
//    legal hold. Every record that belongs to the matter is deleted (PocketBase
//    deletes their files from storage), records owned by a person that only
//    point at it (emails, calendar events, leads, knowledge cards) are
//    unlinked, Nyaya Setu's browser profile for the matter is erased, and a
//    tombstone keeps ids, who, when, counts and the removed audit hashes.
//  - Firm purge: after the offboarding grace period. Every matter as above,
//    then every firm and personal record and the people themselves. The firm
//    record stays, stripped, so its billing records (kept for tax) resolve.
//
// Everything takes its PocketBase client and side effects as `deps`, so the
// cascade can be tested against an in-memory fake (engine/__tests__/exit.test.ts).
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ZipWriter, fileSink, safeName, type ZipSink } from '../zip.js';
import { matterText, terms } from '../country.js';

export interface ExitDeps {
  pb: any;
  /** A stored file's bytes, or null when storage no longer has it. */
  fileBytes(collection: string, recordId: string, filename: string): Promise<Buffer | null>;
  docx(md: string, meta: { title: string; matter: string; cites: { id: string; label: string; quote: string; verified: boolean }[] }): Promise<Buffer>;
  audit(e: { firm: string; matter?: string; type: string; summary: string; actorType?: 'system' | 'user'; actorLabel?: string; actor?: string; detail?: Record<string, unknown>; resourceType?: string; resourceId?: string }): Promise<unknown>;
  /** Erase Nyaya Setu's browser profile for a matter or a person (best effort). */
  forgetBrowser?(owner: { matter?: string; user?: string; firm: string }): Promise<void>;
  mail?(to: { address: string; name?: string }, subject: string, text: string, html: string): Promise<string>;
  /** Store the finished zip on the export record. */
  upload?(exportId: string, path: string, filename: string): Promise<void>;
  appUrl?: string;
  now?: () => Date;
}

/** Every collection that holds a matter's data, children before parents. `files`: their file fields. */
export const MATTER_DELETE: { name: string; files?: string[] }[] = [
  // India pilot: Nyaya Setu's calls to the client (transcript and every recording),
  // and conversations recorded or filed here (transcript and audio pieces).
  // Both before sources: a conversation points at its transcript source.
  { name: 'client_calls', files: ['audio'] },
  { name: 'conversations', files: ['files'] },
  // Round 2: the case journey and the advocate's notes (with their attachments);
  // notes before hearing_notes and deadlines, which they point at.
  { name: 'matter_events' },
  { name: 'matter_notes', files: ['files'] },
  { name: 'outbox' },
  { name: 'evidence' },
  { name: 'approvals' },
  { name: 'issues' },
  { name: 'work_products', files: ['file'] },
  { name: 'plan_steps' },
  { name: 'plans' },
  { name: 'source_texts' },
  { name: 'sources', files: ['file'] },
  { name: 'hearing_notes' },
  { name: 'deadlines' },
  { name: 'messages' },
  { name: 'tasks' },
  { name: 'proposals' },
  { name: 'lisa_jobs' },
  { name: 'memories' },
  { name: 'matter_graphs' },
  { name: 'browser_tasks' },
  { name: 'data_exports', files: ['file'] },
];

/** Records a person owns that only point at the matter: the link goes, the record stays. */
export const MATTER_UNLINK: { name: string; fields: string[] }[] = [
  { name: 'inbox_items', fields: ['matter'] },
  { name: 'calendar_events', fields: ['matter', 'suggested_matter'] },
  { name: 'leads', fields: ['converted_matter'] },
  // Knowledge cards are redacted firm knowledge: they stay, without their source matter.
  { name: 'memories', fields: ['source_matter'] },
  // The court's public cause list stays for the firm; it no longer points at the matter.
  { name: 'causelist_items', fields: ['matter'] },
];

/** Firm and personal records removed in a firm purge (after its matters), dependents first. */
export const FIRM_DELETE: { name: string; files?: string[] }[] = [
  { name: 'client_calls', files: ['audio'] },
  { name: 'data_exports', files: ['file'] },
  { name: 'library_documents', files: ['file'] },
  { name: 'clauses' },
  { name: 'playbooks' },
  { name: 'clients' },
  { name: 'compliance_controls' },
  { name: 'firm_intake' },
  { name: 'evaluations' },
  { name: 'invites' },
  { name: 'memories' },
  { name: 'tasks' },
  { name: 'proposals' },
  { name: 'lisa_jobs' },
  { name: 'browser_tasks' },
  { name: 'matter_graphs' },
  { name: 'hearing_notes' },
  { name: 'briefs' },
  { name: 'schedules' },
  { name: 'conversations', files: ['files'] },
  { name: 'causelist_items' },
  { name: 'leads' },
  { name: 'calendar_events' },
  { name: 'inbox_items' },
  { name: 'contacts' },
  { name: 'connector_events' },
  { name: 'connectors' },
  { name: 'phone_callbacks' },
  { name: 'phone_bindings' },
  { name: 'phone_calls' },
];

/** Per-person records with no firm field, removed with each person. */
export const USER_DELETE = ['api_tokens', 'pairing_codes', 'phone_verifications', 'phone_pins'];

/** Kept in a firm purge: billing (tax records) and metered usage. Listed so the choice is explicit. */
export const FIRM_KEEP = ['billing_events', 'billing_invoices', 'billing_payments', 'usage_daily'];

/** People fields that leave in an export. Never password hashes, tokens or second-factor secrets. */
export const PERSON_FIELDS = ['id', 'name', 'email', 'role', 'title', 'initials', 'office', 'timezone', 'disabled', 'created', 'last_seen'];

const ERR = (status: number, message: string) => Object.assign(new Error(message), { status });
const nowOf = (d: ExitDeps) => (d.now ? d.now() : new Date());
const time = (s?: string) => Date.parse(String(s || '').replace(' ', 'T')) || 0;
const by = (pb: any, field: string, value: string) => pb.filter(`${field} = {:v}`, { v: value });

async function all(pb: any, collection: string, filter: string, extra: Record<string, unknown> = {}): Promise<any[]> {
  try { return await pb.collection(collection).getFullList({ filter, batch: 500, ...extra }); } catch (e: any) {
    // A collection this deployment does not have yet (an older schema) holds nothing. Any other error stops the run.
    if (e?.status === 404) return [];
    throw e;
  }
}

async function remove(pb: any, collection: string, id: string) {
  try { await pb.collection(collection).delete(id); } catch (e: any) { if (e?.status !== 404) throw e; }
}

const DROP = new Set(['collectionId', 'collectionName', 'expand', 'lease_until', 'token', 'token_hash', 'ticket_hash', 'ticket_expires', 'code_hash', 'ics_token_hash', 'mail_cursor', 'cache']);

/** Drop record noise and secrets from anything written into an export. */
export function clean(rec: any): any {
  if (Array.isArray(rec)) return rec.map(clean);
  if (!rec || typeof rec !== 'object') return rec;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (DROP.has(k) || /(secret|password|totp|recovery)/i.test(k)) continue;
    out[k] = v && typeof v === 'object' ? clean(v) : v;
  }
  return out;
}

export const person = (u: any) => Object.fromEntries(PERSON_FIELDS.filter((k) => u[k] !== undefined).map((k) => [k, u[k]]));

// ── Purge ────────────────────────────────────────────────────────────────

export interface PurgeResult { matter: string; records: number; files: number; counts: Record<string, number>; tombstone?: string }

/**
 * Remove a deleted matter for good. Refuses a matter on legal hold, and one
 * that is not deleted unless the whole firm is being purged.
 */
export async function purgeMatter(deps: ExitDeps, matterId: string, opts: { firmPurge?: boolean } = {}): Promise<PurgeResult | null> {
  const pb = deps.pb;
  const m = await pb.collection('matters').getOne(matterId).catch(() => null);
  if (!m) return null;
  if (m.legal_hold === true) throw ERR(409, `This ${terms().matter} is on legal hold`);
  if (!opts.firmPurge && m.status !== 'deleted') throw ERR(409, `Only a deleted ${terms().matter} can be purged`);
  const now = nowOf(deps);
  const counts: Record<string, number> = {};
  let files = 0;

  if (deps.forgetBrowser) await deps.forgetBrowser({ matter: m.id, firm: m.firm }).catch(() => {});

  for (const c of MATTER_DELETE) {
    const rows = await all(pb, c.name, by(pb, 'matter', m.id), { fields: ['id', ...(c.files || [])].join(',') });
    for (const r of rows) {
      await remove(pb, c.name, r.id);
      for (const f of c.files || []) if ([r[f]].flat().filter(Boolean).length) files++;
    }
    if (rows.length) counts[c.name] = (counts[c.name] || 0) + rows.length;
  }

  for (const u of MATTER_UNLINK) {
    for (const field of u.fields) {
      const rows = await all(pb, u.name, by(pb, field, m.id));
      for (const r of rows) {
        if (r[field] !== m.id) continue;
        await pb.collection(u.name).update(r.id, unlinkPatch(u.name, r, m.id));
        counts[`${u.name}_unlinked`] = (counts[`${u.name}_unlinked`] || 0) + 1;
      }
    }
  }
  // Emails that only suggested this matter keep no trace of it.
  const suggested = await all(pb, 'inbox_items', pb.filter('firm = {:f} && candidates ~ {:m}', { f: m.firm, m: m.id }));
  for (const r of suggested) {
    if (r.matter === m.id || !Array.isArray(r.candidates) || !r.candidates.some((c: any) => c?.matter === m.id)) continue;
    await pb.collection('inbox_items').update(r.id, unlinkPatch('inbox_items', r, m.id));
  }

  // The matter's audit events go last, so the hashes cover everything written above.
  const events = await all(pb, 'events', by(pb, 'matter', m.id), { fields: 'id,hash', sort: 'created' });
  for (const e of events) await remove(pb, 'events', e.id);
  if (events.length) counts.events = events.length;

  await remove(pb, 'matters', m.id);
  const records = Object.entries(counts).filter(([k]) => !k.endsWith('_unlinked')).reduce((n, [, v]) => n + v, 0) + 1;
  const result: PurgeResult = { matter: m.id, records, files, counts };
  if (opts.firmPurge) return result;

  const stone = await pb.collection('deletion_tombstones').create({
    kind: 'matter', firm: m.firm, target: m.id, requested_by: m.deleted_by || '', requested_at: m.deleted_at || '',
    purged_at: now.toISOString(), counts: { ...counts, records, files }, removed_hashes: events.map((e: any) => e.hash).filter(Boolean),
  });
  result.tombstone = stone.id;
  await deps.audit({
    firm: m.firm, type: 'matter.purged', actorType: 'system', actorLabel: 'Nyaya Setu',
    summary: `A deleted ${terms().matter} was removed for good: ${records} records and ${files} files`,
    resourceType: 'tombstone', resourceId: stone.id, detail: { matter: m.id, records, files },
  });
  return result;
}

/** What changes on a person's record that pointed at a purged matter. */
export function unlinkPatch(collection: string, r: any, matterId: string): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  for (const u of MATTER_UNLINK.filter((x) => x.name === collection)) for (const f of u.fields) if (r[f] === matterId) p[f] = '';
  if (collection === 'inbox_items') {
    if (Array.isArray(r.candidates)) p.candidates = r.candidates.filter((c: any) => c?.matter !== matterId);
    if (r.decision && typeof r.decision === 'object' && r.decision.matter === matterId) p.decision = { ...r.decision, matter: '' };
  }
  if (collection === 'calendar_events' && (r.matter === matterId || r.suggested_matter === matterId)) p.match = null;
  return p;
}

export interface FirmPurgeResult { firm: string; blocked?: string; matters: number; records: number; files: number; people: number; tombstone?: string }

/** Remove a firm's data after offboarding. Waits (does nothing) while any matter is on legal hold. */
export async function purgeFirm(deps: ExitDeps, firmId: string): Promise<FirmPurgeResult> {
  const pb = deps.pb;
  const firm = await pb.collection('firms').getOne(firmId);
  const now = nowOf(deps);
  const matters = await all(pb, 'matters', by(pb, 'firm', firmId), { fields: 'id,legal_hold' });
  const held = matters.filter((m) => m.legal_hold === true);
  if (held.length) {
    const blocked = `Waiting: ${held.length} ${terms().matter}${held.length === 1 ? ' is' : 's are'} on legal hold`;
    await pb.collection('firms').update(firmId, { offboard_note: blocked });
    return { firm: firmId, blocked, matters: 0, records: 0, files: 0, people: 0 };
  }
  let records = 0, files = 0;
  const counts: Record<string, number> = {};
  for (const m of matters) {
    const r = await purgeMatter(deps, m.id, { firmPurge: true });
    if (r) { records += r.records; files += r.files; }
  }
  counts.matters = matters.length;
  for (const c of FIRM_DELETE) {
    const rows = await all(pb, c.name, by(pb, 'firm', firmId), { fields: ['id', ...(c.files || [])].join(',') });
    for (const r of rows) {
      await remove(pb, c.name, r.id);
      for (const f of c.files || []) if ([r[f]].flat().filter(Boolean).length) files++;
    }
    if (rows.length) { counts[c.name] = rows.length; records += rows.length; }
  }
  const people = await all(pb, 'users', by(pb, 'firm', firmId), { fields: 'id' });
  for (const u of people) {
    for (const c of USER_DELETE) {
      const rows = await all(pb, c, by(pb, 'user', u.id), { fields: 'id' });
      for (const r of rows) await remove(pb, c, r.id);
      records += rows.length;
    }
    if (deps.forgetBrowser) await deps.forgetBrowser({ user: u.id, firm: firmId }).catch(() => {});
    await remove(pb, 'users', u.id);
  }
  counts.people = people.length;
  records += people.length;
  // The firm's whole audit chain goes with it; the tombstone is what remains.
  const events = await all(pb, 'events', by(pb, 'firm', firmId), { fields: 'id' });
  for (const e of events) await remove(pb, 'events', e.id);
  counts.events = events.length;
  records += events.length;

  await pb.collection('firms').update(firmId, {
    settings: {}, intake: {}, platform_notes: '', status: 'cancelled', purged_at: now.toISOString(),
    offboard_after: '', offboard_note: '', offboard_export: '',
  });
  const stone = await pb.collection('deletion_tombstones').create({
    kind: 'firm', firm: firmId, target: firmId, requested_by: firm.offboard_by || '', requested_at: firm.offboard_requested_at || '',
    purged_at: now.toISOString(), counts: { ...counts, records, files }, removed_hashes: [],
  });
  console.log(`[exit] firm ${firmId} purged: ${matters.length} matters, ${people.length} people, ${records} records, ${files} files`);
  return { firm: firmId, matters: matters.length, records, files, people: people.length, tombstone: stone.id };
}

// ── Export ───────────────────────────────────────────────────────────────

const day = (d: Date) => d.toISOString().slice(0, 10);
const walledFrom = (u: any, m: any) => !!u && (m.walled_users || []).includes(u.id);

/** The engine's own check of a matter export (the app checked first; access may have changed since). */
export function matterExportRefusal(u: any, m: any): string | null {
  if (!u || !m || u.firm !== m.firm || m.status === 'deleted') return `The ${terms().matter} is no longer available`;
  if (u.disabled) return 'The person who asked can no longer sign in';
  if (walledFrom(u, m)) return `You are screened from this ${terms().matter} by an ethical wall`;
  if (!(m.team || []).includes(u.id)) return `You are no longer on this ${terms().matter} team`;
  if (!['partner', 'admin'].includes(u.role) && m.responsible_partner !== u.id) return `Only a partner or admin on the ${terms().matter} can export it`;
  return null;
}

/** Labels for the footnotes in a work product's Word file: the evidence it cites. */
function citesFor(content: string, evidence: any[], titles: Map<string, string>) {
  const ids = new Set([...String(content || '').matchAll(/\[\[E:([a-z0-9]+)\]\]/g)].map((x) => x[1]));
  return evidence.filter((e) => ids.has(e.id)).map((e) => ({
    id: e.id, label: [titles.get(e.source) || e.citation || 'Source', e.locator].filter(Boolean).join(', '), quote: String(e.quote || ''), verified: !!e.verified,
  }));
}

/** Parties named on the matter: the deal sides, the client and the parties found in its documents. */
export function partiesOf(m: any, sources: any[]): string[] {
  const d = m.deal || {};
  const names = [d.buyer, d.seller, d.target, ...(Array.isArray(d.parties) ? d.parties : []), m.expand?.client?.name, ...sources.flatMap((s) => (Array.isArray(s.parties) ? s.parties : []))];
  return [...new Set(names.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()))];
}

/** One matter into the zip under `base/`. Returns what was written. */
export async function writeMatter(deps: ExitDeps, zip: ZipWriter, base: string, matterId: string): Promise<Record<string, number>> {
  const pb = deps.pb;
  const m = await pb.collection('matters').getOne(matterId, { expand: 'client' });
  const q = by(pb, 'matter', m.id);
  const list = (c: string, extra: Record<string, unknown> = {}) => all(pb, c, q, { sort: 'created', ...extra });
  const [sources, wps, deadlines, tasks, issues, evidence, approvals, hearing, memories, messages, outbox, plans, steps, proposals, events, clientCalls, conversations, notes, journey] = await Promise.all([
    list('sources'), list('work_products'), list('deadlines'), list('tasks'), list('issues'), list('evidence'), list('approvals'),
    list('hearing_notes'), list('memories'), list('messages'), list('outbox'), list('plans'), list('plan_steps'), list('proposals'), list('events'),
    list('client_calls'), list('conversations'), list('matter_notes').catch(() => []), list('matter_events', { sort: 'date' }).catch(() => []),
  ]);
  const ids = new Set<string>([...(m.team || []), ...(m.walled_users || []), m.responsible_partner].filter(Boolean));
  const people = ids.size ? (await all(pb, 'users', by(pb, 'firm', m.firm), { fields: 'id,name,email,role,title' })).filter((u) => ids.has(u.id)) : [];
  const counts: Record<string, number> = { documents: 0, work_products: 0, missing_files: 0 };

  const docs: any[] = [];
  for (const s of sources) {
    const entry: any = { id: s.id, title: s.title, folder: s.folder, kind: s.kind, version: s.version, status: s.status, created: s.created, path: '' };
    if (s.file) {
      const bytes = await deps.fileBytes('sources', s.id, s.file);
      if (bytes) {
        const folder = s.folder ? `${String(s.folder).split('/').map((p: string) => safeName(p, 80)).join('/')}/` : '';
        entry.path = await zip.add(`${base}/documents/${folder}${safeName(s.filename || s.file)}`, bytes, new Date(time(s.created) || Date.now()));
        counts.documents++;
      } else { entry.missing = true; counts.missing_files++; }
    }
    docs.push(entry);
  }

  // Nyaya Setu's calls to the client and recorded conversations: the record, and every recording as it was kept.
  const recordings = async (collection: string, rows: any[], field: string, folder: string, label: (r: any) => string) => {
    const out: any[] = [];
    for (const r of rows) {
      const { [field]: stored, ...rest } = r;
      const entry: any = { ...clean(rest), recordings: [] as string[] };
      for (const f of [stored].flat().filter(Boolean)) {
        const bytes = await deps.fileBytes(collection, r.id, f);
        if (bytes) { entry.recordings.push(await zip.add(`${base}/${folder}/${safeName(`${label(r)} ${f}`, 140)}`, bytes, new Date(time(r.created) || Date.now()))); counts.recordings = (counts.recordings || 0) + 1; }
        else { entry.missing = true; counts.missing_files++; }
      }
      out.push(entry);
    }
    return out;
  };
  const calls = await recordings('client_calls', clientCalls, 'audio', 'client-calls', (r) => `call ${String(r.created || '').slice(0, 10)}`);
  const talks = await recordings('conversations', conversations.filter((c) => c.mode), 'files', 'conversations', (r) => `conversation ${String(r.created || '').slice(0, 10)}`);
  // The advocate's notes: the Markdown in matter.json, every attachment in the zip.
  const advocateNotes = (await recordings('matter_notes', notes, 'files', 'notes', (r) => `note ${String(r.created || '').slice(0, 10)}`))
    .map(({ recordings: files, ...n }: any) => ({ ...n, attachments: files }));

  const titles = new Map<string, string>(sources.map((s) => [s.id, s.title]));
  const products: any[] = [];
  for (const w of wps) {
    const stem = `${base}/work-products/${safeName(`${w.title || w.kind} v${w.version || 1}`, 100)}`;
    const entry: any = { id: w.id, title: w.title, kind: w.kind, status: w.status, version: w.version, author: w.author, created: w.created, updated: w.updated, files: [] };
    if (w.content) {
      entry.files.push(await zip.add(`${stem}.md`, String(w.content)));
      try {
        const bytes = await deps.docx(String(w.content), { title: w.title || 'Work product', matter: `${m.name} (${m.number || m.id})`, cites: citesFor(w.content, evidence, titles) });
        entry.files.push(await zip.add(`${stem}.docx`, bytes));
      } catch (e: any) { entry.docx_error = String(e?.message || e).slice(0, 200); }
    }
    if (w.data && typeof w.data === 'object' && Object.keys(w.data).length) entry.data = clean(w.data);
    if (w.file) {
      const bytes = await deps.fileBytes('work_products', w.id, w.file);
      if (bytes) entry.files.push(await zip.add(`${stem} (file)${(String(w.file).match(/\.[a-z0-9]{1,8}$/i) || [''])[0]}`, bytes));
      else { entry.missing = true; counts.missing_files++; }
    }
    products.push(entry);
    counts.work_products++;
  }

  const { expand, ...matter } = m;
  const body = {
    format: 'councilgpt.matter.v1',
    exported_at: nowOf(deps).toISOString(),
    matter: clean(matter),
    client: expand?.client ? { id: expand.client.id, name: expand.client.name, industry: expand.client.industry } : null,
    parties: partiesOf(m, sources),
    team: people.map(person),
    deadlines: clean(deadlines),
    tasks: clean(tasks),
    issues: clean(issues),
    evidence: clean(evidence),
    notes: { hearing_notes: clean(hearing), memories: clean(memories), advocate_notes: advocateNotes },
    journey: clean(journey),
    approvals: clean(approvals),
    proposals: clean(proposals),
    conversation: clean(messages),
    client_calls: calls,
    recorded_conversations: talks,
    outbox: clean(outbox),
    plans: clean(plans),
    plan_steps: clean(steps),
    audit: clean(events),
    documents: docs,
    work_products: products,
  };
  await zip.add(`${base}/matter.json`, JSON.stringify(body, null, 2));
  for (const [k, v] of Object.entries({ deadlines, tasks, issues, approvals, audit_events: events, client_calls: calls, recorded_conversations: talks })) counts[k] = v.length;
  return counts;
}

const README = (scope: 'matter' | 'firm', firm: string, at: Date, withheld: number) => [
  `Nyaya Setu export: ${firm}`,
  `Made ${at.toISOString().replace('T', ' ').slice(0, 16)} UTC.`,
  '',
  scope === 'firm'
    ? 'firm.json holds the firm settings, people.json the people (no passwords or keys), and library/ the firm library and templates. Each folder in matters/ is one matter.'
    : 'This archive holds one matter.',
  'In each matter folder:',
  '  matter.json: the matter, client, parties, team, deadlines, tasks, issues, evidence, notes, approvals, the conversation with Nyaya Setu and the audit trail.',
  '  documents/: every document as it was uploaded.',
  '  work-products/: each work product as Markdown and as Word, with any stored file.',
  '  client-calls/ and conversations/: the recordings of calls Nyaya Setu made to the client and of conversations recorded for the matter (their transcripts are in matter.json).',
  ...(withheld ? ['', `${withheld} matter(s) were left out because the person who asked is screened from them by an ethical wall. Their ids are in manifest.json.`] : []),
  '',
  'Dates are UTC. Ids match the audit trail.',
].map((line) => matterText(line)).join('\n'); // folder and file names (matters/, matter.json) stay

export interface ExportResult { path: string; filename: string; size: number; counts: Record<string, number>; withheld: string[] }

/** Build an export zip at `path`. Throws (with a reason for the requester) when access no longer holds. */
export async function buildExport(deps: ExitDeps, exp: any, sink: ZipSink, path: string, progress?: (pct: number, note: string) => Promise<void>): Promise<ExportResult> {
  const pb = deps.pb;
  const now = nowOf(deps);
  const firm = await pb.collection('firms').getOne(exp.firm);
  const requester = exp.requested_by ? await pb.collection('users').getOne(exp.requested_by).catch(() => null) : null;
  const offboarding = exp.purpose === 'offboarding';
  const withheld: string[] = [];
  let skippedDeleted = 0;
  let ids: string[] = [];
  let label = firm.name;

  if (exp.scope === 'matter') {
    const m = await pb.collection('matters').getOne(exp.matter).catch(() => null);
    const refusal = offboarding ? (m ? null : `The ${terms().matter} is no longer available`) : matterExportRefusal(requester, m);
    if (refusal) throw ERR(403, refusal);
    ids = [m.id];
    label = `${m.number || ''} ${m.name}`.trim();
  } else {
    if (!offboarding && (!requester || requester.firm !== exp.firm || requester.role !== 'admin' || requester.disabled)) throw ERR(403, 'Only a firm admin can export the firm');
    // Deleted matters are on their way out (a firm admin chose to erase them): they are not exported.
    const matters = await all(pb, 'matters', by(pb, 'firm', exp.firm), { fields: 'id,status,walled_users', sort: 'created' });
    for (const m of matters) {
      if (m.status === 'deleted') { skippedDeleted++; continue; }
      (!offboarding && walledFrom(requester, m) ? withheld : ids).push(m.id);
    }
  }

  const zip = new ZipWriter(sink);
  const root = safeName(`${exp.scope === 'firm' ? firm.name : label} export ${day(now)}`, 100);
  const totals: Record<string, number> = { matters: 0 };
  const bump = (c: Record<string, number>) => { for (const [k, v] of Object.entries(c)) totals[k] = (totals[k] || 0) + v; };

  if (exp.scope === 'matter') {
    bump(await writeMatter(deps, zip, root, ids[0]));
    totals.matters = 1;
  } else {
    for (let i = 0; i < ids.length; i++) {
      const m = await pb.collection('matters').getOne(ids[i], { fields: 'id,name,number' });
      bump(await writeMatter(deps, zip, `${root}/matters/${safeName(`${m.number || ''} ${m.name}`.trim(), 90)}`, m.id));
      totals.matters++;
      if (progress) await progress(Math.round(((i + 1) / Math.max(1, ids.length)) * 85), `${i + 1} of ${ids.length} ${terms().matters}`);
    }
    await writeFirm(deps, zip, root, firm, totals);
  }

  const manifest = {
    format: 'councilgpt.export.v1', scope: exp.scope, purpose: exp.purpose, export_id: exp.id,
    firm: { id: firm.id, name: firm.name, region: firm.region },
    requested_by: requester ? { id: requester.id, name: requester.name } : null,
    made_at: now.toISOString(), counts: totals, withheld_matters: withheld, deleted_matters_left_out: skippedDeleted,
  };
  await zip.add(`${root}/manifest.json`, JSON.stringify(manifest, null, 2));
  await zip.add(`${root}/README.txt`, README(exp.scope, exp.scope === 'firm' ? firm.name : label, now, withheld.length));
  const size = await zip.finish();
  return { path, filename: `${root}.zip`, size, counts: totals, withheld };
}

/** Firm-level records for a firm export. */
async function writeFirm(deps: ExitDeps, zip: ZipWriter, root: string, firm: any, totals: Record<string, number>) {
  const pb = deps.pb;
  const q = by(pb, 'firm', firm.id);
  const people = await all(pb, 'users', q, { sort: 'name' });
  const firmJson = {
    id: firm.id, name: firm.name, slug: firm.slug, region: firm.region, status: firm.status, plan: firm.plan, seats: firm.seats, created: firm.created,
    settings: clean(firm.settings || {}), intake: clean(firm.intake || {}),
  };
  await zip.add(`${root}/firm.json`, JSON.stringify(firmJson, null, 2));
  await zip.add(`${root}/people.json`, JSON.stringify(people.map(person), null, 2));
  totals.people = people.length;
  for (const c of ['clients', 'playbooks', 'clauses', 'compliance_controls', 'firm_intake', 'evaluations']) {
    const rows = await all(pb, c, q, { sort: 'created' });
    await zip.add(`${root}/${c.replace(/_/g, '-')}.json`, JSON.stringify(clean(rows), null, 2));
    totals[c] = rows.length;
  }
  const memories = (await all(pb, 'memories', q, { sort: 'created' })).filter((x) => !x.matter);
  await zip.add(`${root}/firm-memories.json`, JSON.stringify(clean(memories), null, 2));
  const events = (await all(pb, 'events', q, { sort: 'created' })).filter((x) => !x.matter);
  await zip.add(`${root}/firm-audit.json`, JSON.stringify(clean(events), null, 2));
  totals.firm_audit_events = events.length;

  const lib = await all(pb, 'library_documents', q, { sort: 'created' });
  const meta: any[] = [];
  for (const d of lib) {
    const { text, ...rest } = d;
    const entry: any = { ...clean(rest), path: '' };
    if (d.file) {
      const bytes = await deps.fileBytes('library_documents', d.id, d.file);
      if (bytes) entry.path = await zip.add(`${root}/library/${d.kind === 'template' ? 'templates/' : ''}${safeName(d.filename || d.file)}`, bytes);
      else entry.missing = true;
    }
    meta.push(entry);
  }
  await zip.add(`${root}/library/library.json`, JSON.stringify(meta, null, 2));
  totals.library_documents = lib.length;
}

// ── Running exports and the purge clock ──────────────────────────────────

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Build, store and announce one claimed export. Never throws; a failure is written on the record. */
export async function runExport(deps: ExitDeps, exp: any): Promise<void> {
  const pb = deps.pb;
  const dir = await mkdtemp(join(tmpdir(), 'cgpt-export-'));
  const path = join(dir, 'export.zip');
  const lease = () => new Date(nowOf(deps).getTime() + 10 * 60_000).toISOString();
  try {
    await pb.collection('data_exports').update(exp.id, { status: 'running', progress: 1, note: 'Collecting records', error: '' });
    const res = await buildExport(deps, exp, await fileSink(path), path, async (pct, note) => {
      await pb.collection('data_exports').update(exp.id, { progress: pct, note, lease_until: lease() }).catch(() => {});
    });
    await pb.collection('data_exports').update(exp.id, { progress: 90, note: 'Saving the file', lease_until: lease() });
    if (deps.upload) await deps.upload(exp.id, path, res.filename);
    const days = exp.scope === 'firm' ? 7 : 2;
    const expires = new Date(nowOf(deps).getTime() + days * 86400_000);
    const token = exp.purpose === 'offboarding' ? randomBytes(32).toString('base64url') : '';
    await pb.collection('data_exports').update(exp.id, {
      status: 'ready', progress: 100, note: '', filename: res.filename, size: res.size, counts: res.counts, withheld: res.withheld,
      expires: expires.toISOString(), lease_until: '', ...(token ? { token_hash: sha(token) } : {}),
    });
    await deps.audit({
      firm: exp.firm, matter: exp.scope === 'matter' ? exp.matter : undefined, type: 'data.export_ready', actorType: 'system', actorLabel: 'Nyaya Setu',
      summary: `${exp.scope === 'firm' ? 'Firm' : terms().Matter} export ready: ${res.counts.matters || 0} ${terms().matter}(s), ${res.counts.documents || 0} documents${res.withheld.length ? `, ${res.withheld.length} withheld by ethical walls` : ''}`,
      resourceType: 'data_export', resourceId: exp.id, detail: { size: res.size, expires: expires.toISOString(), purpose: exp.purpose },
    });
    await announce(deps, exp, expires, token).catch(() => {});
  } catch (e: any) {
    const msg = String(e?.message || e).slice(0, 500);
    console.warn('[exit] export failed:', exp.id, msg.slice(0, 200));
    await pb.collection('data_exports').update(exp.id, { status: 'failed', error: e?.status === 403 ? msg : 'The export could not be built. Try again, or contact CouncilGPT.', note: '', lease_until: '' }).catch(() => {});
    await deps.audit({ firm: exp.firm, matter: exp.scope === 'matter' ? exp.matter : undefined, type: 'data.export_failed', actorType: 'system', actorLabel: 'Nyaya Setu', summary: `Export failed: ${msg.slice(0, 200)}`, resourceType: 'data_export', resourceId: exp.id }).catch(() => {});
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Tell people the export is ready. A normal export links to Nyaya Setu (sign in to download); an offboarding export carries its own link. */
async function announce(deps: ExitDeps, exp: any, expires: Date, token: string) {
  if (!deps.mail) return;
  const pb = deps.pb;
  const base = (deps.appUrl || '').replace(/\/+$/, '');
  const until = expires.toUTCString().slice(5, 16);
  const html = (title: string, lines: string[], href: string, cta: string) => `<!doctype html><html><body style="font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#1d1d1f;max-width:620px;margin:0 auto;padding:24px 16px"><h1 style="font:600 20px/1.3 Georgia,serif;margin:0 0 16px">${esc(title)}</h1>${lines.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}<p style="margin:16px 0"><a href="${esc(href)}" style="color:#1f4fd8">${esc(cta)}</a></p></body></html>`;
  if (exp.purpose === 'offboarding') {
    const firm = await pb.collection('firms').getOne(exp.firm);
    const admins = (await all(pb, 'users', by(pb, 'firm', exp.firm), { fields: 'id,name,email,role' })).filter((u) => u.role === 'admin' && u.email);
    const to = new Map<string, string>(admins.map((u) => [String(u.email).toLowerCase(), u.name]));
    if (firm.billing_email) to.set(String(firm.billing_email).toLowerCase(), to.get(String(firm.billing_email).toLowerCase()) || '');
    const link = `${base}/api/os/data/exports/${exp.id}/download?t=${token}`;
    const lines = [`Your firm's data from CouncilGPT is ready to download. The link works until ${until}.`, 'Keep the file safe: it holds client documents.', firm.offboard_after ? `After ${new Date(time(firm.offboard_after)).toUTCString().slice(5, 16)} your firm's data is deleted from CouncilGPT.` : ''].filter(Boolean);
    for (const [address, name] of to) await deps.mail({ address, name }, `${firm.name}: your Nyaya Setu data`, `${lines.join('\n')}\n\n${link}`, html(`${firm.name}: your data`, lines, link, 'Download the export'));
    return;
  }
  const u = exp.requested_by ? await pb.collection('users').getOne(exp.requested_by, { fields: 'id,name,email' }).catch(() => null) : null;
  if (!u?.email) return;
  const where = exp.scope === 'matter' ? `${base}/matters/${exp.matter}` : `${base}/admin#data`;
  const lines = [`Your ${exp.scope === 'firm' ? 'firm' : 'matter'} export is ready. Sign in to Nyaya Setu to download it by ${until}.`];
  await deps.mail({ address: u.email, name: u.name }, 'Your Nyaya Setu export is ready', `${lines.join('\n')}\n\n${where}`, html('Your export is ready', lines, where, 'Open Nyaya Setu'));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Expired exports lose their file; the record stays as history. */
export async function expireExports(deps: ExitDeps): Promise<number> {
  const pb = deps.pb;
  const now = nowOf(deps).getTime();
  const rows = await all(pb, 'data_exports', 'status = "ready"', { fields: 'id,firm,matter,scope,expires' });
  let n = 0;
  for (const r of rows) {
    if (!time(r.expires) || time(r.expires) > now) continue;
    await pb.collection('data_exports').update(r.id, { status: 'expired', file: null, token_hash: '', ticket_hash: '', ticket_expires: '' });
    n++;
  }
  return n;
}

/** The purge clock: deleted matters past their 30 days, and firms past their offboarding date. */
export async function purgeDue(deps: ExitDeps): Promise<{ matters: number; firms: number; held: number }> {
  const pb = deps.pb;
  const now = nowOf(deps).getTime();
  const out = { matters: 0, firms: 0, held: 0 };
  const deleted = await all(pb, 'matters', 'status = "deleted"', { fields: 'id,firm,status,purge_after,legal_hold' });
  for (const m of deleted) {
    if (m.status !== 'deleted' || !time(m.purge_after) || time(m.purge_after) > now) continue;
    if (m.legal_hold === true) { out.held++; continue; }
    try { if (await purgeMatter(deps, m.id)) out.matters++; } catch (e: any) { console.warn('[exit] matter purge failed:', m.id, String(e?.message || e).slice(0, 200)); }
  }
  const firms = await all(pb, 'firms', 'offboard_after != ""', { fields: 'id,offboard_after,offboard_export,purged_at,status' });
  for (const f of firms) {
    if (f.purged_at || !time(f.offboard_after) || time(f.offboard_after) > now) continue;
    if (f.status !== 'suspended' && f.status !== 'cancelled') continue;
    if (f.offboard_export) {
      const exp = await pb.collection('data_exports').getOne(f.offboard_export).catch(() => null);
      if (exp && (exp.status === 'queued' || exp.status === 'running')) continue;
      if (exp && exp.status === 'failed') { await pb.collection('firms').update(f.id, { offboard_note: 'Waiting: the export failed. Start it again before the purge.' }); continue; }
    }
    try { const r = await purgeFirm(deps, f.id); if (!r.blocked) out.firms++; else out.held++; } catch (e: any) { console.warn('[exit] firm purge failed:', f.id, String(e?.message || e).slice(0, 200)); }
  }
  return out;
}

/** Production wiring: the engine's PocketBase client, file downloads, Word rendering, mail and the browser. */
export async function engineDeps(): Promise<ExitDeps> {
  const [{ db }, { audit }, { markdownToDocx }, { sendMail, appUrl }, browse] = await Promise.all([
    import('../pb.js'), import('../audit.js'), import('../docx.js'), import('./notify.js'), import('../browse.js'),
  ]);
  const pb = await db();
  return {
    pb,
    async fileBytes(collection, recordId, filename) {
      const token = await pb.files.getToken();
      const url = pb.files.getURL({ id: recordId, collectionName: collection } as any, filename, { token });
      const res = await fetch(url, { signal: AbortSignal.timeout(5 * 60_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`file download failed (${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    },
    docx: markdownToDocx,
    audit: (e) => audit(e as any),
    forgetBrowser: browse.browserEnabled()
      ? async (o) => { await browse.forgetBrowser({ matter: o.matter || '', user: { id: o.user || '' }, firm: o.firm }); }
      : undefined,
    mail: sendMail,
    async upload(exportId, path, filename) {
      const fd = new FormData();
      fd.append('file', await openAsBlob(path, { type: 'application/zip' }), filename);
      await pb.collection('data_exports').update(exportId, fd);
    },
    appUrl: appUrl(),
  };
}
