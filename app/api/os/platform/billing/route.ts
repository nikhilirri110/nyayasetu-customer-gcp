// GET  /api/os/platform/billing → revenue analytics (MRR, collected, outstanding,
//                                  churn, failed payments) and whether Stripe is set up
// POST /api/os/platform/billing {action: 'sync_all'} → re-read every billed firm from Stripe
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { requirePlatform } from '@/lib/os/platform';
import { billingState, syncFirm } from '@/lib/os/billing';
import { revenueOverview } from '@/lib/os/billing-analytics';

export const GET = handle(async (req: Request) => {
  await requirePlatform(req);
  return Response.json({ state: billingState(), ...(await revenueOverview()) });
});

export const POST = handle(async (req: Request) => {
  await requirePlatform(req);
  const b = z.object({ action: z.literal('sync_all') }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, 'Unknown action');
  const pb = await adminPb();
  const firms = await pb.collection('firms').getFullList<any>({ filter: 'stripe_customer != ""', fields: 'id,name' });
  const failed: string[] = [];
  let invoices = 0;
  for (const f of firms) {
    try { invoices += (await syncFirm(f.id)).invoices; } catch (e: any) { failed.push(`${f.name}: ${e?.message || e}`); }
  }
  // A full sync repairs whatever failed webhooks would have applied.
  if (!failed.length) {
    const stale = await pb.collection('billing_events').getFullList<any>({ filter: 'state = "failed"', fields: 'id' });
    for (const e of stale) await pb.collection('billing_events').update(e.id, { state: 'resolved' });
  }
  return Response.json({ ok: !failed.length, firms: firms.length, invoices, failed });
});
