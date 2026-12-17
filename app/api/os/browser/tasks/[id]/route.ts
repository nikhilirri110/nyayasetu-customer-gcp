// POST /api/os/browser/tasks/:id: answer Nyaya Setu while it works in a browser.
//   { action: approve | deny | answer | resume | stop, note? }
// approve/deny: a click it stopped for (submit, pay, file, send, agree).
// answer: a question it asked. resume: "done, carry on" after a takeover.
// The task's owner, or anyone on the team of the task's matter.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { assertBrowser, canUseTask } from '@/lib/os/browser-server';

const Body = z.object({ action: z.enum(['approve', 'deny', 'answer', 'resume', 'stop']), note: z.string().max(1000).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  await assertBrowser(user);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const task = await pb.collection('browser_tasks').getOne<any>(id).catch(() => null);
  if (!task || !(await canUseTask(user, task))) throw new HttpError(404, 'Task not found');
  if (!['queued', 'running', 'waiting'].includes(task.status)) throw new HttpError(409, 'This task has ended.');
  const r = await quick<{ ok: boolean; message?: string }>('browse_control', user, { task: id, action: b.action, note: b.note });
  if (b.action === 'approve' || b.action === 'deny' || b.action === 'stop') {
    const did = b.action === 'approve' ? 'approved' : b.action === 'deny' ? 'declined' : 'stopped';
    await audit({ firm: user.firm, matter: task.matter || undefined, actor: user, type: `browser.${did}`, summary: `${user.name} ${did}${b.action === 'stop' ? ` Nyaya Setu's browser task: ${String(task.goal).slice(0, 160)}` : `: ${String(task.ask?.message || '').slice(0, 200)}`}`, resourceType: 'browser_task', resourceId: id });
  }
  return Response.json(r);
});
