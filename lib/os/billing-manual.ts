// (server-only) Manual billing: the platform owner's override of Stripe.
//
// - Switch a firm to manual billing: Stripe stops governing its access, and its
//   Stripe subscription can be kept, ended at period end or ended now.
// - Record a payment received outside Stripe (bank transfer, UPI, cheque...).
//   It moves the firm's "paid through" date (renews_on) and counts as collected
//   revenue.
// - Mark an open Stripe invoice as paid outside Stripe: Stripe records it as
//   paid out of band, so Stripe and the app agree and Stripe stops chasing it.
// Payments are never deleted; a mistake is voided with a reason. Every action
// is on the firm's audit trail.
import Stripe from 'stripe';
import { adminPb, audit, HttpError } from './server';
import { applyInvoice, applySubscription, billingState, stripe } from './billing';
import { billingMode, firmStatusFor, fromMinor, oneMonthFrom, PAYMENT_METHOD_LABEL, toMinor, type BillingMode } from './billing-map';
import { lockPeopleForStatus } from './platform';
import type { UserRecord } from './types';

const actor = { actorType: 'system' as const, actorLabel: 'CouncilGPT (platform)' };
const day = (d: Date) => d.toISOString().slice(0, 10);
const pbDay = (s: string) => `${s.slice(0, 10)} 12:00:00.000Z`;

async function getFirm(id: string): Promise<any> {
  const pb = await adminPb();
  try { return await pb.collection('firms').getOne<any>(id); } catch { throw new HttpError(404, 'Firm not found'); }
}

export async function setBillingMode(firmId: string, mode: BillingMode, stripeAction: 'keep' | 'cancel_period_end' | 'cancel_now', by: UserRecord) {
  const firm = await getFirm(firmId);
  const pb = await adminPb();
  const before = billingMode(firm);
  if (mode === 'stripe' && !billingState().enabled) throw new HttpError(400, 'Stripe is not set up on this server, so it cannot bill this firm');
  // Set the mode first, so a cancellation webhook arriving meanwhile does not sign the firm out.
  await pb.collection('firms').update(firm.id, { billing_mode: mode });
  let note = '';
  if (mode === 'stripe' && before !== 'stripe' && firm.stripe_subscription) {
    // Back to Stripe: take its current state, and let access follow it again.
    // While the firm was billed by hand Stripe's status may have moved without touching access.
    await applySubscription(await stripe().subscriptions.retrieve(firm.stripe_subscription));
    const now = await getFirm(firm.id);
    const live = !['canceled', 'incomplete_expired'].includes(now.billing_status);
    // An ended subscription leaves access alone: the next step is starting a new one.
    const target = live ? firmStatusFor(now.billing_status, { suspendUnpaid: process.env.STRIPE_SUSPEND_UNPAID === '1' }) : null;
    if (target && target !== now.status) {
      await pb.collection('firms').update(firm.id, { status: target });
      const locked = await lockPeopleForStatus(firm.id, now.status, target);
      note = `; Stripe subscription ${now.billing_status}, firm ${target}${locked ? ` (${locked})` : ''}`;
    } else if (!live) note = '; no live Stripe subscription, start billing to invoice the firm';
  } else if (mode === 'stripe' && before !== 'stripe') note = '; no Stripe subscription yet, start billing to invoice the firm';
  if (mode === 'manual' && firm.stripe_subscription && !['canceled', 'incomplete_expired'].includes(firm.billing_status) && stripeAction !== 'keep') {
    const s = stripe();
    const sub = stripeAction === 'cancel_now'
      ? await s.subscriptions.cancel(firm.stripe_subscription, { invoice_now: false, prorate: false })
      : await s.subscriptions.update(firm.stripe_subscription, { cancel_at_period_end: true });
    await applySubscription(sub);
    note = stripeAction === 'cancel_now' ? '; Stripe subscription ended now' : '; Stripe subscription ends at the close of its period';
  }
  if (before !== mode || note) {
    await audit({ firm: firm.id, ...actor, type: 'billing.mode', summary: `${by.name || 'Nyaya Setu'} switched billing to ${mode === 'manual' ? 'manual (outside Stripe)' : 'Stripe'}${note}`, resourceType: 'firm', resourceId: firm.id });
  }
}

export interface PaymentInput {
  amount?: number; currency?: string; method: string; reference?: string; received_at?: string;
  period_end?: string; note?: string; stripe_invoice?: string;
}

