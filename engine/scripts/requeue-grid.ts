// Re-run a grid step: keeps succeeded rows, fills only the failed ones.
import { db } from '../src/pb.js';
const pb = await db();
const m = await pb.collection('matters').getFirstListItem<any>(pb.filter('number = {:n}', { n: process.argv[2] }));
const steps = await pb.collection('plan_steps').getFullList<any>({ filter: pb.filter('matter = {:m} && capability = "tabular.review"', { m: m.id }) });
for (const s of steps) {
  const wp = await pb.collection('work_products').getList<any>(1, 1, { filter: pb.filter('step = {:s}', { s: s.id }) });
  const failed = (wp.items[0]?.data?.rows || []).filter((r: any) => r.error).length;
  if (!failed) continue;
  await pb.collection('plan_steps').update(s.id, { status: 'queued', progress: 0, progress_note: `Refilling ${failed} rows`, attempts: 0 });
  const plan = await pb.collection('plans').getOne<any>(s.plan);
  if (plan.status !== 'running') await pb.collection('plans').update(plan.id, { status: 'running' });
  console.log('re-queued grid', s.title, 'failed rows', failed);
}
process.exit(0);
