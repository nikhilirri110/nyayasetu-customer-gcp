// Import one lawyer's cases (and the colleagues on those cases) from a
// Nyaya Setu v4 PocketBase backup into the LOCAL v5 PocketBase.
//
//   npx tsx scripts/import-legacy.ts --pb-data <unzipped backup dir> --email <lawyer email> [--firm "Firm name"]
//
// - The backup's data.db is opened READ-ONLY; the old system is never started.
// - Only cases the lawyer leads, collaborates on or is a member of are imported.
// - Idempotent: re-running skips what already exists (keyed by legacy ids in meta).
// - Prints counts only — never document or chat content.
// - Text extraction is local; no model is called by this script.
// - Credentials for the imported accounts are written to <pb-data>/../ACCESS.txt
//   (outside the repo), never to stdout.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { db } from '../src/pb.js';
import { assertLocal } from '../src/config.js';
import { audit } from '../src/audit.js';
import { extract, segment, scanUntrusted } from '../src/extract.js';
import { sha256 } from '../src/audit.js';
import { DEFAULT_EXECUTION_POLICY } from '../src/registry.js';

assertLocal();
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const PB_DATA = arg('--pb-data');
const EMAIL = arg('--email').toLowerCase();
const FIRM_NAME = arg('--firm') || '';
if (!PB_DATA || !EMAIL) { console.error('usage: --pb-data <dir> --email <lawyer email> [--firm name]'); process.exit(2); }

const old = new DatabaseSync(join(PB_DATA, 'data.db'), { readOnly: true });
const all = (sql: string, ...p: any[]) => old.prepare(sql).all(...p) as any[];
const one = (sql: string, ...p: any[]) => old.prepare(sql).get(...p) as any;
const coll = (name: string) => one('select id from _collections where name = ?', name).id as string;
const DOCS_COLL = coll('documents');

const lead = one('select * from users where lower(email) = ?', EMAIL);
if (!lead) { console.error('lawyer not found in backup'); process.exit(1); }
const L = lead.id as string;

// ── Scope: the lawyer's cases ─────────────────────────────────────────────
const cases = all(`select * from cases where lawyerId = ? or collaborators like ? or id in (select caseId from case_memberships where userId = ? and status = 'active') order by created`, L, `%${L}%`, L);
const caseIds = cases.map((c) => c.id);
const inCases = `(${caseIds.map(() => '?').join(',')})`;
const parseArr = (s: any) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const memberships = all(`select caseId, userId, role from case_memberships where status = 'active' and caseId in ${inCases}`, ...caseIds);
const teamOf = new Map<string, Set<string>>();
for (const c of cases) teamOf.set(c.id, new Set([c.lawyerId, ...parseArr(c.collaborators)].filter(Boolean)));
for (const m of memberships) teamOf.get(m.caseId)?.add(m.userId);
const peopleIds = new Set<string>([L]);
for (const s of teamOf.values()) s.forEach((u) => peopleIds.add(u));
const people = [...peopleIds].map((id) => one('select id, email, name, lastName, userType, jobTitle, company, country from users where id = ?', id)).filter(Boolean);

const pb = await db();
const created = { users: 0, clients: 0, matters: 0, sources: 0, texts: 0, messages: 0, skippedNoFile: 0, noText: 0 };

// ── Firm ──────────────────────────────────────────────────────────────────
const company = FIRM_NAME || (people.map((p) => (p.company || '').trim()).find(Boolean) || 'Imported firm');
const firmName = company;
const slug = firmName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const region = people.some((p) => (p.country || '').toLowerCase() === 'in') && !people.some((p) => (p.country || '').toLowerCase() === 'us') ? 'IN' : 'US';
let firm = (await pb.collection('firms').getList(1, 1, { filter: pb.filter('slug = {:s}', { s: slug }) })).items[0];
if (!firm) {
  firm = await pb.collection('firms').create({
    name: firmName, slug, region,
    settings: {
      model_policy: {
        provider: 'Anthropic Claude via the firm’s Claude subscription (model training off). No third-party model routes.',
        allowed_models: ['claude-sonnet-5', 'claude-opus-5-5'],
        planner_model: 'claude-opus-5-5', review_model: 'claude-sonnet-5', drafting_model: 'claude-opus-5-5',
        // Privileged client data: no OpenRouter (Council second family, Jev checks, fast grid screen).
        independent_council: false, decision_checks: false,
        zero_data_retention: false, fail_closed: true, training_on_customer_data: false, processing_region: region,
      },
      residency: { region, single_region: false },
      default_execution_policy: DEFAULT_EXECUTION_POLICY,
      imported_from: { system: 'Nyaya Setu (previous version)', at: new Date().toISOString() },
    },
    intake: {},
  });
}

