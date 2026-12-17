// Stripe billing: key safety, subscription to firm status, amounts, revenue
// analytics and webhook signatures.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Stripe from 'stripe';
import { billingMode, checkStripeKey, firmStatusFor, fromMinor, keyMode, monthlyAmount, oneMonthFrom, planProductId, toMinor, WEBHOOK_EVENTS } from '@/lib/os/billing-map';
import { computeRevenue, type FirmBilling, type Invoice, type Payment } from '@/lib/os/billing-analytics';
import { verifyWebhook } from '@/lib/os/billing';

describe('Stripe keys', () => {
  it('tells test from live keys', () => {
    expect(keyMode('sk_test_abc')).toBe('test');
    expect(keyMode('rk_live_abc')).toBe('live');
    expect(keyMode('pk_test_abc')).toBeNull();
    expect(keyMode('')).toBeNull();
  });

  it('refuses a live key unless STRIPE_LIVE=1 is set on purpose', () => {
    expect(checkStripeKey({ STRIPE_SECRET_KEY: 'sk_live_x' })).toHaveProperty('error');
    expect(checkStripeKey({ STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_LIVE: '1' })).toEqual({ key: 'sk_live_x', mode: 'live' });
    expect(checkStripeKey({ STRIPE_SECRET_KEY: 'sk_test_x' })).toEqual({ key: 'sk_test_x', mode: 'test' });
    expect(checkStripeKey({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_LIVE: '1' })).toHaveProperty('error');
    expect(checkStripeKey({ STRIPE_SECRET_KEY: 'pk_test_x' })).toHaveProperty('error');
    expect(checkStripeKey({})).toHaveProperty('error');
  });
});

describe('subscription status to firm access', () => {
  it('maps Stripe statuses', () => {
    expect(firmStatusFor('trialing')).toBe('trial');
    expect(firmStatusFor('active')).toBe('active');
    expect(firmStatusFor('canceled')).toBe('cancelled');
    expect(firmStatusFor('incomplete_expired')).toBe('cancelled');
    expect(firmStatusFor('paused')).toBe('suspended');
  });

  it('never locks a firm out for paying late, and unpaid only when configured', () => {
    expect(firmStatusFor('past_due')).toBe('active');
    expect(firmStatusFor('unpaid')).toBeNull();
    expect(firmStatusFor('unpaid', { suspendUnpaid: true })).toBe('suspended');
    expect(firmStatusFor('incomplete')).toBeNull();
  });
});

describe('amounts', () => {
  it('converts to and from the smallest unit', () => {
    expect(toMinor(1499.99, 'USD')).toBe(149999);
    expect(toMinor(75000, 'inr')).toBe(7500000);
    expect(toMinor(1000, 'JPY')).toBe(1000);
    expect(fromMinor(7500000, 'INR')).toBe(75000);
  });

  it('normalises intervals to a month', () => {
    expect(monthlyAmount(1200, 'year')).toBe(100);
    expect(monthlyAmount(300, 'month', 3)).toBe(100);
    expect(monthlyAmount(100, 'month')).toBe(100);
  });

  it('gives each plan a stable product id', () => {
    expect(planProductId('Enterprise')).toBe('cgpt_plan_enterprise');
    expect(planProductId('Pilot')).toBe('cgpt_plan_pilot');
  });

  it('listens to subscription and invoice events', () => {
    expect(WEBHOOK_EVENTS).toContain('invoice.payment_failed');
    expect(WEBHOOK_EVENTS).toContain('customer.subscription.deleted');
  });
});

