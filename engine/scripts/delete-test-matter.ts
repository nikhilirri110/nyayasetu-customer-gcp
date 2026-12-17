import { db } from '../src/pb.js';
const pb = await db();
const ms = await pb.collection('matters').getFullList<any>({ filter: 'number = "TEST-0923"' });
for (const m of ms) {
  for (const c of ['events', 'outbox', 'messages', 'deadlines', 'approvals', 'evidence', 'work_products', 'issues', 'plan_steps', 'plans', 'source_texts', 'sources']) {
    const rs = await pb.collection(c).getFullList<any>({ filter: pb.filter('matter = {:m}', { m: m.id }), fields: 'id' });
    for (const r of rs) await pb.collection(c).delete(r.id).catch(() => {});
  }
  await pb.collection('matters').delete(m.id);
  console.log('deleted', m.name);
}
process.exit(0);
