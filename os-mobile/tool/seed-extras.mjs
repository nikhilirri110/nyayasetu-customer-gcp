// Adds what the phone app needs to show on top of the repo's demo seed
// (engine/scripts/seed.ts): one plan waiting for the lawyer's review and one
// approval waiting for a partner. Written straight to the LOCAL PocketBase as
// the superuser, so no model is called. Safe to re-run: finds before it creates.
//   node os-mobile/tool/seed-extras.mjs
import { createHash } from 'node:crypto';

const PB = process.env.PB_URL || 'http://127.0.0.1:8091';
const email = process.env.PB_ADMIN_EMAIL || 'admin@councilgpt.local';
const password = process.env.PB_ADMIN_PASSWORD || 'councilgpt-local-admin';

const host = new URL(PB).hostname;
if (!['localhost', '127.0.0.1'].includes(host)) throw new Error(`Refusing to seed a non-local PocketBase (${host})`);

async function call(path, init = {}, token) {
  const r = await fetch(PB + path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) } });
  if (!r.ok) throw new Error(`${init.method || 'GET'} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const { token } = await call('/api/collections/_superusers/auth-with-password', { method: 'POST', body: JSON.stringify({ identity: email, password }) });
const q = (filter) => `?perPage=1&filter=${encodeURIComponent(filter)}`;
const first = async (collection, filter) => (await call(`/api/collections/${collection}/records${q(filter)}`, {}, token)).items[0] || null;
const create = (collection, data) => call(`/api/collections/${collection}/records`, { method: 'POST', body: JSON.stringify(data) }, token);

const smith = await first('users', 'email = "j.smith@ashfordkeane.com"');
const helsinki = await first('matters', 'number = "23-0412"');
const carnation = await first('matters', 'number = "22-1020"');
if (!smith || !helsinki || !carnation) throw new Error('Run the demo seed first (cd engine && npx tsx scripts/seed.ts)');

const now = new Date().toISOString();
const RISK_LABEL = { 0: 'Read-only', 1: 'Internal derivation', 3: 'External communication' };
const decision = (risk) => risk === 3
  ? { risk_class: 3, rule: 'approval', reason: `${RISK_LABEL[3]}: requires named attorney approval under matter policy.`, policy_ref: 'execution_policy.class_3', evaluated_at: now }
  : { risk_class: risk, rule: 'automatic', reason: `${RISK_LABEL[risk]}: permitted automatically under matter policy.`, policy_ref: `execution_policy.class_${risk}`, evaluated_at: now };

// ── A proposed plan on Project Helsinki ───────────────────────────────────
const OBJECTIVE = 'Find every contract that needs a counterparty consent before closing, and draft the consent request letters';
const STEPS = [
  ['ingest', 'Index the data room', 'source.ingest', 0, []],
  ['classify', 'Classify each document', 'document.classify', 1, ['ingest']],
  ['review', 'Review change of control and assignment terms', 'diligence.review', 1, ['classify']],
  ['verify', 'Verify every quotation against the source', 'evidence.verify', 0, ['review']],
  ['matrix', 'Build the consent matrix', 'consent.matrix', 1, ['verify']],
  ['draft', 'Draft the consent request letters', 'email.draft', 1, ['matrix']],
  ['send', 'Send the consent requests', 'email.send_external', 3, ['draft']],
];
let plan = await first('plans', `matter = "${helsinki.id}" && objective = "${OBJECTIVE}"`);
if (!plan) {
  plan = await create('plans', {
    matter: helsinki.id, kind: 'objective', objective: OBJECTIVE, status: 'proposed', version: 1, requested_by: smith.id, model: 'seed',
    summary: 'Index the data room, review each contract for change of control and assignment terms, verify every quotation, build the consent matrix, then draft the request letters for your approval before anything is sent.',
    assumptions: ['The data room holds the final executed versions.', 'Closing is targeted within 60 days of signing.'],
    questions: ['Should letters go to counterparty counsel or directly to the counterparty?'],
    cost_usd: 0,
  });
  console.log('plan (proposed)', plan.id, 'on', helsinki.name);
} else {
  console.log('plan exists', plan.id, plan.status);
}
// Steps by key, so a run that stopped part way is completed rather than left short.
const have = new Set((await call(`/api/collections/plan_steps/records?perPage=200&fields=key&filter=${encodeURIComponent(`plan = "${plan.id}"`)}`, {}, token)).items.map((s) => s.key));
let added = 0;
for (const [seq, [key, title, capability, risk, depends_on]] of STEPS.entries()) {
  if (have.has(key)) continue;
  const d = decision(risk);
  await create('plan_steps', {
    plan: plan.id, matter: helsinki.id, key, seq, title, description: '', capability, params: {}, depends_on,
    risk_class: risk, policy_decision: d, requires_approval: d.rule === 'approval', status: 'queued', progress: 0, attempts: 0,
    idempotency_key: `${helsinki.firm}:${helsinki.id}:${plan.id}:${key}:v1`,
  });
  added++;
}
if (added) console.log('plan steps added', added);
if (plan.status === 'proposed' && helsinki.lisa_state !== 'waiting') {
  await call(`/api/collections/matters/records/${helsinki.id}`, { method: 'PATCH', body: JSON.stringify({ lisa_state: 'waiting', lisa_note: 'Plan ready for your review' }) }, token);
}

// ── A pending approval on Project Carnation ───────────────────────────────
const SUBJECT = 'Project Carnation: consent under the supply agreement';
const TITLE = `Send external email: “${SUBJECT}”`;
let approval = await first('approvals', `matter = "${carnation.id}" && title = "${TITLE}"`);
if (!approval) {
  const payload = {
    to: ['counsel@counterparty.example'], cc: [], subject: SUBJECT,
    body: 'Dear Counsel,\n\nOur client is party to the supply agreement with your client. Section 14.2 requires your client\'s written consent to an assignment on a change of control. We would be grateful for that consent before closing, and enclose a short form for signature.\n\nKind regards,\nJordan Smith\nAshford Keane LLP',
  };
  approval = await create('approvals', {
    matter: carnation.id, action: 'email.send_external', risk_class: 3, status: 'pending', required_role: 'partner',
    title: TITLE, summary: `To ${payload.to.join(', ')}. Drafted by Lisa from the matter record.`,
    reason: 'External communication to a party outside the firm', policy: `${decision(3).reason} (execution_policy.class_3)`,
    payload, payload_hash: createHash('sha256').update(JSON.stringify(payload)).digest('hex'), basis_count: 1, unresolved_count: 0,
  });
  console.log('approval (pending)', approval.id, 'on', carnation.name);
} else {
  console.log('approval exists', approval.id, approval.status);
}
