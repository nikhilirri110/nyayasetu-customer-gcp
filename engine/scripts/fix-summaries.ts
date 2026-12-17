// Step summaries after a resumed run describe only the last attempt; restate totals from the record.
import { db } from '../src/pb.js';
const pb = await db();
for (const number of ['24-1182', '23-0412']) {
  const m = await pb.collection('matters').getFirstListItem<any>(pb.filter('number = {:n}', { n: number }));
  const plan = await pb.collection('plans').getFirstListItem<any>(pb.filter('matter = {:m} && kind = "objective"', { m: m.id }), { sort: '-created' });
  const srcs = await pb.collection('sources').getFullList<any>({ filter: pb.filter('matter = {:m} && kind != "playbook"', { m: m.id }) });
  const issues = await pb.collection('issues').getFullList<any>({ filter: pb.filter('matter = {:m} && plan = {:p}', { m: m.id, p: plan.id }) });
  const steps = await pb.collection('plan_steps').getFullList<any>({ filter: pb.filter('plan = {:p} && status = "completed"', { p: plan.id }) });
  for (const s of steps) {
    let summary = '';
    if (s.capability === 'document.classify') summary = `${srcs.filter((x) => x.summary).length} documents classified`;
    if (s.capability === 'diligence.review') summary = `${srcs.filter((x) => x.status === 'reviewed').length} documents reviewed · ${issues.length} issues`;
    if (summary) { await pb.collection('plan_steps').update(s.id, { progress_note: summary, output: { ...(s.output || {}), summary } }); console.log(number, s.capability, summary); }
  }
}
process.exit(0);
