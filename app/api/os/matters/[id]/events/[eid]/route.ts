// POST /api/os/matters/:id/events/:eid { action: 'confirm'|'dismiss'|'edit', date?, title?, detail?, data? } -> { ok, event }
// The advocate decides on a journey event: confirm a suggestion ("possibly
// adjourned", a result read from a court site), dismiss it, or edit any event
// (date, title, text, details). Every change keeps the earlier version in
// `history`; an edited suggestion counts as confirmed. Anyone on the team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { editEvent } from '@/lib/os/journey';
import type { MatterEventRecord } from '@/lib/os/types';
import { terms } from '@/lib/os/country';

const Body = z.object({
  action: z.enum(['confirm', 'dismiss', 'edit']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date as YYYY-MM-DD').optional(),
  title: z.string().trim().min(1).max(200).optional(),
  detail: z.string().trim().max(2000).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string; eid: string }> }) => {
  const { id, eid } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived`);
  const b = Body.parse(await jsonBody(req));
  const ev = /^[a-z0-9]{1,30}$/.test(eid) ? await pb.collection('matter_events').getOne<MatterEventRecord>(eid).catch(() => null) : null;
  if (!ev || ev.matter !== matter.id) throw new HttpError(404, `That event is not on this ${terms().matter}`);
  if (b.data && JSON.stringify(b.data).length > 10000) throw new HttpError(400, 'The event details are too long');
  let next: MatterEventRecord;
  if (b.action === 'confirm') {
    if (ev.status === 'confirmed') return Response.json({ ok: true, event: ev });
    next = await editEvent(pb, ev, { status: 'confirmed' }, user.id);
  } else if (b.action === 'dismiss') {
    if (ev.status === 'dismissed') return Response.json({ ok: true, event: ev });
    next = await editEvent(pb, ev, { status: 'dismissed' }, user.id);
  } else {
    if (b.date === undefined && b.title === undefined && b.detail === undefined && b.data === undefined) throw new HttpError(400, 'Nothing to change');
    next = await editEvent(pb, ev, { date: b.date, title: b.title, detail: b.detail, data: b.data !== undefined ? { ...(ev.data || {}), ...b.data } : undefined, ...(ev.status === 'suggested' ? { status: 'confirmed' as const } : {}) }, user.id);
  }
  const verb = { confirm: 'confirmed', dismiss: 'dismissed', edit: 'edited' }[b.action];
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: `journey.event_${verb}`, summary: `${user.name} ${verb} "${ev.title.slice(0, 80)}" on the case journey`, resourceType: 'matter_event', resourceId: ev.id });
  return Response.json({ ok: true, event: next });
});
