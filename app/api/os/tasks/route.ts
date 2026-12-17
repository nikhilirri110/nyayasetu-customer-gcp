// POST /api/os/tasks { title, matter?, assignee?, due?, detail?, priority? }: a task by hand.
// On a matter, the creator and the assignee must be on its team. The assignee
// gets an email when someone else assigns them.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import { sendEmail } from '@/lib/os/mailer';
import type { UserRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const Body = z.object({
  title: z.string().trim().min(2).max(500),
  matter: z.string().max(30).optional().default(''),
  assignee: z.string().max(30).optional().default(''),
  due: z.string().max(40).optional().default(''),
  detail: z.string().max(4000).optional().default(''),
  priority: z.enum(['high', 'normal', 'low']).default('normal'),
  origin: z.enum(['manual', 'voice']).default('manual'),
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const m = b.matter ? await teamMatter(user, b.matter) : null;
  const assignee = b.assignee || user.id;
  const who = await pb.collection('users').getOne<UserRecord & { disabled?: boolean }>(assignee).catch(() => null);
  if (!who || who.firm !== user.firm || who.disabled) throw new HttpError(400, 'Unknown person');
  if (m && (!(m.team || []).includes(who.id) || (m.walled_users || []).includes(who.id))) throw new HttpError(400, `${who.name} is not on this ${terms().matter} team`);
  const due = b.due ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(b.due) ? `${b.due}T12:00:00Z` : b.due) : null;
  if (due && !Number.isFinite(due.getTime())) throw new HttpError(400, 'That date is not valid');
  const t = await pb.collection('tasks').create({ firm: user.firm, matter: m?.id || '', title: b.title, detail: b.detail, assignee, created_by: user.id, due: due ? due.toISOString() : '', status: 'open', priority: b.priority, origin: b.origin });
  await audit({ firm: user.firm, matter: m?.id, actor: user, type: 'task.created', summary: `${user.name} added a task${assignee !== user.id ? ` for ${who.name}` : ''}: ${b.title}`.slice(0, 500), resourceType: 'task', resourceId: t.id });
  if (assignee !== user.id && who.email) {
    const base = (process.env.APP_URL || '').replace(/\/+$/, '');
    await sendEmail({ to: { address: who.email, name: who.name }, subject: `New task from ${user.name}${m ? `: ${m.name}` : ''}`.slice(0, 280), text: `${user.name} assigned you a task${m ? ` on ${m.name}` : ''}:\n\n${b.title}${base ? `\n\n${base}/today` : ''}`, html: `<p>${user.name.replace(/[<>&]/g, '')} assigned you a task${m ? ` on <b>${m.name.replace(/[<>&]/g, '')}</b>` : ''}:</p><p>${b.title.replace(/[<>&]/g, '')}</p>${base ? `<p><a href="${base}/today">Open in Nyaya Setu</a></p>` : ''}` });
  }
  return Response.json({ id: t.id });
});
