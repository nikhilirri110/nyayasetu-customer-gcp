// PATCH /api/os/tasks/:id { status?, title?, due?, assignee? }: the assignee,
// the creator or anyone on the task's matter team.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import type { MatterRecord, TaskRecord, UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const Body = z.object({
  status: z.enum(['open', 'done', 'cancelled']).optional(),
  title: z.string().trim().min(2).max(500).optional(),
  due: z.string().max(40).optional(),
  assignee: z.string().max(30).optional(),
});

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const t = await pb.collection('tasks').getOne<TaskRecord>(id).catch(() => null);
  if (!t || t.firm !== user.firm) throw new HttpError(404, 'Task not found');
  const m = t.matter ? await pb.collection('matters').getOne<MatterRecord>(t.matter).catch(() => null) : null;
  const onTeam = !!m && (m.team || []).includes(user.id) && !(m.walled_users || []).includes(user.id);
  if (t.assignee !== user.id && t.created_by !== user.id && !onTeam) throw new HttpError(404, 'Task not found');
  const patch: Record<string, unknown> = {};
  if (b.status) { patch.status = b.status; patch.done_at = b.status === 'done' ? new Date().toISOString() : ''; }
  if (b.title) patch.title = b.title;
  if (b.due !== undefined) {
    const d = b.due ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(b.due) ? `${b.due}T12:00:00Z` : b.due) : null;
    if (d && !Number.isFinite(d.getTime())) throw new HttpError(400, 'That date is not valid');
    patch.due = d ? d.toISOString() : '';
  }
  if (b.assignee) {
    const who = await pb.collection('users').getOne<UserRecord>(b.assignee).catch(() => null);
    if (!who || who.firm !== user.firm || (m && (!(m.team || []).includes(who.id) || (m.walled_users || []).includes(who.id)))) throw new HttpError(400, `The owner must be on the ${terms().matter} team`);
    patch.assignee = who.id;
  }
  await pb.collection('tasks').update(t.id, patch);
  if (b.status === 'done' || b.status === 'cancelled') await audit({ firm: user.firm, matter: t.matter || undefined, actor: user, type: `task.${b.status}`, summary: `${user.name} ${b.status === 'done' ? 'completed' : 'cancelled'} a task: ${t.title}`.slice(0, 500), resourceType: 'task', resourceId: t.id });
  return Response.json({ ok: true });
});