// ── People ────────────────────────────────────────────────────────────────
const accessPath = join(dirname(PB_DATA), 'ACCESS.txt');
const access: string[] = existsSync(accessPath) ? readFileSync(accessPath, 'utf8').split('\n').filter(Boolean) : [];
const U = new Map<string, any>();
const titleCase = (s: string) => s.replace(/\S+/g, (w) => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w));
for (const p of people) {
  const email = String(p.email).toLowerCase();
  let u = (await pb.collection('users').getList(1, 1, { filter: pb.filter('email = {:e}', { e: email }) })).items[0];
  if (u && u.firm !== firm.id) throw new Error(`${email} already exists in another firm — refusing to merge`);
  if (!u) {
    const name = titleCase([p.name, p.lastName].filter(Boolean).join(' ').trim() || email.split('@')[0]);
    const isLead = p.id === L;
    const job = String(p.jobTitle || '').toLowerCase();
    const role = isLead || /partner|attorney|lawyer|counsel/.test(job) ? 'partner' : /paralegal/.test(job) ? 'paralegal' : 'associate';
    const password = randomBytes(12).toString('base64url');
    u = await pb.collection('users').create({
      email, emailVisibility: true, verified: true, password, passwordConfirm: password,
      name, firm: firm.id, role, title: isLead ? 'Partner' : titleCase(p.jobTitle || role), initials: name.split(/\s+/).map((w: string) => w[0]).slice(0, 2).join('').toUpperCase(),
      office: '',
    });
    access.push(`${email}\t${password}\t${role}`);
    created.users++;
  }
  U.set(p.id, u);
}
writeFileSync(accessPath, access.join('\n') + '\n');
const lisaLead = U.get(L);

// ── Clients ───────────────────────────────────────────────────────────────
const clientIds = new Map<string, string>();
async function clientFor(name: string) {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n) return '';
  const key = n.toLowerCase();
  if (clientIds.has(key)) return clientIds.get(key)!;
  let c = (await pb.collection('clients').getList(1, 1, { filter: pb.filter('firm = {:f} && name = {:n}', { f: firm.id, n }) })).items[0];
  if (!c) {
    c = await pb.collection('clients').create({
      firm: firm.id, name: n, industry: '',
      ai_policy: { ai_permitted: 'yes', permitted_uses: ['Matter analysis and drafting under attorney supervision'], prohibited_uses: [], vendor_restrictions: 'Claude subscription only; model training off; no third-party routes', residency: region === 'US' ? 'United States' : 'India', consent_reference: 'Firm consent to migration and evaluation confirmed 2026-09-23', responsible_attorney: lisaLead.name, effective_date: '2026-09-23' },
      notes: 'Imported from the previous Nyaya Setu version.',
    });
    created.clients++;
  }
  clientIds.set(key, c.id);
  return c.id;
}

