// (server-only) Revenue analytics for the platform owner, from the local copy
// of Stripe state (firms.billing_*, billing_invoices, billing_events) and the
// payments recorded by hand for firms billed outside Stripe (billing_payments).
// Amounts stay in their own currency: INR and USD are never added together.
import { adminPb } from './server';
import { billingMode, fromMinor, monthlyAmount, toMinor } from './billing-map';

const DAY = 86_400_000;
const at = (s?: string) => (s ? Date.parse(String(s).replace(' ', 'T')) || 0 : 0);
type ByCurrency = Record<string, number>;
const add = (m: ByCurrency, c: string, v: number) => { if (c && v) m[c] = (m[c] || 0) + v; };
const major = (m: ByCurrency): ByCurrency => Object.fromEntries(Object.entries(m).map(([c, v]) => [c, Math.round(fromMinor(v, c) * 100) / 100]));

/** Subscriptions that bring in revenue (past_due still counts until it is cancelled). */
const PAYING = new Set(['active', 'past_due']);

export interface FirmBilling { billing_mode?: string; price_monthly?: number; currency?: string; renews_on?: string; id: string; name: string; billing_status: string; billing_amount: number; billing_currency: string; billing_interval: string; billing_period_end: string; billing_cancel_at: string; billing_canceled_at: string; stripe_subscription: string; status: string }
export interface Invoice { firm: string; status: string; currency: string; amount_due: number; amount_paid: number; amount_remaining: number; issued_at: string; due_at: string; paid_at: string; attempts: number }
export interface Payment { firm: string; amount: number; currency: string; received_at: string; voided: boolean; stripe_invoice: string }
export interface BillingEvent { type: string; firm: string; amount: number; currency: string; state: string; created: string; stripe_created: string }

/** Pure: everything on the revenue panel from firms, invoices and events. */
export function computeRevenue(firms: FirmBilling[], invoices: Invoice[], events: BillingEvent[], now = Date.now(), payments: Payment[] = []) {
  const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1);
  const mrr: ByCurrency = {}, trialMrr: ByCurrency = {}, scheduledLoss: ByCurrency = {};
  let paying = 0, trialing = 0, pastDue = 0, unpaid = 0, cancelling = 0;
  let manualPaying = 0, manualDue = 0;
  for (const f of firms) {
    if (billingMode(f) === 'manual') {
      // Billed by hand: the agreed monthly price, while the firm is active.
      const cur = (f.currency || 'USD').toUpperCase();
      const m = toMinor(Number(f.price_monthly || 0), cur);
      if (!m) continue;
      if (f.status === 'active') {
        paying += 1; manualPaying += 1; add(mrr, cur, m);
        if (f.renews_on && at(f.renews_on) < now) manualDue += 1;
      }
      if (f.status === 'trial') { trialing += 1; add(trialMrr, cur, m); }
      continue;
    }
    if (!f.stripe_subscription && !f.billing_status) continue;
    const m = monthlyAmount(Number(f.billing_amount || 0), f.billing_interval || 'month');
    if (PAYING.has(f.billing_status)) { paying += 1; add(mrr, f.billing_currency, m); }
    if (f.billing_status === 'trialing') { trialing += 1; add(trialMrr, f.billing_currency, m); }
    if (f.billing_status === 'past_due') pastDue += 1;
    if (f.billing_status === 'unpaid') unpaid += 1;
    if (f.billing_cancel_at && f.billing_status !== 'canceled') { cancelling += 1; add(scheduledLoss, f.billing_currency, m); }
  }

  // Churn this month: subscriptions that ended since the 1st, valued at their last amount.
  // A firm moved to manual billing kept paying (counted above), so its ended subscription is not churn.
  const churned = firms.filter((f) => billingMode(f) === 'stripe' && f.billing_status === 'canceled' && at(f.billing_canceled_at) >= monthStart);
  const churnedMrr: ByCurrency = {};
  for (const f of churned) add(churnedMrr, f.billing_currency, monthlyAmount(Number(f.billing_amount || 0), f.billing_interval || 'month'));
  const startOfMonthPaying = paying + churned.length;

  const collected30: ByCurrency = {}, collectedMonth: ByCurrency = {}, outstanding: ByCurrency = {}, overdue: ByCurrency = {};
  let openCount = 0, overdueCount = 0;
  for (const i of invoices) {
    const paidAt = at(i.paid_at);
    if (i.status === 'paid' && paidAt) {
      if (paidAt >= now - 30 * DAY) add(collected30, i.currency, i.amount_paid);
      if (paidAt >= monthStart) add(collectedMonth, i.currency, i.amount_paid);
    }
    if (i.status === 'open') {
      openCount += 1; add(outstanding, i.currency, i.amount_remaining);
      if (at(i.due_at) && at(i.due_at) < now) { overdueCount += 1; add(overdue, i.currency, i.amount_remaining); }
    }
  }

  // Payments recorded by hand (those that settled a Stripe invoice are already in the invoices).
  const manual = payments.filter((p) => !p.voided && !p.stripe_invoice);
  const collectedManual: ByCurrency = {};
  for (const p of manual) {
    const t = at(p.received_at);
    if (t >= now - 30 * DAY) { add(collected30, p.currency, p.amount); add(collectedManual, p.currency, p.amount); }
    if (t >= monthStart) add(collectedMonth, p.currency, p.amount);
  }

  // Twelve months of collected revenue, by month paid and currency.
  const months: { month: string; [currency: string]: number | string }[] = [];
  const d = new Date(monthStart);
  for (let k = 11; k >= 0; k--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, 1));
    months.push({ month: m.toISOString().slice(0, 7) });
  }
  const currencies = new Set<string>();
  for (const i of invoices) {
    if (i.status !== 'paid' || !i.paid_at) continue;
    const row = months.find((m) => m.month === String(i.paid_at).slice(0, 7));
    if (!row) continue;
    currencies.add(i.currency);
    row[i.currency] = Math.round(((Number(row[i.currency]) || 0) + fromMinor(i.amount_paid, i.currency)) * 100) / 100;
  }

  for (const p of manual) {
    const row = months.find((m) => m.month === String(p.received_at).slice(0, 7));
    if (!row) continue;
    currencies.add(p.currency);
    row[p.currency] = Math.round(((Number(row[p.currency]) || 0) + fromMinor(p.amount, p.currency)) * 100) / 100;
  }

  const recent = events.filter((e) => at(e.created) >= now - 30 * DAY);
  const failedPayments = recent.filter((e) => e.type === 'invoice.payment_failed').length;

  const arpa: ByCurrency = {};
  const payingBy: ByCurrency = {};
  for (const f of firms) {
    if (billingMode(f) === 'manual') { if (f.status === 'active' && Number(f.price_monthly || 0) > 0) add(payingBy, (f.currency || 'USD').toUpperCase(), 1); }
    else if (PAYING.has(f.billing_status)) add(payingBy, f.billing_currency, 1);
  }
  for (const [c, v] of Object.entries(mrr)) arpa[c] = v / (payingBy[c] || 1);

  return {
    mrr: major(mrr),
    arr: major(Object.fromEntries(Object.entries(mrr).map(([c, v]) => [c, v * 12]))),
    trialMrr: major(trialMrr),
    arpa: major(arpa),
    churnedMrr: major(churnedMrr),
    scheduledLoss: major(scheduledLoss),
    collected30: major(collected30),
    collectedManual30: major(collectedManual),
    collectedMonth: major(collectedMonth),
    outstanding: major(outstanding),
    overdue: major(overdue),
    counts: {
      paying, manualPaying, manualDue, trialing, pastDue, unpaid, cancelling, churned: churned.length, openInvoices: openCount, overdueInvoices: overdueCount, failedPayments,
      // Share of subscriptions paying on the 1st that ended this month.
      churnRate: startOfMonthPaying ? Math.round((churned.length / startOfMonthPaying) * 1000) / 10 : 0,
    },
    months,
    currencies: Array.from(currencies).sort(),
  };
}

