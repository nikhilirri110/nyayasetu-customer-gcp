// GET /api/os/billing: the caller's firm's plan, billing status and invoices.
// Firm admins only. No card details: the payment method is brand and last four.
import { adminPb, handle, HttpError, requireUser } from '@/lib/os/server';
import { billingState, paymentMethodSummary, upcomingInvoice } from '@/lib/os/billing';
import { billingMode, fromMinor } from '@/lib/os/billing-map';
import { listPayments } from '@/lib/os/billing-manual';

export const GET = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (user.role !== 'admin') throw new HttpError(403, 'Firm admins only');
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<any>(user.firm);
  const linked = billingState().enabled && !!firm.stripe_customer;
  const invoices = await pb.collection('billing_invoices').getFullList<any>({ filter: pb.filter('firm = {:f} && status != "draft"', { f: firm.id }), sort: '-issued_at' });
  const [upcoming, paymentMethod] = linked ? await Promise.all([upcomingInvoice(firm), paymentMethodSummary(firm)]) : [null, ''];
  const mode = billingMode(firm);
  const payments = (await listPayments(firm.id)).filter((p) => !p.voided).map(({ note: _n, recorded_by: _r, void_reason: _v, ...p }) => p);
  return Response.json({
    enabled: linked,
    mode,
    manual: { price_monthly: firm.price_monthly || 0, currency: firm.currency || 'USD', paid_through: firm.renews_on || '' },
    payments,
    plan: firm.plan || 'Pilot', seats: firm.seats || 0, status: firm.status,
    billing: {
      status: firm.billing_status || '', collection: firm.billing_collection || '',
      amount: firm.billing_currency ? fromMinor(firm.billing_amount || 0, firm.billing_currency) : 0, currency: firm.billing_currency || '',
      period_end: firm.billing_period_end || '', cancel_at: firm.billing_cancel_at || '', trial_ends: firm.billing_status === 'trialing' ? firm.trial_ends : '',
      upcoming, paymentMethod,
    },
    invoices: invoices.map((i) => ({
      id: i.stripe_invoice, number: i.number, status: i.status, currency: i.currency,
      total: fromMinor(i.total, i.currency), remaining: fromMinor(i.amount_remaining, i.currency),
      issued_at: i.issued_at, due_at: i.due_at, paid_at: i.paid_at, hosted_url: i.hosted_url, pdf_url: i.pdf_url,
    })),
  });
});