// ── Matters ───────────────────────────────────────────────────────────────
const kindFor = (t: string) => ({ Immigration: 'regulatory', 'Corporate Law': 'corporate', 'Civil Litigation': 'litigation', 'Criminal Defense': 'litigation', 'Personal Injury': 'litigation', 'Family Law': 'litigation', 'Real Estate': 'real_estate', 'Employment Law': 'employment', 'Tax Law': 'regulatory' } as Record<string, string>)[t] || 'other';
const statusFor = (s: string) => (/closed/i.test(s) ? 'closed' : /hold|pending/i.test(s) ? 'on_hold' : 'active');
const prefix = firmName.replace(/[^A-Za-z ]/g, '').split(/\s+/).map((w: string) => w[0]).join('').toUpperCase().slice(0, 3) || 'MTR';
const M = new Map<string, any>();
let seq = 0;
for (const c of cases) {
  seq++;
  const existing = (await pb.collection('matters').getList(1, 1, { filter: pb.filter('firm = {:f} && deal.legacy_case_id = {:c}', { f: firm.id, c: c.id }) })).items[0];
  if (existing) { M.set(c.id, existing); continue; }
  const team = [...(teamOf.get(c.id) || [])].map((id) => U.get(id)?.id).filter(Boolean);
  const clientName = (c.clientName || '').trim();
  const summary = [c.summary, c.description].map((s) => (s || '').trim()).find(Boolean) || '';
  const m = await pb.collection('matters').create({
    firm: firm.id, client: await clientFor(clientName), name: (c.name || 'Untitled matter').trim(), number: `${prefix}-${String(seq).padStart(4, '0')}`,
    practice: c.caseType || 'General', matter_type: c.caseType || '', jurisdictions: [region], region, classification: 'privileged_confidential',
    objective: '', status: statusFor(c.status || ''), phase: c.nextSteps ? 'In progress' : '', summary: summary.slice(0, 20000),
    team, responsible_partner: lisaLead.id, walled_users: [], execution_policy: { ...DEFAULT_EXECUTION_POLICY }, client_ai_policy: {},
    deal: { client: clientName, client_email: c.clientEmail || '', next_steps: c.nextSteps || '', notes: c.notes || '', legacy_case_id: c.id },
    health: {}, lisa_state: 'idle', lisa_note: 'Imported from the previous Nyaya Setu — ask Nyaya Setu anything about this matter', created_by: U.get(c.lawyerId)?.id || lisaLead.id,
    last_activity: c.updated,
  });
  M.set(c.id, m);
  created.matters++;
}

