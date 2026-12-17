// POST /api/os/issues/:id — lawyer judgment on an issue.
// { action: 'resolve' | 'accept' | 'dismiss' | 'reopen' | 'assign', resolution?, reading?, assignee? }
import { z } from 'zod';
import { adminPb, requireMatter, audit, handle, HttpError } from '@/lib/os/server';
import { terms } from '@/lib/os/country';

const Body = z.object({
  action: z.enum(['resolve', 'accept', 'dismiss', 'reopen', 'assign']),
  resolution: z.string().max(4000).default(''),
  reading: z.string().optional(),
  assignee: z.string().optional(),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const pb0 = await adminPb();
  const issue = await pb0.collection('issues').getOne<any>(id).catch(() => { throw new HttpError(404, 'Issue not found'); });
  const { user, pb, matter } = await requireMatter(req, issue.matter);
  const b = Body.parse(await req.json());
  const now = new Date().toISOString();
  if (['resolve', 'accept', 'dismiss'].includes(b.action) && user.role === 'paralegal') throw new HttpError(403, `Judgment calls are made by lawyers on the ${terms().matter}`);
  const text = [b.reading ? `Adopted reading: ${b.reading}.` : '', b.resolution].filter(Boolean).join(' ');
  let patch: any;
  let summary: string;
  switch (b.action) {
    case 'resolve':
      if (!text) throw new HttpError(400, 'Record the decision');
      patch = { status: 'resolved', resolution: text, resolved_by: user.id, resolved_at: now };
      summary = `${user.name} decided “${issue.title}”: ${text}`;
      break;
    case 'accept':
      patch = { status: 'accepted', resolution: text || 'Risk accepted as reported', resolved_by: user.id, resolved_at: now };
      summary = `${user.name} accepted “${issue.title}”`;
      break;
    case 'dismiss':
      patch = { status: 'dismissed', resolution: text || 'Not an issue for this transaction', resolved_by: user.id, resolved_at: now };
      summary = `${user.name} dismissed “${issue.title}”${text ? `: ${text}` : ''}`;
      break;
    case 'reopen':
      patch = { status: 'open', resolution: '', resolved_by: '', resolved_at: '' };
      summary = `${user.name} reopened “${issue.title}”`;
      break;
    case 'assign':
      if (!b.assignee || !(matter.team || []).includes(b.assignee)) throw new HttpError(400, `Assign to someone on the ${terms().matter} team`);
      patch = { assignee: b.assignee };
      summary = `${user.name} assigned “${issue.title}”`;
      break;
  }
  await pb.collection('issues').update(issue.id, patch);
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: `issue.${b.action}`, summary, resourceType: 'issue', resourceId: issue.id });
  return Response.json({ ok: true });
});