describe('revenue analytics', () => {
  const now = Date.UTC(2026, 9, 20);
  const firm = (o: Partial<FirmBilling>): FirmBilling => ({ id: 'f', name: 'F', billing_status: 'active', billing_amount: 0, billing_currency: 'USD', billing_interval: 'month', billing_period_end: '', billing_cancel_at: '', billing_canceled_at: '', stripe_subscription: 'sub', status: 'active', ...o });
  const inv = (o: Partial<Invoice>): Invoice => ({ firm: 'f', status: 'paid', currency: 'USD', amount_due: 0, amount_paid: 0, amount_remaining: 0, issued_at: '', due_at: '', paid_at: '', attempts: 1, ...o });

  it('adds MRR per currency and never mixes currencies', () => {
    const r = computeRevenue([
      firm({ id: 'a', billing_amount: 150000 }),
      firm({ id: 'b', billing_amount: 7500000, billing_currency: 'INR' }),
      firm({ id: 'c', billing_amount: 120000, billing_interval: 'year', billing_status: 'past_due' }),
      firm({ id: 'd', billing_amount: 99900, billing_status: 'trialing' }),
      firm({ id: 'e', billing_amount: 50000, billing_status: 'canceled', billing_canceled_at: '2026-10-05 10:00:00.000Z' }),
      firm({ id: 'm', stripe_subscription: '', billing_status: '' }),
    ], [], [], now);
    expect(r.mrr).toEqual({ USD: 1600, INR: 75000 });
    expect(r.arr).toEqual({ USD: 19200, INR: 900000 });
    expect(r.trialMrr).toEqual({ USD: 999 });
    expect(r.counts).toMatchObject({ paying: 3, trialing: 1, pastDue: 1, churned: 1 });
    expect(r.churnedMrr).toEqual({ USD: 500 });
    expect(r.counts.churnRate).toBe(25);
    expect(r.arpa.USD).toBe(800);
  });

  it('counts collected, outstanding and overdue money', () => {
    const r = computeRevenue([], [
      inv({ amount_paid: 100000, paid_at: '2026-10-02 00:00:00.000Z' }),
      inv({ amount_paid: 50000, paid_at: '2026-09-25 00:00:00.000Z' }),
      inv({ amount_paid: 70000, paid_at: '2026-05-01 00:00:00.000Z' }),
      inv({ status: 'open', amount_remaining: 30000, due_at: '2026-10-10 00:00:00.000Z' }),
      inv({ status: 'open', amount_remaining: 20000, due_at: '2026-11-10 00:00:00.000Z' }),
    ], [], now);
    expect(r.collectedMonth).toEqual({ USD: 1000 });
    expect(r.collected30).toEqual({ USD: 1500 });
    expect(r.outstanding).toEqual({ USD: 500 });
    expect(r.overdue).toEqual({ USD: 300 });
    expect(r.counts).toMatchObject({ openInvoices: 2, overdueInvoices: 1 });
    expect(r.months).toHaveLength(12);
    expect(r.months.at(-1)).toEqual({ month: '2026-10', USD: 1000 });
    expect(r.months.find((m) => m.month === '2026-05')).toEqual({ month: '2026-05', USD: 700 });
  });
});

describe('webhook signatures', () => {
  const env = { ...process.env };
  beforeEach(() => { process.env.STRIPE_SECRET_KEY = 'sk_test_unit'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_unit'; delete process.env.STRIPE_LIVE; });
  afterEach(() => { process.env = { ...env }; });
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'invoice.paid', livemode: false, created: 1, data: { object: { id: 'in_1' } } });
  const sign = (body: string, secret = 'whsec_unit') => new Stripe('sk_test_unit').webhooks.generateTestHeaderString({ payload: body, secret });

  it('accepts a correctly signed event', () => {
    expect(verifyWebhook(payload, sign(payload)).id).toBe('evt_1');
  });

  it('rejects a wrong secret, a changed body and a missing header', () => {
    expect(() => verifyWebhook(payload, sign(payload, 'whsec_other'))).toThrow(/Invalid Stripe signature/);
    expect(() => verifyWebhook(payload.replace('in_1', 'in_2'), sign(payload))).toThrow(/Invalid Stripe signature/);
    expect(() => verifyWebhook(payload, null)).toThrow(/Missing/);
  });

  it('refuses webhooks when no secret is configured', () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    expect(() => verifyWebhook(payload, 'x')).toThrow(/not set up/);
  });
});

