// Firm offboarding (platform owner).
// GET    /api/os/platform/firms/:id/offboard → where offboarding stands
// POST   { confirm, days }                   → export everything, then delete the firm after `days`
// POST   { action: 'retry_export' }          → build the export again (failed or expired)
// DELETE                                     → cancel before the purge
// The firm must be suspended or cancelled first, so no one is working in it.
// The export goes to the firm's admins and billing contact by email (a link
// with its own token, valid 7 days); the platform owner never downloads it.
// After the date the engine deletes every matter, person and record of the
// firm (engine/src/workflow/exit.ts); billing records stay for tax.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError } from '@/lib/os/server';
import { requirePlatform } from '@/lib/os/platform';
import { offboardAfter, offboardRefusal, OFFBOARD_DAYS } from '@/lib/os/data-exit';
import { exportView, queueExport } from '@/lib/os/data-exit-server';

async function loadFirm(id: string) {
  if (!/^[a-z0-9]{1,30}$/.test(id)) throw new HttpError(404, 'Firm not found');
  const pb = await adminPb();
  return pb.collection('firms').getOne<any>(id).catch(() => { throw new HttpError(404, 'Firm not found'); });
}

async function state(firm: any) {
  const pb = await adminPb();
  const exp = firm.offboard_export ? await pb.collection('data_exports').getOne<any>(firm.offboard_export).catch(() => null) : null;
  const holds = await pb.collection('matters').getList(1, 1, { filter: pb.filter('firm = {:f} && legal_hold = true', { f: firm.id }), fields: 'id' });
  return {
    status: firm.status, offboard_after: firm.offboard_after || '', requested_at: firm.offboard_requested_at || '', note: firm.offboard_note || '',
    purged_at: firm.purged_at || '', legal_holds: holds.totalItems, defaults: OFFBOARD_DAYS,
    export: exp ? exportView(exp) : null,
  };
}

const PLATFORM = 'CouncilGPT (platform)';

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePlatform(req);
  const { id } = await ctx.params;
  return Response.json(await state(await loadFirm(id)));
});

const Body = z.union([
  z.object({ confirm: z.string().max(300), days: z.number().int() }),
  z.object({ action: z.literal('retry_export') }),
]);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, 'Check the form');
  const pb = await adminPb();

  if ('action' in parsed.data) {
    if (!firm.offboard_after || firm.purged_at) throw new HttpError(409, 'Offboarding is not scheduled');
    const exp = await queueExport({ firm: id, scope: 'firm', purpose: 'offboarding', by: user });
    await pb.collection('firms').update(id, { offboard_export: exp.id, offboard_note: '' });
    await audit({ firm: id, actorType: 'system', actorLabel: PLATFORM, type: 'firm.offboarding_export', summary: 'CouncilGPT started the offboarding export again', resourceType: 'data_export', resourceId: exp.id });
    return Response.json(await state(await loadFirm(id)));
  }

  const { confirm, days } = parsed.data;
  const refusal = offboardRefusal(firm, confirm, days);
  if (refusal) throw new HttpError(409, refusal);
  const after = offboardAfter(days);
  const exp = await queueExport({ firm: id, scope: 'firm', purpose: 'offboarding', by: user });
  await pb.collection('firms').update(id, { offboard_after: after, offboard_requested_at: new Date().toISOString(), offboard_by: user.id, offboard_export: exp.id, offboard_note: '' });
  await audit({
    firm: id, actorType: 'system', actorLabel: PLATFORM, type: 'firm.offboarding', resourceType: 'firm', resourceId: id,
    summary: `CouncilGPT scheduled the firm's data for deletion on ${after.slice(0, 10)}, after a full export to the firm`, detail: { days, export: exp.id },
  });
  return Response.json(await state(await loadFirm(id)));
});

export const DELETE = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePlatform(req);
  const { id } = await ctx.params;
  const firm = await loadFirm(id);
  if (firm.purged_at) throw new HttpError(409, 'This firm has already been removed');
  if (!firm.offboard_after) throw new HttpError(409, 'Offboarding is not scheduled');
  const pb = await adminPb();
  await pb.collection('firms').update(id, { offboard_after: '', offboard_requested_at: '', offboard_by: '', offboard_note: '' });
  await audit({ firm: id, actorType: 'system', actorLabel: PLATFORM, type: 'firm.offboarding_cancelled', summary: 'CouncilGPT cancelled the scheduled deletion of the firm\'s data', resourceType: 'firm', resourceId: id });
  return Response.json(await state(await loadFirm(id)));
});
