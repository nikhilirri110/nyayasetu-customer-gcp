// POST /api/os/matters/:id/tabular — start a tabular review (documents × questions).
// Runs as its own short follow-up plan so it can proceed alongside the main plan.
import { z } from 'zod';
import { requireMatter, audit, handle } from '@/lib/os/server';
import { terms } from '@/lib/os/country';

const Body = z.object({
  title: z.string().min(2).max(200),
  columns: z.array(z.object({ key: z.string().regex(/^[a-z0-9_]{1,40}$/), question: z.string().min(4).max(400), type: z.enum(['yes_no', 'text', 'date', 'amount']) })).min(1).max(12),
  source_ids: z.array(z.string()).optional(),
  fast_screen: z.boolean().optional(),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id, { roles: ['partner', 'associate', 'admin', 'paralegal'] });
  const b = Body.parse(await req.json());
  const plan = await pb.collection('plans').create({
    matter: matter.id, kind: 'followup', objective: `Tabular review: ${b.title}`, status: 'running', requested_by: user.id, approved_by: user.id,
    approved_at: new Date().toISOString(), version: 1, summary: `${b.columns.length} questions across ${b.source_ids?.length || 'all'} documents${b.fast_screen ? ' (fast screen)' : ''}.`,
  });
  await pb.collection('plan_steps').create({
    plan: plan.id, matter: matter.id, key: 'grid', seq: 0, title: `Fill the grid: ${b.title}`, description: 'Answer each question for each document; tie every answer to a verified quote.',
    capability: 'tabular.review', params: b, depends_on: [], risk_class: 1,
    policy_decision: { risk_class: 1, rule: 'automatic', reason: `Internal derivation, permitted automatically under ${terms().matter} policy.`, policy_ref: 'execution_policy.class_1', evaluated_at: new Date().toISOString() },
    requires_approval: false, status: 'queued', progress: 0, attempts: 0, idempotency_key: `${matter.firm}:${matter.id}:${plan.id}:grid:v1`,
  });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'tabular.started', summary: `Started tabular review "${b.title}" (${b.columns.length} questions)`, resourceType: 'plan', resourceId: plan.id });
  return Response.json({ plan: plan.id });
});
