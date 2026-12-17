// Seed the LOCAL PocketBase with a demo firm, team, client, playbook, the
// real public-record deals from SEC EDGAR (demo/real/edgar-deal*), and the firm's
// compliance checklist + intake from the provided workbook.
//
//   npx tsx scripts/seed.ts            # idempotent: skips what exists
//   npx tsx scripts/seed.ts --reset    # wipes v5 data first (local only)
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/pb.js';
import { assertLocal } from '../src/config.js';
import { audit } from '../src/audit.js';
import { DEFAULT_EXECUTION_POLICY } from '../src/registry.js';

assertLocal();
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'councilgpt-demo';
const reset = process.argv.includes('--reset');

const pb = await db();

async function upsert(collection: string, filter: string, data: any) {
  const found = await pb.collection(collection).getList(1, 1, { filter });
  if (found.items[0]) return found.items[0];
  return pb.collection(collection).create(data);
}

if (reset) {
  for (const c of ['events', 'outbox', 'messages', 'deadlines', 'approvals', 'evidence', 'work_products', 'issues', 'plan_steps', 'plans', 'source_texts', 'sources', 'matters', 'playbooks', 'clients', 'compliance_controls', 'firm_intake', 'evaluations']) {
    const all = await pb.collection(c).getFullList({ fields: 'id' });
    for (const r of all) await pb.collection(c).delete(r.id).catch(() => {});
    console.log(`reset ${c}: ${all.length}`);
  }
  const users = await pb.collection('users').getFullList({ fields: 'id' });
  for (const u of users) await pb.collection('users').delete(u.id).catch(() => {});
  const firms = await pb.collection('firms').getFullList({ fields: 'id' });
  for (const f of firms) await pb.collection('firms').delete(f.id).catch(() => {});
}

// ── Firm ──────────────────────────────────────────────────────────────────
const firm = await upsert('firms', 'slug = "ashford-keane"', {
  name: 'Ashford Keane LLP', slug: 'ashford-keane', region: 'US',
  settings: {
    model_policy: {
      provider: 'Anthropic Claude (local: Claude subscription · production: AWS Bedrock, zero data retention) · Independent Council reviewer: OpenAI GPT-6 Sol via OpenRouter (US Azure, ZDR) · Calibrated checks: TypeSafe Jev (ZDR)',
      allowed_models: ['claude-sonnet-5', 'claude-opus-5-5', 'openrouter:openai/gpt-6-sol', 'openrouter:typesafe/jev-1.13'],
      planner_model: 'claude-opus-5-5', review_model: 'claude-sonnet-5', drafting_model: 'claude-opus-5-5',
      zero_data_retention: true, fail_closed: true, training_on_customer_data: false, processing_region: 'US',
    },
    residency: { region: 'US', single_region: false, note: 'US matters process in the US. India matters that require single-region processing fail closed until an in-region model is approved.' },
    default_execution_policy: DEFAULT_EXECUTION_POLICY,
  },
  intake: {},
});
console.log('firm', firm.id);

// ── People ────────────────────────────────────────────────────────────────
const people = [
  { key: 'smith', name: 'Jordan Smith', email: 'j.smith@ashfordkeane.com', role: 'partner', title: 'Partner, Corporate / M&A', initials: 'JS', office: 'New York' },
  { key: 'rao', name: 'Anika Rao', email: 'a.rao@ashfordkeane.com', role: 'associate', title: 'Senior Associate, Corporate', initials: 'AR', office: 'New York' },
  { key: 'patel', name: 'Kiran Patel', email: 'k.patel@ashfordkeane.com', role: 'paralegal', title: 'Senior Paralegal', initials: 'KP', office: 'New York' },
  { key: 'chen', name: 'Maya Chen', email: 'm.chen@ashfordkeane.com', role: 'admin', title: 'Director of Legal Innovation', initials: 'MC', office: 'New York' },
  { key: 'cho', name: 'Daniel Cho', email: 'd.cho@ashfordkeane.com', role: 'associate', title: 'Associate, Litigation', initials: 'DC', office: 'Wilmington' },
  { key: 'iyer', name: 'Priya Iyer', email: 'p.iyer@ashfordkeane.com', role: 'partner', title: 'Partner, India Practice', initials: 'PI', office: 'Mumbai' },
];
const U: Record<string, any> = {};
for (const p of people) {
  U[p.key] = await upsert('users', pb.filter('email = {:e}', { e: p.email }), {
    email: p.email, emailVisibility: true, verified: true, password: DEMO_PASSWORD, passwordConfirm: DEMO_PASSWORD,
    name: p.name, firm: firm.id, role: p.role, title: p.title, initials: p.initials, office: p.office,
  });
}
console.log('users', Object.keys(U).length);

