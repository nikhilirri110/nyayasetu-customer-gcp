// GET  /api/os/platform/firms/:id/billing → Stripe state for one firm: status,
//                                            next invoice, payment method, invoices
// POST /api/os/platform/firms/:id/billing
//   {action: start|sync|cancel|cancel_now|resume}            Stripe
//   {action: mode, mode: manual|stripe, stripe: keep|cancel_period_end|cancel_now}
//   {action: record_payment, ...}  a payment received outside Stripe, or a Stripe invoice paid outside Stripe
//   {action: void_payment, payment, reason}
import { z } from 'zod';
import { adminPb, handle, HttpError } from '@/lib/os/server';
import { requirePlatform } from '@/lib/os/platform';
import { billingState, cancelBilling, dashboardUrl, paymentMethodSummary, resumeBilling, startBilling, syncFirm, upcomingInvoice } from '@/lib/os/billing';
import { billingMode, fromMinor, PAYMENT_METHODS } from '@/lib/os/billing-map';
import { listPayments, recordPayment, setBillingMode, voidPayment } from '@/lib/os/billing-manual';

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requirePlatform(req);
  const { id } = await ctx.params;
  const pb = await adminPb();
  let firm: any;
  try { firm = await pb.collection('firms').getOne<any>(id); } catch { throw new HttpError(404, 'Firm not found'); }
  const state = billingState();
  const invoices = await pb.collection('billing_invoices').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: id }), sort: '-issued_at' });
  const linked = state.enabled && !!firm.stripe_subscription;
  const [upcoming, paymentMethod] = linked ? await Promise.all([upcomingInvoice(firm), paymentMethodSummary(firm)]) : [null, ''];
  return Response.json({
    state,
    mode: billingMode(firm),
    manual: { status: firm.status, plan: firm.plan || 'Pilot', price_monthly: firm.price_monthly || 0, currency: firm.currency || 'USD', paid_through: firm.renews_on || '', trial_ends: firm.trial_ends || '' },
    payments: await listPayments(id),
    billing: {
      customer: firm.stripe_customer || '', subscription: firm.stripe_subscription || '',
      status: firm.billing_status || '', collection: firm.billing_collection || '',
      amount: firm.billing_currency ? fromMinor(firm.billing_amount || 0, firm.billing_currency) : 0, currency: firm.billing_currency || '', interval: firm.billing_interval || '',
      period_end: firm.billing_period_end || '', cancel_at: firm.billing_cancel_at || '', canceled_at: firm.billing_canceled_at || '', synced: firm.billing_synced || '',
      customerUrl: firm.stripe_customer && state.enabled ? dashboardUrl(`customers/${firm.stripe_customer}`) : '',
      subscriptionUrl: firm.stripe_subscription && state.enabled ? dashboardUrl(`subscriptions/${firm.stripe_subscription}`) : '',
      upcoming, paymentMethod,
    },
    invoices: invoices.map((i) => ({
      id: i.stripe_invoice, number: i.number, status: i.status, currency: i.currency,
      total: fromMinor(i.total, i.currency), paid: fromMinor(i.amount_paid, i.currency), remaining: fromMinor(i.amount_remaining, i.currency),
      issued_at: i.issued_at, due_at: i.due_at, paid_at: i.paid_at, attempts: i.attempts, hosted_url: i.hosted_url, pdf_url: i.pdf_url,
    })),
  });
});

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), collection: z.enum(['send_invoice', 'charge_automatically']).default('send_invoice'), days_until_due: z.number().int().min(1).max(90).default(15) }),
  z.object({ action: z.enum(['sync', 'cancel', 'cancel_now', 'resume']) }),
  z.object({ action: z.literal('mode'), mode: z.enum(['manual', 'stripe']), stripe: z.enum(['keep', 'cancel_period_end', 'cancel_now']).default('keep') }),
  z.object({
    action: z.literal('record_payment'),
    amount: z.number().positive().max(100_000_000).optional(),
    currency: z.enum(['USD', 'INR']).optional(),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(200).default(''),
    received_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    note: z.string().max(2000).default(''),
    stripe_invoice: z.string().regex(/^in_[A-Za-z0-9]+$/).optional(),
  }),
  z.object({ action: z.literal('void_payment'), payment: z.string().regex(/^[a-z0-9]{1,30}$/), reason: z.string().trim().min(3).max(500) }),
]);

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = await requirePlatform(req);
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Unknown action');
  const b = parsed.data;
  const pb = await adminPb();
  try { await pb.collection('firms').getOne(id, { fields: 'id' }); } catch { throw new HttpError(404, 'Firm not found'); }
  try {
    if (b.action === 'start') await startBilling(id, { collection: b.collection, daysUntilDue: b.days_until_due });
    else if (b.action === 'sync') return Response.json({ ok: true, ...(await syncFirm(id)) });
    else if (b.action === 'cancel') await cancelBilling(id, 'period_end');
    else if (b.action === 'cancel_now') await cancelBilling(id, 'now');
    else if (b.action === 'resume') await resumeBilling(id);
    else if (b.action === 'mode') await setBillingMode(id, b.mode, b.stripe, user);
    else if (b.action === 'record_payment') await recordPayment(id, b, user);
    else if (b.action === 'void_payment') await voidPayment(id, b.payment, b.reason, user);
  } catch (e: any) {
    // Stripe's own message is the useful one (currency not supported, no payment method...).
    if (typeof e?.type === 'string' && e.type.startsWith('Stripe')) throw new HttpError(e.statusCode && e.statusCode < 500 ? 400 : 502, `Stripe: ${e.message}`);
    throw e;
  }
  return Response.json({ ok: true });
});