export async function recordPayment(firmId: string, p: PaymentInput, by: UserRecord) {
  const firm = await getFirm(firmId);
  const pb = await adminPb();
  const received = p.received_at ? p.received_at.slice(0, 10) : day(new Date());
  if (received > day(new Date(Date.now() + 86_400_000))) throw new HttpError(400, 'The payment date is in the future');
  let amount: number, currency: string, periodStart = '', periodEnd = '';

  if (p.stripe_invoice) {
    // Override: settle a Stripe invoice that was paid outside Stripe.
    let inv: Stripe.Invoice;
    try { inv = await stripe().invoices.retrieve(p.stripe_invoice); } catch { throw new HttpError(404, 'Stripe invoice not found'); }
    const customer = typeof inv.customer === 'string' ? inv.customer : inv.customer?.id;
    if (!firm.stripe_customer || customer !== firm.stripe_customer) throw new HttpError(400, 'That invoice belongs to another customer');
    // A draft is finalised and paid in one step (Stripe drafts wait about an hour otherwise).
    if (inv.status !== 'open' && inv.status !== 'draft') throw new HttpError(400, `That invoice is ${inv.status}, not open`);
    amount = inv.status === 'draft' ? inv.amount_due : inv.amount_remaining;
    currency = inv.currency.toUpperCase();
    const paid = await stripe().invoices.pay(inv.id!, { paid_out_of_band: true });
    await applyInvoice(paid);
    // The subscription period is on the line; the invoice's own period is a single moment on a first invoice.
    const period = inv.lines?.data?.[0]?.period || { start: inv.period_start, end: inv.period_end };
    periodStart = period.start ? new Date(period.start * 1000).toISOString() : '';
    periodEnd = period.end ? new Date(period.end * 1000).toISOString() : '';
  } else {
    if (!(p.amount && p.amount > 0)) throw new HttpError(400, 'Enter the amount received');
    currency = (p.currency || firm.currency || 'USD').toUpperCase();
    if (!['USD', 'INR'].includes(currency)) throw new HttpError(400, 'Currency must be USD or INR');
    amount = toMinor(p.amount, currency);
    // Covers from the current paid-through date to the chosen end, one month by default. A late
    // payment starts where the last one ended, so the days in arrears are billed, not forgiven.
    // A firm with no paid-through date yet starts on the payment date.
    const from = firm.renews_on ? String(firm.renews_on).slice(0, 10) : received;
    periodStart = pbDay(from);
    periodEnd = p.period_end ? pbDay(p.period_end) : pbDay(day(oneMonthFrom(new Date(`${from}T12:00:00Z`))));
    if (periodEnd.slice(0, 10) <= from) throw new HttpError(400, 'The paid-through date must be after the period start');
  }

  const rec = await pb.collection('billing_payments').create<any>({
    firm: firm.id, amount, currency, method: p.stripe_invoice ? (p.method || 'other') : p.method,
    reference: (p.reference || '').slice(0, 200), received_at: pbDay(received),
    period_start: periodStart, period_end: periodEnd, note: (p.note || '').slice(0, 2000),
    stripe_invoice: p.stripe_invoice || '', recorded_by: by.id, voided: false,
    // What the paid-through date was before this payment, so voiding it can put it back.
    renews_before: firm.renews_on || '',
  });

  // A manual payment extends what the firm has paid for (never shortens it).
  if (!p.stripe_invoice && periodEnd && (!firm.renews_on || periodEnd.slice(0, 10) > String(firm.renews_on).slice(0, 10))) {
    await pb.collection('firms').update(firm.id, { renews_on: periodEnd });
  }
  const what = `${fromMinor(amount, currency)} ${currency} by ${PAYMENT_METHOD_LABEL[p.method] || p.method}${p.reference ? ` (ref ${p.reference.slice(0, 60)})` : ''}`;
  await audit({
    firm: firm.id, ...actor, type: 'billing.payment_recorded',
    summary: p.stripe_invoice ? `${by.name || 'Nyaya Setu'} marked Stripe invoice ${p.stripe_invoice} paid outside Stripe: ${what}` : `${by.name || 'Nyaya Setu'} recorded a payment of ${what}, paid through ${periodEnd.slice(0, 10)}`,
    resourceType: 'firm', resourceId: firm.id,
  });
  return rec;
}

export async function voidPayment(firmId: string, paymentId: string, reason: string, by: UserRecord) {
  const pb = await adminPb();
  let pay: any;
  try { pay = await pb.collection('billing_payments').getOne<any>(paymentId); } catch { throw new HttpError(404, 'Payment not found'); }
  if (pay.firm !== firmId) throw new HttpError(404, 'Payment not found');
  if (pay.voided) throw new HttpError(409, 'Already voided');
  if (pay.stripe_invoice) throw new HttpError(400, 'This payment settled a Stripe invoice, which cannot be reopened. Issue a credit note in Stripe instead.');
  if (!reason.trim()) throw new HttpError(400, 'Give a reason');
  await pb.collection('billing_payments').update(pay.id, { voided: true, void_reason: reason.slice(0, 500), voided_at: new Date().toISOString() });
  // Pull the paid-through date back to the latest remaining payment, or, with none left, to
  // what it was before the first payment recorded by hand.
  const firm = await getFirm(firmId);
  if (pay.period_end && String(firm.renews_on || '').slice(0, 10) === String(pay.period_end).slice(0, 10)) {
    const manual = pb.filter('firm = {:f} && stripe_invoice = ""', { f: firmId });
    const rest = await pb.collection('billing_payments').getList<any>(1, 1, { filter: `${manual} && voided = false`, sort: '-period_end' });
    const first = rest.items[0] ? null : (await pb.collection('billing_payments').getList<any>(1, 1, { filter: manual, sort: 'created' })).items[0] || pay;
    await pb.collection('firms').update(firmId, { renews_on: rest.items[0]?.period_end || first?.renews_before || '' });
  }
  await audit({ firm: firmId, ...actor, type: 'billing.payment_voided', summary: `${by.name || 'Nyaya Setu'} voided a payment of ${fromMinor(pay.amount, pay.currency)} ${pay.currency}: ${reason.slice(0, 200)}`, resourceType: 'firm', resourceId: firmId });
}

export async function listPayments(firmId: string) {
  const pb = await adminPb();
  const rows = await pb.collection('billing_payments').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firmId }), sort: '-received_at,-created', expand: 'recorded_by', fields: 'id,amount,currency,method,reference,received_at,period_start,period_end,note,stripe_invoice,voided,void_reason,expand.recorded_by.name' });
  return rows.map((r) => ({
    id: r.id, amount: fromMinor(r.amount, r.currency), currency: r.currency, method: r.method, methodLabel: PAYMENT_METHOD_LABEL[r.method] || r.method,
    reference: r.reference, received_at: r.received_at, period_start: r.period_start, period_end: r.period_end, note: r.note,
    stripe_invoice: r.stripe_invoice, voided: r.voided, void_reason: r.void_reason, recorded_by: r.expand?.recorded_by?.name || '',
  }));
}
