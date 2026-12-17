// POST /api/os/matters/:id/events { date, kind, title, detail?, data? } -> { id }
// An event the advocate adds to the case journey by hand (a filing recorded
// by hand, an order, a client meeting). Read the journey through PocketBase
// (matter_events, the matter team's rule). Anyone on the matter team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { addEvent, manualDedupe, MANUAL_KINDS } from '@/lib/os/journey';
import { terms } from '@/lib/os/country';

const Body = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date as YYYY-MM-DD'),
  kind: z.enum(MANUAL_KINDS as [string, ...string[]]),
  title: z.string().trim().min(1).max(200),
  detail: z.string().trim().max(2000).optional().default(''),
  data: z.record(z.string(), z.unknown()).optional().default({}),
}).strict();

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (matter.status === 'archived') throw new HttpError(409, `This ${terms().matter} is archived`);
  const b = Body.parse(await jsonBody(req));
  if (JSON.stringify(b.data).length > 10000) throw new HttpError(400, 'The event details are too long');
  const { event } = await addEvent(pb, {
    firm: matter.firm, matter: matter.id, date: b.date, kind: b.kind as any, title: b.title, detail: b.detail, data: b.data,
    source: 'lawyer', status: 'confirmed', actor: user.id, dedupe: manualDedupe(),
  });
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'journey.event_added', summary: `${user.name} added "${b.title.slice(0, 80)}" (${b.date}) to the case journey`, resourceType: 'matter_event', resourceId: event.id });
  return Response.json({ id: event.id });
});
