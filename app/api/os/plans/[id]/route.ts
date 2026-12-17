// POST /api/os/plans/:id — { action: 'approve' | 'cancel' | 'pause' | 'resume' | 'revise', objective? }
import { z } from 'zod';
import { adminPb, requireMatter, audit, handle, HttpError } from '@/lib/os/server';

const Body = z.object({ action: z.enum(['approve', 'cancel', 'pause', 'resume', 'revise']), objective: z.string().optional(), skip: z.array(z.string()).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const pb0 = await adminPb();
  const plan = await pb0.collection('plans').getOne<any>(id).catch(() => { throw new HttpError(404, 'Plan not found'); });
  const { user, pb, matter } = await requireMatter(req, plan.matter, { roles: ['partner', 'associate', 'admin'] });
  const b = Body.parse(await req.json());
  const now = new Date().toISOString();
  switch (b.action) {
    case 'approve': {
      if (plan.status !== 'proposed') throw new HttpError(409, `Plan is ${plan.status}`);
      for (const stepId of b.skip || []) {
        const s = await pb.collection('plan_steps').getOne<any>(stepId);
        if (s.plan === plan.id) await pb.collection('plan_steps').update(stepId, { status: 'skipped', progress_note: `Removed from the plan by ${user.name}` });
      }
      await pb.collection('plans').update(plan.id, { status: 'approved', approved_by: user.id, approved_at: now });
      await pb.collection('matters').update(matter.id, { lisa_state: 'running', lisa_note: 'Starting the plan', last_activity: now });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'plan.approved', summary: `Approved Nyaya Setu's plan${b.skip?.length ? ` (removed ${b.skip.length} step(s))` : ''}: ${plan.summary || plan.objective}`, resourceType: 'plan', resourceId: plan.id });
      break;
    }
    case 'cancel':
      await pb.collection('plans').update(plan.id, { status: 'cancelled' });
      await pb.collection('matters').update(matter.id, { lisa_state: 'idle', lisa_note: 'Plan cancelled' });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'plan.cancelled', summary: 'Cancelled the plan', resourceType: 'plan', resourceId: plan.id });
      break;
    case 'pause':
      if (plan.status !== 'running') throw new HttpError(409, 'Only a running plan can be paused');
      await pb.collection('plans').update(plan.id, { status: 'paused' });
      await pb.collection('matters').update(matter.id, { lisa_state: 'waiting', lisa_note: `Paused by ${user.name}` });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'plan.paused', summary: 'Paused Nyaya Setu', resourceType: 'plan', resourceId: plan.id });
      break;
    case 'resume':
      if (plan.status !== 'paused') throw new HttpError(409, 'Plan is not paused');
      await pb.collection('plans').update(plan.id, { status: 'running' });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'plan.resumed', summary: 'Resumed Nyaya Setu', resourceType: 'plan', resourceId: plan.id });
      break;
    case 'revise':
      if (plan.status !== 'proposed') throw new HttpError(409, 'Only a proposed plan can be revised');
      await pb.collection('plans').update(plan.id, { status: 'compiling', objective: b.objective || plan.objective });
      await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'plan.revised', summary: `Asked Nyaya Setu to revise the plan${b.objective ? `: ${b.objective}` : ''}`, resourceType: 'plan', resourceId: plan.id });
      break;
  }
  return Response.json({ ok: true });
});