// ── Documents → sources (+ local text extraction) ─────────────────────────
const docs = all(`select * from documents where caseId in ${inCases} order by created`, ...caseIds);
const byId = new Map(docs.map((d) => [d.id, d]));
const folderPath = (d: any) => {
  const parts: string[] = [];
  let p = d.parent ? byId.get(d.parent) : null;
  for (let i = 0; p && i < 12; i++) { parts.unshift((p.name || '').trim()); p = p.parent ? byId.get(p.parent) : null; }
  return parts.filter(Boolean).join(' / ');
};
const oldText = new Map<string, any>(all(`select docId, text, method from document_text where caseId in ${inCases} and length(text) > 20`, ...caseIds).map((r) => [r.docId, r]));
const known = new Set((await pb.collection('sources').getFullList<any>({ filter: pb.filter('matter.firm = {:f}', { f: firm.id }), fields: 'meta' })).map((s) => s.meta?.legacy_doc_id).filter(Boolean));
const EXTRACTABLE = new Set(['.pdf', '.docx', '.txt', '.md', '.html', '.htm', '.eml', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.webp']);
for (const d of docs) {
  if (d.fileType === 'folder' || !d.file || known.has(d.id)) continue;
  const path = join(PB_DATA, 'storage', DOCS_COLL, d.id, d.file);
  if (!existsSync(path)) { created.skippedNoFile++; continue; }
  const matter = M.get(d.caseId);
  const buf = readFileSync(path);
  const title = (d.name || d.file).trim();
  const filename = /\.[a-z0-9]{2,5}$/i.test(title) ? title : `${title}${extname(d.file)}`;
  const form = new FormData();
  const fields: Record<string, any> = {
    matter: matter.id, title: title.replace(/\.[a-z0-9]{2,5}$/i, ''), filename, folder: folderPath(d) || 'Documents', kind: kindFor(cases.find((c) => c.id === d.caseId)?.caseType || ''),
    status: 'extracting', origin: 'upload', trust: 'untrusted', version: '1', version_no: 1, received_at: d.created, uploaded_by: U.get(d.uploadedBy)?.id || lisaLead.id,
    summary: (d.summary || '').slice(0, 20000),
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  form.append('meta', JSON.stringify({ legacy_doc_id: d.id, imported_from: 'Nyaya Setu (previous version)' }));
  form.append('file', new Blob([buf]), filename);
  const src = await pb.collection('sources').create(form);
  created.sources++;
  // Extract locally; fall back to the previous system's OCR/text when a file has none.
  let text = '', segs: any[] = [], pages = 1, mime = d.fileType || '';
  try {
    if (EXTRACTABLE.has(extname(filename).toLowerCase())) {
      const ex = await extract(filename, buf);
      text = ex.text; segs = ex.segments; pages = ex.pages; mime = ex.mime;
    }
  } catch { /* fall through to legacy text */ }
  if (text.length < 20 && oldText.has(d.id)) { text = oldText.get(d.id).text; segs = segment(text); pages = Math.max(1, Math.ceil(text.length / 3200)); }
  if (text.length >= 20) {
    await pb.collection('source_texts').create({ source: src.id, matter: matter.id, text, segments: segs });
    const flags = scanUntrusted(text);
    await pb.collection('sources').update(src.id, { status: 'indexed', content_hash: sha256(buf), mime, size: buf.length, pages, chars: text.length, segments_count: segs.length, injection_flags: flags.length ? flags : null });
    created.texts++;
  } else {
    await pb.collection('sources').update(src.id, { status: 'failed', content_hash: sha256(buf), mime, size: buf.length, error: 'No readable text found (blank or unreadable scan). The file itself is available.' });
    created.noText++;
  }
  if (created.sources % 50 === 0) console.log(`  … ${created.sources} documents`);
}

// ── Previous conversations → matter thread ────────────────────────────────
const chats = all(`select id, caseId, userId from chats where caseId in ${inCases} order by created`, ...caseIds);
const importedChats = new Set((await pb.collection('messages').getFullList<any>({ filter: pb.filter('matter.firm = {:f}', { f: firm.id }), fields: 'actions' })).flatMap((m) => (Array.isArray(m.actions) ? m.actions : [])).map((a: any) => a?.legacy_chat_id).filter(Boolean));
for (const ch of chats) {
  if (importedChats.has(ch.id)) continue;
  const matter = M.get(ch.caseId);
  const msgs = all('select role, content, content_json, created from chat_messages where chat_id = ? order by created', ch.id);
  let first = true;
  for (const m of msgs) {
    let content = (m.content || '').trim();
    if (!content) {
      try { content = (JSON.parse(m.content_json || '{}').parts || []).filter((p: any) => p?.type === 'text').map((p: any) => p.text).join('\n').trim(); } catch { /* skip */ }
    }
    if (!content) continue;
    await pb.collection('messages').create({
      matter: matter.id, role: m.role === 'user' ? 'user' : 'lisa', content, status: 'complete',
      user: m.role === 'user' ? U.get(ch.userId)?.id || '' : '',
      // Marker only (no label): original date for the UI; first message keys re-runs.
      actions: [{ kind: 'imported', label: '', at: m.created, ...(first ? { legacy_chat_id: ch.id } : {}) }],
    });
    first = false;
    created.messages++;
  }
}

for (const m of M.values()) {
  if (m.created && Date.now() - Date.parse(m.created) > 10 * 60 * 1000) continue;
  await audit({ firm: firm.id, matter: m.id, type: 'matter.imported', actorType: 'system', actorLabel: 'Migration', summary: `Imported "${m.name}" (${m.number}) from the previous Nyaya Setu version` });
}
await audit({ firm: firm.id, type: 'system.imported', actorType: 'system', actorLabel: 'Migration', summary: `Imported ${M.size} matters, ${created.sources} documents and ${created.messages} conversation messages from the previous Nyaya Setu version (local only)` });

old.close();
console.log(JSON.stringify({ firm: firmName, people: people.length, casesInScope: cases.length, ...created, accessFile: accessPath }, null, 1));
process.exit(0);
