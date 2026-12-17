// Start a "Brief the matter" run on a firm's most active matters.
//   npx tsx scripts/brief-matters.ts --firm <slug> [--top 20] [--min-docs 2] [--only <matterId>]
// Uses the normal plan/step loop (the running engine executes it). Prints counts only.
import { db } from '../src/pb.js';
import { assertLocal } from '../src/config.js';
import { audit } from '../src/audit.js';
import { decide } from '../src/policy.js';

assertLocal();
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const slug = arg('--firm');
const top = Number(arg('--top') || '20');
const only = arg('--only');
if (!slug) { console.error('usage: --firm <slug> [--top N] [--only matterId]'); process.exit(2); }

const pb = await db();
const firm = await pb.collection('firms').getFirstListItem<any>(pb.filter('slug = {:s}', { s: slug }));
const matters = await pb.collection('matters').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm.id }), sort: '-last_activity' });
const withDocs: any[] = [];
for (const m of matters) {
  if (only && m.id !== only) continue;
  const n = (await pb.collection('sources').getList(1, 1, { filter: pb.filter('matter = {:m} && status = "indexed"', { m: m.id }) })).totalItems;
  const briefed = (await pb.collection('plan_steps').getList(1, 1, { filter: pb.filter('matter = {:m} && capability = "matter.brief"', { m: m.id }) })).totalItems;
  if (n >= Number(arg('--min-docs') || '2') && !briefed) withDocs.push(m);
  if (withDocs.length >= top) break;
}
for (const m of withDocs) {
  const plan = await pb.collection('plans').create({
    matter: m.id, kind: 'objective', status: 'running', version: 1, requested_by: m.responsible_partner,
    objective: 'Get me up to speed: brief this matter, calendar the key dates and flag open items',
    summary: 'Nyaya Setu reads the matter file and prepares a brief, the key dates and the open items.',
  });
  const steps: [string, string, string, string[]][] = [
    ['ingest', 'Index the matter file', 'source.ingest', []],
    ['brief', 'Brief the matter', 'matter.brief', ['ingest']],
  ];
  let seq = 0;
  for (const [key, title, cap, dependsOn] of steps) {
    const d = decide(cap, m, firm);
    await pb.collection('plan_steps').create({
      plan: plan.id, matter: m.id, key, seq: seq++, title, description: '', capability: cap, params: {}, depends_on: dependsOn,
      risk_class: d.risk_class, policy_decision: d, requires_approval: d.rule === 'approval', status: d.rule === 'blocked' ? 'blocked' : 'queued',
      progress: 0, attempts: 0, idempotency_key: `${m.firm}:${m.id}:${plan.id}:${key}:v1`,
    });
  }
  await pb.collection('matters').update(m.id, { objective: plan.objective, lisa_state: 'running', lisa_note: 'Getting up to speed on the matter file' });
  await audit({ firm: firm.id, matter: m.id, type: 'plan.started', summary: 'Started: brief the matter, calendar key dates, flag open items', resourceType: 'plan', resourceId: plan.id });
}
console.log(JSON.stringify({ started: withDocs.length }));
process.exit(0);