export async function revenueOverview() {
  const pb = await adminPb();
  const since = new Date(Date.now() - 400 * DAY).toISOString().replace('T', ' ');
  const [firms, invoices, events, failed, payments] = await Promise.all([
    pb.collection('firms').getFullList<any>({ fields: 'id,name,status,billing_mode,price_monthly,currency,renews_on,billing_status,billing_amount,billing_currency,billing_interval,billing_period_end,billing_cancel_at,billing_canceled_at,stripe_subscription' }),
    pb.collection('billing_invoices').getFullList<any>({ filter: pb.filter('issued_at >= {:s} || status = "open"', { s: since }), fields: 'firm,status,currency,amount_due,amount_paid,amount_remaining,issued_at,due_at,paid_at,attempts,number,hosted_url' }),
    pb.collection('billing_events').getFullList<any>({ filter: pb.filter('created >= {:s}', { s: new Date(Date.now() - 30 * DAY).toISOString().replace('T', ' ') }), sort: '-created', fields: 'type,firm,amount,currency,state,created,stripe_created,error' }),
    // Stripe retries a failed delivery for three days; older failures were repaired by Sync or are moot.
    pb.collection('billing_events').getList<any>(1, 1, { filter: pb.filter('state = "failed" && created >= {:s}', { s: new Date(Date.now() - 3 * DAY).toISOString().replace('T', ' ') }), fields: 'id' }),
    pb.collection('billing_payments').getFullList<any>({ filter: pb.filter('received_at >= {:s}', { s: since }), fields: 'firm,amount,currency,received_at,voided,stripe_invoice' }),
  ]);
  const name = new Map(firms.map((f) => [f.id, f.name]));
  const revenue = computeRevenue(firms, invoices, events, Date.now(), payments);
  const attention = [
    ...firms.filter((f) => f.billing_status === 'past_due' || f.billing_status === 'unpaid').map((f) => ({ firm: f.id, name: f.name, kind: f.billing_status, note: f.billing_status === 'past_due' ? 'Payment overdue; access continues' : 'Unpaid after all retries' })),
    ...firms.filter((f) => billingMode(f) === 'manual' && f.status === 'active' && Number(f.price_monthly || 0) > 0 && f.renews_on && at(f.renews_on) < Date.now()).map((f) => ({ firm: f.id, name: f.name, kind: 'manual_due', note: `Billed manually; paid through ${String(f.renews_on).slice(0, 10)}. Record the payment when it arrives.` })),
    ...invoices.filter((i) => i.status === 'open' && at(i.due_at) && at(i.due_at) < Date.now()).map((i) => ({ firm: i.firm, name: name.get(i.firm) || 'Unknown firm', kind: 'overdue_invoice', note: `Invoice ${i.number || ''} overdue: ${fromMinor(i.amount_remaining, i.currency)} ${i.currency}`, url: i.hosted_url })),
  ];
  return {
    ...revenue,
    attention,
    recentEvents: events.slice(0, 25).map((e) => ({ type: e.type, firm: name.get(e.firm) || '', amount: e.amount ? fromMinor(e.amount, e.currency) : 0, currency: e.currency, state: e.state, at: e.stripe_created || e.created })),
    failedWebhooks: failed.totalItems,
  };
}
