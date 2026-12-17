// POST /api/os/matters/:id/objective — "Give Nyaya Setu the objective." Creates a plan
// in `compiling`; the engine compiles it into typed, policy-checked steps.
import { z } from 'zod';
import { requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { terms } from '@/lib/os/country';

const Body = z.object({ objective: z.string().min(8).max(4000) });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id, { roles: ['partner', 'associate', 'admin'] });
  const { objective } = Body.parse(await req.json());
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived. Restore it before giving Nyaya Setu a new objective.`);
  const busy = await pb.collection('plans').getList(1, 1, { filter: pb.filter('matter = {:m} && kind = "objective" && (status = "compiling" || status = "running" || status = "approved")', { m: matter.id }) });
  if (busy.items.length) throw new HttpError(409, `Nyaya Setu is already working on a plan for this ${terms().matter}. Pause or finish it first.`);
  // Supersede any unapproved proposals.
  const proposed = await pb.collection('plans').getFullList({ filter: pb.filter('matter = {:m} && status = "proposed"', { m: matter.id }) });
  for (const p of proposed) await pb.collection('plans').update(p.id, { status: 'cancelled' });
  const plan = await pb.collection('plans').create({ matter: matter.id, kind: 'objective', objective, status: 'compiling', requested_by: user.id, version: 0 });
  await pb.collection('matters').update(matter.id, { objective, lisa_state: 'planning', lisa_note: 'Drafting a plan for your objective', last_activity: new Date().toISOString() });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'objective.set', summary: `Objective: ${objective}`, resourceType: 'plan', resourceId: plan.id });
  return Response.json({ plan: plan.id });
});
