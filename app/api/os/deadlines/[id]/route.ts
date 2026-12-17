// PATCH /api/os/deadlines/:id { action: confirm | met | missed | waived | reopen, due?, title?, court? }
// confirm: a lawyer checked a date Nyaya Setu took from a document, email or note
// (until then it shows as unconfirmed). Matter team only.
// POST /api/os/deadlines/:id/calendar lives in ./calendar.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser, teamMatter } from '@/lib/os/server';
import type { DeadlineRecord } from '@/lib/os/types';

const Body = z.object({
  action: z.enum(['confirm', 'met', 'missed', 'waived', 'reopen', 'edit']),
  due: z.string().max(40).optional(),
  title: z.string().trim().min(2).max(500).optional(),
  court: z.string().max(500).optional(),
});

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const b = Body.parse(await req.json());
  const pb = await adminPb();
  const d = await pb.collection('deadlines').getOne<DeadlineRecord>(id).catch(() => null);
  if (!d) throw new HttpError(404, 'Not found');
  const m = await teamMatter(user, d.matter);
  const patch: Record<string, unknown> = {};
  if (b.due) {
    const due = new Date(/^\d{4}-\d{2}-\d{2}$/.test(b.due) ? `${b.due}T12:00:00Z` : b.due);
    if (!Number.isFinite(due.getTime())) throw new HttpError(400, 'That date is not valid');
    patch.due = due.toISOString();
    patch.reminders_sent = [];
  }
  if (b.title) patch.title = b.title;
  if (b.court !== undefined) patch.court = b.court;
  if (b.action === 'confirm' || b.due) { patch.verified_by = user.id; patch.verified_at = new Date().toISOString(); }
  if (['met', 'missed', 'waived'].includes(b.action)) patch.status = b.action;
  if (b.action === 'reopen') patch.status = 'open';
  await pb.collection('deadlines').update(d.id, patch);
  await audit({ firm: user.firm, matter: m.id, actor: user, type: 'deadlines.updated', summary: `${user.name} ${b.action === 'confirm' ? 'confirmed' : b.action === 'edit' ? 'changed' : `marked ${b.action}`}: ${d.title}`.slice(0, 500), resourceType: 'deadline', resourceId: d.id, detail: { action: b.action, ...(b.due ? { due: patch.due } : {}) } });
  return Response.json({ ok: true });
});
