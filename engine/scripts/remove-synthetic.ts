// Remove all synthetic (fictional) matters from the product — real data only.
import { db } from '../src/pb.js';
const pb = await db();
for (const number of ['24-1182', 'IN-26-077']) {
  const ms = await pb.collection('matters').getFullList<any>({ filter: pb.filter('number = {:n}', { n: number }) });
  for (const m of ms) {
    for (const c of ['events', 'outbox', 'messages', 'deadlines', 'approvals', 'evidence', 'work_products', 'issues', 'plan_steps', 'plans', 'source_texts', 'sources']) {
      const rs = await pb.collection(c).getFullList<any>({ filter: pb.filter('matter = {:m}', { m: m.id }), fields: 'id' });
      for (const r of rs) await pb.collection(c).delete(r.id).catch((e) => console.warn(c, r.id, e?.message));
    }
    await pb.collection('matters').delete(m.id);
    console.log('removed matter', m.name);
  }
}
for (const name of ['Meridian Industrial Holdings, Inc.', 'Kaveri Growth Partners']) {
  const cs = await pb.collection('clients').getFullList<any>({ filter: pb.filter('name = {:n}', { n: name }) });
  for (const c of cs) { await pb.collection('clients').delete(c.id).catch(() => {}); console.log('removed client', name); }
}
const ev = await pb.collection('evaluations').getFullList<any>({ filter: 'name ~ "Meridian"' });
for (const e of ev) await pb.collection('evaluations').delete(e.id);
console.log('removed evaluations', ev.length);
process.exit(0);