describe('manual billing', () => {
  it('bills a firm never linked to Stripe by hand, and keeps an explicit choice', () => {
    expect(billingMode({})).toBe('manual');
    expect(billingMode({ stripe_subscription: 'sub_1' })).toBe('stripe');
    expect(billingMode({ stripe_subscription: 'sub_1', billing_mode: 'manual' })).toBe('manual');
    expect(billingMode({ billing_mode: 'stripe' })).toBe('stripe');
  });

  it('covers one calendar month, clamped at month end', () => {
    expect(oneMonthFrom(new Date('2026-10-05T12:00:00Z')).toISOString().slice(0, 10)).toBe('2026-11-05');
    expect(oneMonthFrom(new Date('2026-01-31T12:00:00Z')).toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(oneMonthFrom(new Date('2026-12-15T12:00:00Z')).toISOString().slice(0, 10)).toBe('2027-01-15');
  });

  it('counts manual firms in MRR and their payments as collected, without double counting Stripe', () => {
    const now = Date.UTC(2026, 9, 20);
    const f = (o: Partial<FirmBilling>): FirmBilling => ({ id: 'm', name: 'M', billing_status: '', billing_amount: 0, billing_currency: '', billing_interval: '', billing_period_end: '', billing_cancel_at: '', billing_canceled_at: '', stripe_subscription: '', status: 'active', ...o });
    const p = (o: Partial<Payment>): Payment => ({ firm: 'm', amount: 0, currency: 'INR', received_at: '2026-10-10 12:00:00.000Z', voided: false, stripe_invoice: '', ...o });
    const r = computeRevenue([
      f({ id: 'a', price_monthly: 50000, currency: 'INR' }),
      f({ id: 'b', price_monthly: 900, currency: 'USD', status: 'trial' }),
      f({ id: 'c', price_monthly: 900, currency: 'USD', status: 'suspended' }),
      f({ id: 'd', price_monthly: 1200, currency: 'USD', renews_on: '2026-10-01 12:00:00.000Z' }),
      // Was on Stripe, now billed by hand: the old Stripe status no longer counts.
      f({ id: 'e', price_monthly: 300, currency: 'USD', billing_mode: 'manual', stripe_subscription: 'sub_x', billing_status: 'past_due', billing_amount: 99900, billing_currency: 'USD' }),
    ], [], [], now, [
      p({ amount: 5000000 }),
      p({ amount: 100000, currency: 'USD', received_at: '2026-09-25 12:00:00.000Z' }),
      p({ amount: 7700000, voided: true }),
      p({ amount: 150000, currency: 'USD', stripe_invoice: 'in_1' }),
    ]);
    expect(r.mrr).toEqual({ INR: 50000, USD: 1500 });
    expect(r.trialMrr).toEqual({ USD: 900 });
    expect(r.counts).toMatchObject({ paying: 3, manualPaying: 3, manualDue: 1, pastDue: 0 });
    expect(r.collected30).toEqual({ INR: 50000, USD: 1000 });
    expect(r.collectedMonth).toEqual({ INR: 50000 });
    expect(r.months.at(-1)).toEqual({ month: '2026-10', INR: 50000 });
    expect(r.months.at(-2)).toEqual({ month: '2026-09', USD: 1000 });
  });

  it('does not count a Stripe subscription ended on the switch to manual as churn', () => {
    const now = Date.UTC(2026, 9, 20);
    const f = (o: Partial<FirmBilling>): FirmBilling => ({ id: 'm', name: 'M', billing_status: '', billing_amount: 0, billing_currency: '', billing_interval: '', billing_period_end: '', billing_cancel_at: '', billing_canceled_at: '', stripe_subscription: '', status: 'active', ...o });
    const ended = { stripe_subscription: 'sub_x', billing_status: 'canceled', billing_canceled_at: '2026-10-05 12:00:00.000Z', billing_amount: 120000, billing_currency: 'USD', billing_interval: 'month' };
    const r = computeRevenue([
      f({ id: 'a', ...ended, billing_mode: 'manual', price_monthly: 1200, currency: 'USD' }),
      f({ id: 'b', ...ended, status: 'cancelled' }),
    ], [], [], now);
    expect(r.mrr).toEqual({ USD: 1200 });
    expect(r.churnedMrr).toEqual({ USD: 1200 });
    expect(r.counts).toMatchObject({ paying: 1, churned: 1, churnRate: 50 });
  });
});

describe('webhook endpoint script', () => {
  it('subscribes to exactly the events the app handles', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('scripts/stripe-webhook.mjs', 'utf8');
    const listed = (src.match(/const EVENTS = \[([\s\S]*?)\];/)?.[1] || '').match(/'[^']+'/g)?.map((s) => s.slice(1, -1));
    expect(listed).toEqual([...WEBHOOK_EVENTS]);
  });
});
