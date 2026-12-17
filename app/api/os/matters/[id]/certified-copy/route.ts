// POST /api/os/matters/:id/certified-copy { applied_on?, ready_on?, received_on? } -> { ok, certified_copy, remedies, deadlines }
// The certified copy tracker (spec section 8). The time from applying to the
// copy being ready is excluded from the appeal period (Limitation Act s.12), so
// every outer date is computed again. An empty string clears a date. Matter team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { day } from '@/lib/os/limitation-rules';
import { addMatterEvent, outcomeOf, remediesFor, remediesWithDeadlines, syncRemedyDeadlines, type CertifiedCopy, type ClosingMatter } from '@/lib/os/closing';

const D = z.string().trim().max(40).optional();
const Body = z.object({ applied_on: D, ready_on: D, received_on: D });
const WORDS = { applied_on: 'Applied for the certified copy', ready_on: 'Certified copy ready', received_on: 'Certified copy received' } as const;

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const b = Body.parse(await jsonBody(req));
  const m0 = matter as unknown as ClosingMatter;
  const copy: CertifiedCopy = { ...(m0.certified_copy || {}) };
  const set: (keyof CertifiedCopy)[] = [];
  for (const k of ['applied_on', 'ready_on', 'received_on'] as const) {
    if (b[k] === undefined) continue;
    if (b[k] === '') { delete copy[k]; continue; }
    const d = day(b[k]);
    if (!d) throw new HttpError(400, 'That date is not valid.');
    copy[k] = d;
    set.push(k);
  }
  if (copy.applied_on && copy.ready_on && copy.ready_on < copy.applied_on) throw new HttpError(400, 'The copy cannot be ready before it was applied for.');
  if (copy.ready_on && copy.received_on && copy.received_on < copy.ready_on) throw new HttpError(400, 'The copy cannot be received before it was ready.');
  const o = outcomeOf(m0);
  if (o && copy.applied_on && copy.applied_on < o.decided_on) throw new HttpError(400, 'The copy cannot be applied for before the judgment.');
  await pb.collection('matters').update(matter.id, { certified_copy: copy });
  const m = { ...m0, certified_copy: copy };
  const remedies = remediesFor(m);
  const deadlines = o ? await syncRemedyDeadlines(pb, m, remedies, user.id) : [];
  for (const k of set) {
    await addMatterEvent(pb, { firm: matter.firm, matter: matter.id, date: copy[k]!, kind: 'other', title: WORDS[k], source: 'lawyer', status: 'confirmed', actor: user.id, data: { certified_copy: k }, dedupe: `copy:${k}` });
  }
  await audit({ firm: user.firm, matter: matter.id, actor: user, type: 'matter.certified_copy', summary: `${user.name} updated the certified copy dates for ${matter.name}`.slice(0, 500), resourceType: 'matter', resourceId: matter.id, detail: { ...copy } });
  return Response.json({ ok: true, certified_copy: copy, remedies: remediesWithDeadlines(remedies, deadlines), deadlines });
});