// ── Real matters only: every public-record deal under demo/real/edgar-deal*/ ──
// (No fictional clients, deals or documents — lawyers must be able to trust
// that everything they see is real. Deals are retrospective studies of
// public SEC EDGAR filings, not engagements.)
const execPolicy = { ...DEFAULT_EXECUTION_POLICY };
const playbookRec = await pb.collection('playbooks').getList(1, 1, { filter: 'name ~ "firm standard" || name ~ "Playbook"', sort: 'created' });
const playbookId = playbookRec.items[0]?.id || '';
const titleize = (f: string) => basename(f, extname(f)).replace(/^\d+-/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const folderFor = (t: string) => ({ merger: '01-merger', credit: '02-finance', supply: '03-commercial', license: '03-commercial', lease: '04-real-estate', employment: '05-employment' } as any)[t] || '06-other';
const kindFor = (t: string) => ({ merger: 'corporate', credit: 'finance', lease: 'real_estate', employment: 'employment' } as any)[t] || 'contract';

async function addSource(matter: any, path: string, folder: string, extra: any = {}) {
  const filename = basename(path);
  const exists = await pb.collection('sources').getList(1, 1, { filter: pb.filter('matter = {:m} && filename = {:f}', { m: matter.id, f: filename }) });
  if (exists.items[0]) return exists.items[0];
  const form = new FormData();
  const fields: Record<string, any> = {
    matter: matter.id, title: extra.title || titleize(filename), filename, folder, kind: extra.kind || 'contract', status: 'queued',
    origin: extra.origin || 'dms', trust: extra.trust || 'untrusted', version: '1', version_no: 1, received_at: new Date().toISOString(), uploaded_by: U.patel.id,
  };
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  form.append('file', new Blob([readFileSync(path)]), filename);
  return pb.collection('sources').create(form);
}

const KNOWN: Record<string, { number: string; name: string }> = { 'edgar-deal': { number: '23-0412', name: 'Project Helsinki' }, 'edgar-deal-2': { number: '22-1020', name: 'Project Carnation' } };
const realDir = join(ROOT, 'demo/real');
const seededMatters: any[] = [];
for (const dirName of readdirSync(realDir).filter((d) => d.startsWith('edgar-deal')).sort()) {
  const dir = join(realDir, dirName);
  if (!existsSync(join(dir, 'deal.json')) || !existsSync(join(dir, 'manifest.json'))) continue;
  const deal = JSON.parse(readFileSync(join(dir, 'deal.json'), 'utf8'));
  const known = KNOWN[dirName];
  const year = String(deal.closed || deal.announced || '').match(/\d{4}/)?.[0] || 'PUB';
  const number = known?.number || deal.matter_number || `${year.slice(2)}-${String(deal.target_cik || '1').replace(/\D/g, '').slice(-4).padStart(4, '0')}`;
  const targetShort = String(deal.target || 'Target').replace(/,? (Inc\.|Corporation|Corp\.|Holdings|Ltd\.)$/i, '');
  const client = await upsert('clients', pb.filter('name = {:n}', { n: deal.buyer }), {
    firm: firm.id, name: deal.buyer, industry: deal.industry || '',
    ai_policy: { ai_permitted: 'yes', permitted_uses: ['Retrospective diligence study on public filings'], prohibited_uses: [], vendor_restrictions: 'Approved providers only; zero data retention; US processing', residency: 'United States', consent_reference: 'Public record (SEC EDGAR); no client confidential data', responsible_attorney: U.smith.name, effective_date: new Date().toISOString().slice(0, 10) },
    notes: 'Public-record study of a completed transaction (SEC EDGAR). Not an engagement.',
  });
  const matter = await upsert('matters', pb.filter('number = {:n}', { n: number }), {
    firm: firm.id, client: client.id, name: known?.name || `${targetShort} acquisition`, number, practice: 'Corporate / M&A',
    matter_type: deal.structure ? String(deal.structure).split(/[—,(]/)[0].trim().slice(0, 80) : 'Acquisition (public target)', jurisdictions: ['US-DE'], region: 'US', classification: 'confidential',
    objective: `Diligence ${targetShort}’s material contracts for change-of-control consents, termination rights and change-in-control payments`, target_date: '',
    status: 'active', phase: `Retrospective study — closed ${deal.closed || ''}`.trim(),
    team: [U.smith.id, U.rao.id, U.patel.id, U.chen.id], responsible_partner: U.smith.id, walled_users: [U.cho.id],
    execution_policy: execPolicy, client_ai_policy: client.ai_policy,
    deal: { buyer: deal.buyer, target: deal.target, seller: deal.seller || 'Public stockholders', price: deal.price, structure: deal.structure, signing_date: deal.signed || deal.announced, governing_law: deal.governing_law || 'Delaware' },
    playbook: playbookId, health: {}, lisa_state: 'idle', lisa_note: 'Real SEC EDGAR exhibits loaded — give Nyaya Setu the objective', created_by: U.rao.id,
  });
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const docs = Array.isArray(manifest) ? manifest : manifest.documents || manifest.docs || [];
  let n = 0;
  for (const d of docs) {
    const file = join(dir, d.file.includes('/') || d.file.includes('\\') ? d.file : join('docs', d.file));
    if (!existsSync(file)) continue;
    await addSource(matter, file, folderFor(d.doc_type), { title: d.title, kind: kindFor(d.doc_type) });
    n++;
  }
  seededMatters.push(matter);
  console.log('matter', matter.name, number, n, 'documents');
}

// ── Compliance & intake (from the provided workbook) ──────────────────────
const controls = JSON.parse(readFileSync(join(ROOT, 'demo/firm/compliance-controls.json'), 'utf8'));
const statusFor: Record<string, string> = {
  // Controls this local build demonstrably implements (evidence in-product).
  'MOD-01': 'Implemented', 'BR-05': 'Implemented', 'MOD-04': 'Implemented', 'MOD-05': 'In Progress', 'LAW-04': 'In Progress', 'LAW-02': 'In Progress',
};
for (const c of controls) {
  const id = String(c['Control ID']);
  await upsert('compliance_controls', pb.filter('control_id = {:c}', { c: id }), {
    firm: firm.id, control_id: id, domain: c['Domain'], priority: c['Priority'] || 'Medium', requirement: c['Control / Requirement'], target: c['Required Setting / Target'],
    verification: c['Automation / Verification'], owner: c['Owner'], status: statusFor[id] || (c['Status'] && c['Status'] !== 'Not Started' ? c['Status'] : 'Not Started'),
    evidence: c['Evidence / Notes'] || '', source_url: c['Source URL'] || '', check: null,
  });
}
const intake = JSON.parse(readFileSync(join(ROOT, 'demo/firm/firm-intake.json'), 'utf8'));
let seq = 0;
for (const r of intake) {
  const fid = String(r['Field ID'] || '');
  if (!fid) continue;
  await upsert('firm_intake', pb.filter('field_id = {:f}', { f: fid }), {
    firm: firm.id, field_id: fid, section: r['Section'], question: r['Field / Question'], required: String(r['Required?'] || ''),
    value: String(r['Input Value'] || ''), allowed: String(r['Allowed Values / Example'] || ''), variable: r['Automation Variable'], effect: r['Provisioning / Policy Effect'], seq: seq++,
  });
}
console.log('controls', controls.length, 'intake', seq);

await audit({ firm: firm.id, type: 'system.seeded', actorType: 'system', summary: 'Local demo environment provisioned (firm, team, clients, playbook, matters, data rooms, compliance controls)' });
for (const m of seededMatters) {
  await audit({ firm: firm.id, matter: m.id, type: 'matter.opened', actorType: 'user', actor: U.rao.id, actorLabel: 'Anika Rao', summary: `Opened matter ${m.name} (${m.number})` });
}
console.log('\nDemo users (password: %s):', DEMO_PASSWORD);
for (const p of people) console.log(`  ${p.email.padEnd(28)} ${p.role}`);
process.exit(0);
