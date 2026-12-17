import { db } from '../src/pb.js';
const pb = await db();
const src = await pb.collection('sources').getFullList<any>({ filter: 'kind = "playbook"' });
for (const s of src) {
  const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('source = {:s}', { s: s.id }) });
  for (const e of ev) await pb.collection('evidence').delete(e.id);
  const t = await pb.collection('source_texts').getFullList<any>({ filter: pb.filter('source = {:s}', { s: s.id }) });
  for (const x of t) await pb.collection('source_texts').delete(x.id);
  await pb.collection('sources').delete(s.id);
  console.log('removed playbook source', s.title, 'and', ev.length, 'evidence');
}
const fix = (v: string) => (v || '').replace(/Meridian Industrial Holdings, Inc\./g, 'the Buyer').replace(/Meridian['’]s/g, "the Buyer's").replace(/\bMeridian\b/g, 'the Buyer');
const is = await pb.collection('issues').getFullList<any>({ filter: 'playbook_position ~ "Meridian" || description ~ "Meridian" || recommendation ~ "Meridian" || deviation ~ "Meridian" || action_required ~ "Meridian"' });
for (const i of is) await pb.collection('issues').update(i.id, { playbook_position: fix(i.playbook_position), description: fix(i.description), recommendation: fix(i.recommendation), deviation: fix(i.deviation), action_required: fix(i.action_required) });
const ev2 = await pb.collection('evidence').getFullList<any>({ filter: 'quote ~ "Meridian" || note ~ "Meridian"' });
console.log('issues fixed', is.length, 'remaining evidence mentions', ev2.length);
process.exit(0);
