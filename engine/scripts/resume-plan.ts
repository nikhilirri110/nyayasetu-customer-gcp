// Resume a failed plan: re-queue failed/cancelled steps (and the review, which
// only picks up unreviewed documents), then set the plan running again.
import { db } from '../src/pb.js';
const pb = await db();
const number = process.argv[2];
const m = await pb.collection('matters').getFirstListItem<any>(pb.filter('number = {:n}', { n: number }));
const plan = await pb.collection('plans').getFirstListItem<any>(pb.filter('matter = {:m} && kind = "objective"', { m: m.id }), { sort: '-created' });
const steps = await pb.collection('plan_steps').getFullList<any>({ filter: pb.filter('plan = {:p}', { p: plan.id }), sort: 'seq' });
const redo = new Set(['diligence.review', 'evidence.verify', 'council.review', 'judgment.collect']);
for (const s of steps) {
  if (['failed', 'cancelled'].includes(s.status) || (redo.has(s.capability) && s.status === 'completed')) {
    await pb.collection('plan_steps').update(s.id, { status: 'queued', progress: 0, progress_note: 'Resuming', error: '', attempts: 0, finished_at: '' });
    console.log('re-queued', s.title);
  }
}
await pb.collection('plans').update(plan.id, { status: 'running', completed_at: '' });
process.exit(0);
