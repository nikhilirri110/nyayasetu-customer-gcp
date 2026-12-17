// POST /api/os/matters/:id/deadlines/:did { action: 'confirm', due? } -> { ok, deadline }
// The advocate checked a date Nyaya Setu computed (an appeal or follow-up deadline,
// "Nyaya Setu's calculation") and confirms it, optionally with their own date. From
// then on it is treated as certain. Matter team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { day } from '@/lib/os/limitation-rules';
import { addMatterEvent, dueAt } from '@/lib/os/closing';

const Body = z.object({ action: z.literal('confirm'), due: z.string().trim().max(40).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string; did: string }> }) => {
  const { id, did } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const b = Body.parse(await jsonBody(req));
  const d = await pb.collection('deadlines').getOne<any>(did).catch(() => null);
  if (!d || d.matter !== matter.id) throw new HttpError(404, 'Not found');
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { confirmed: true, verified_by: user.id, verified_at: now };
  if (b.due) {
    const due = day(b.due);
    if (!due) throw new HttpError(400, 'That date is not valid.');
    patch.due = dueAt(due);
    patch.reminders_sent = [];
  }
  const saved = await pb.collection('deadlines').update<any>(d.id, patch);
  const date = day(saved.due) || day(d.due) || now.slice(0, 10);
  await addMatterEvent(pb, {
    firm: matter.firm, matter: matter.id, date, kind: 'deadline_set', title: String(d.title || 'Deadline').replace(/^Last day: /, 'Last day for '),
    detail: `${b.due ? 'Date set' : 'Confirmed'} by ${user.name}.${d.due_text ? ` ${d.due_text}` : ''}`, source: 'lawyer', status: 'confirmed', actor: user.id,
    refs: { deadline: d.id }, data: { rule: d.rule || '' }, dedupe: `deadline:${d.id}`,
  });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'deadlines.confirmed', summary: `${user.name} confirmed: ${d.title}`.slice(0, 500), resourceType: 'deadline', resourceId: d.id, detail: { rule: d.rule || '', ...(b.due ? { due: patch.due } : {}) } });
  return Response.json({ ok: true, deadline: saved });
});
