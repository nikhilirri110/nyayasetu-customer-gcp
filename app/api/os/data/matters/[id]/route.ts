// PATCH /api/os/data/matters/:id (firm admins, not walled from the matter)
//   { action: 'delete', confirm }  soft delete: the matter disappears for everyone
//                                  at once; restorable for 30 days, then the engine
//                                  removes it for good (engine/src/workflow/exit.ts)
//   { action: 'restore' }          back to the status it had
//   { action: 'hold', note? }      legal hold: blocks deleting and purging
//   { action: 'release' }          lift the hold
// The firm admin need not be on the matter team: deleting reveals nothing of it.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { adminRefusal, deletePatch, GRACE_DAYS, holdPatch, restorePatch } from '@/lib/os/data-exit';
import { loadMatter } from '@/lib/os/data-exit-server';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), confirm: z.string().max(500) }),
  z.object({ action: z.literal('restore') }),
  z.object({ action: z.literal('hold'), note: z.string().max(1000).optional() }),
  z.object({ action: z.literal('release') }),
]);

const day = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user } = await requireUser(req);
  const m = await loadMatter(id);
  const refusal = adminRefusal(user, m);
  if (refusal) {
    if (refusal.includes('ethical wall')) await audit({ firm: user.firm, matter: m.id, actor: user, type: 'access.denied', summary: `${user.name} blocked by ethical wall` });
    throw new HttpError(refusal === 'Matter not found' ? 404 : 403, refusal);
  }
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, 'Unknown action');
  const b = parsed.data;
  const pb = await adminPb();
  const base = { firm: user.firm, matter: m.id, actor: user, resourceType: 'matter', resourceId: m.id };

  if (b.action === 'delete') {
    const patch = deletePatch(m, user, b.confirm);
    await pb.collection('matters').update(m.id, patch);
    await audit({ ...base, type: 'matter.deleted', summary: `Deleted ${m.name}. It can be restored until ${day(patch.purge_after)}`, detail: { from: patch.deleted_from, purge_after: patch.purge_after, grace_days: GRACE_DAYS } });
    return Response.json({ id: m.id, status: patch.status, purge_after: patch.purge_after });
  }
  if (b.action === 'restore') {
    const patch = restorePatch(m);
    await pb.collection('matters').update(m.id, patch);
    await audit({ ...base, type: 'matter.restored', summary: `Restored ${m.name} (${String(patch.status).replace('_', ' ')})`, detail: { to: patch.status } });
    return Response.json({ id: m.id, status: patch.status });
  }
  const on = b.action === 'hold';
  const patch = holdPatch(m, user, on, on ? (b as { note?: string }).note || '' : '');
  await pb.collection('matters').update(m.id, patch);
  await audit({ ...base, type: on ? 'matter.legal_hold_on' : 'matter.legal_hold_off', summary: on ? `Placed ${m.name} on legal hold` : `Lifted the legal hold on ${m.name}`, detail: on ? { note: patch.legal_hold_note } : {} });
  return Response.json({ id: m.id, legal_hold: on });
});
