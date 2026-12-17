// Drive one objective through the engine as a lawyer would (via PocketBase).
import { db } from '../src/pb.js';
const pb = await db();
const number = process.argv[2] || '24-1182';
const objective = process.argv[3] || 'Prepare the Meridian diligence report and keep us ready for signing on May 12. Bring me anything that needs legal judgment, and draft the closing-items email to seller counsel for my approval.';
const m = await pb.collection('matters').getFirstListItem(pb.filter('number = {:n}', { n: number }));
const u = await pb.collection('users').getFirstListItem('role = "associate"');
const plan = await pb.collection('plans').create({ matter: m.id, kind: 'objective', objective, status: 'compiling', requested_by: u.id, version: 0 });
console.log('plan', plan.id);
for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const p = await pb.collection('plans').getOne(plan.id);
  if (p.status !== 'compiling') {
    console.log(p.status, p.summary, p.error || '');
    const steps = await pb.collection('plan_steps').getFullList({ filter: pb.filter('plan = {:p}', { p: plan.id }), sort: 'seq' });
    for (const s of steps) console.log(` ${s.seq}. [${s.capability} r${s.risk_class} ${s.status}] ${s.title} <- ${JSON.stringify(s.depends_on)}`);
    console.log('assumptions', p.assumptions, 'questions', p.questions);
    break;
  }
}
process.exit(0);
