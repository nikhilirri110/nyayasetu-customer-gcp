// End to end against the Stripe sandbox and a throwaway PocketBase. Opt-in:
//
//   STRIPE_E2E=1 OS_PB_URL=http://127.0.0.1:8096 OS_PB_ADMIN_EMAIL=... OS_PB_ADMIN_PASSWORD=... \
//   STRIPE_SECRET_KEY=sk_test_... npx vitest run __tests__/billing.stripe.test.ts
//
// Never point this at a PocketBase with real firms: it creates made-up firms.
// Stripe events are fetched from the API, signed with a local secret and
// passed through the same verify + process path the webhook route uses.
import { describe, it, expect, beforeAll } from 'vitest';
import Stripe from 'stripe';

const RUN = process.env.STRIPE_E2E === '1';
const SECRET = 'whsec_e2e_local';

describe.skipIf(!RUN)('Stripe billing end to end (sandbox)', () => {
  let stripe: Stripe;
  let billing: typeof import('@/lib/os/billing');
  let server: typeof import('@/lib/os/server');
  let analytics: typeof import('@/lib/os/billing-analytics');
  const started = Math.floor(Date.now() / 1000) - 5;
  const tag = Date.now().toString(36);

  beforeAll(async () => {
    if (!/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY || '')) throw new Error('Sandbox key required');
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
    billing = await import('@/lib/os/billing');
    server = await import('@/lib/os/server');
    analytics = await import('@/lib/os/billing-analytics');
  });

  /** Deliver every event for these objects since the test started, signed, in order. */
  async function deliver(objectIds: string[], since = started) {
    const seen: string[] = [];
    for await (const ev of stripe.events.list({ created: { gte: since }, limit: 100 })) {
      const obj = ev.data.object as any;
      const related = objectIds.includes(obj.id) || objectIds.includes(obj.customer) || objectIds.includes(obj.subscription);
      if (!related) continue;
      seen.push(ev.id);
    }
    lastIds.splice(0, lastIds.length, ...seen);
    return replay(seen.reverse());
  }

  /** Sign and process events by id, as the webhook route would. */
  async function replay(ids: string[]) {
    const states: string[] = [];
    for (const id of ids) {
      const ev = await stripe.events.retrieve(id);
      const raw = JSON.stringify(ev);
      const sig = stripe.webhooks.generateTestHeaderString({ payload: raw, secret: SECRET });
      states.push((await billing.processEvent(billing.verifyWebhook(raw, sig))).state);
    }
    return states;
  }
  const lastIds: string[] = [];

  async function makeFirm(o: Record<string, unknown>) {
    const pb = await server.adminPb();
    return pb.collection('firms').create<any>({ name: `E2E Firm ${tag} ${o.currency}`, slug: `e2e-${tag}-${String(o.currency).toLowerCase()}`, region: 'US', settings: {}, intake: {}, plan: 'Standard', seats: 5, onboarded_at: new Date().toISOString(), billing_email: `billing+${tag}@example.com`, ...o });
  }
  const firmNow = async (id: string) => (await server.adminPb()).collection('firms').getOne<any>(id);

  async function advance(clock: string, to: number) {
    await stripe.testHelpers.testClocks.advance(clock, { frozen_time: to });
    for (let i = 0; i < 60; i++) {
      const c = await stripe.testHelpers.testClocks.retrieve(clock);
      if (c.status === 'ready') return;
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error('test clock did not finish');
  }

  it('invoices a firm by email, records the invoice, and counts the payment', async () => {
    const firm = await makeFirm({ status: 'active', price_monthly: 1500, currency: 'USD' });
    const sub = await billing.startBilling(firm.id, { collection: 'send_invoice', daysUntilDue: 15 });
    expect(sub.status).toBe('active');
    let f = await firmNow(firm.id);
    expect(f).toMatchObject({ billing_status: 'active', billing_amount: 150000, billing_currency: 'USD', billing_collection: 'send_invoice', status: 'active' });
    expect(f.stripe_customer).toMatch(/^cus_/);

    // The first invoice is a draft for about an hour; finalise it as Stripe would.
    const inv = (await stripe.invoices.list({ subscription: sub.id, limit: 1 })).data[0];
    if (inv.status === 'draft') await stripe.invoices.finalizeInvoice(inv.id!);
    const states = await deliver([f.stripe_customer, sub.id]);
    expect(states.length).toBeGreaterThan(0);
    expect(states).not.toContain('failed');

    const pb = await server.adminPb();
    let row = await pb.collection('billing_invoices').getFirstListItem<any>(pb.filter('stripe_invoice = {:i}', { i: inv.id }));
    expect(row).toMatchObject({ firm: firm.id, status: 'open', amount_due: 150000, currency: 'USD' });
    expect(row.hosted_url).toMatch(/^https:/);

    // Delivering the same events again changes nothing.
    expect(new Set(await replay([...lastIds]))).toEqual(new Set(['duplicate']));

    await stripe.invoices.pay(inv.id!, { paid_out_of_band: true });
    await deliver([inv.id!], Math.floor(Date.now() / 1000) - 60);
    row = await pb.collection('billing_invoices').getFirstListItem<any>(pb.filter('stripe_invoice = {:i}', { i: inv.id }));
    expect(row.status).toBe('paid');
    expect(row.amount_paid).toBe(150000);

    const r = await analytics.revenueOverview();
    expect(r.mrr.USD).toBeGreaterThanOrEqual(1500);
    expect(r.collectedMonth.USD).toBeGreaterThanOrEqual(1500);

    // Price change from /platform goes to Stripe; a currency change is refused.
    f = await firmNow(firm.id);
    await billing.pushSubscriptionChange(f, { price_monthly: 1800, seats: 8 });
    const changed = await stripe.subscriptions.retrieve(sub.id);
    expect(changed.items.data[0].price.unit_amount).toBe(180000);
    expect(changed.metadata.seats).toBe('8');
    await expect(billing.pushSubscriptionChange(await firmNow(firm.id), { currency: 'INR' })).rejects.toThrow(/billed in USD/);

    // Portal link for the firm admin.
    expect(await billing.portalUrl(firm.id, 'http://localhost:3000/admin#billing')).toMatch(/^https:\/\/billing\.stripe\.com\//);

    // Cancel at period end keeps access; withdraw; cancel now signs everyone out.
    const user = await pb.collection('users').create<any>({ email: `lawyer+${tag}@example.com`, password: `Pw-${tag}-long-enough`, passwordConfirm: `Pw-${tag}-long-enough`, name: 'E2E Lawyer', firm: firm.id, role: 'associate', verified: true });
    await billing.cancelBilling(firm.id, 'period_end');
    f = await firmNow(firm.id);
    expect(f.billing_cancel_at).not.toBe('');
    expect(f.status).toBe('active');
    await billing.resumeBilling(firm.id);
    expect((await firmNow(firm.id)).billing_cancel_at).toBe('');
    await billing.cancelBilling(firm.id, 'now');
    f = await firmNow(firm.id);
    expect(f).toMatchObject({ billing_status: 'canceled', status: 'cancelled' });
    expect((await pb.collection('users').getOne<any>(user.id)).disabled).toBe(true);
    const audit = await pb.collection('events').getFullList<any>({ filter: pb.filter('firm = {:f} && type ~ "billing."', { f: firm.id }), fields: 'type,summary' });
    expect(audit.map((a) => a.type)).toEqual(expect.arrayContaining(['billing.started', 'billing.status', 'billing.cancelled', 'billing.resumed']));
  }, 120_000);

  it('charges an INR card, renews a month later, and keeps the firm in when a payment fails', async () => {
    const now = Math.floor(Date.now() / 1000);
    const clock = await stripe.testHelpers.testClocks.create({ frozen_time: now, name: `e2e-${tag}` });
    try {
      const customer = await stripe.customers.create({ name: `E2E Firm ${tag} INR`, email: `inr+${tag}@example.com`, test_clock: clock.id });
      const pm = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id });
      await stripe.customers.update(customer.id, { invoice_settings: { default_payment_method: pm.id } });
      const firm = await makeFirm({ status: 'active', price_monthly: 75000, currency: 'INR', stripe_customer: customer.id });
      const sub = await billing.startBilling(firm.id, { collection: 'charge_automatically', daysUntilDue: 15 });
      expect(sub.status).toBe('active');
      let f = await firmNow(firm.id);
      expect(f).toMatchObject({ billing_status: 'active', billing_amount: 7500000, billing_currency: 'INR' });
      expect(await billing.paymentMethodSummary(f)).toMatch(/visa ending 4242/);

      // Next month's charge fails.
      const bad = await stripe.paymentMethods.attach('pm_card_chargeCustomerFail', { customer: customer.id });
      await stripe.customers.update(customer.id, { invoice_settings: { default_payment_method: bad.id } });
      await stripe.subscriptions.update(sub.id, { default_payment_method: bad.id });
      await advance(clock.id, now + 32 * 86400);
      // Invoices for clocked customers finalise about an hour after creation.
      await advance(clock.id, now + 32 * 86400 + 2 * 3600);
      await deliver([customer.id, sub.id], now - 5);
      f = await firmNow(firm.id);
      expect(f.billing_status).toBe('past_due');
      expect(f.status).toBe('active');
      const pb = await server.adminPb();
      const invoices = await pb.collection('billing_invoices').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: firm.id }), sort: 'issued_at' });
      expect(invoices.map((i) => i.status)).toEqual(['paid', 'open']);
      expect(invoices[1].attempts).toBeGreaterThanOrEqual(1);
      const r = await analytics.revenueOverview();
      expect(r.mrr.INR).toBeGreaterThanOrEqual(75000);
      expect(r.counts.pastDue).toBeGreaterThanOrEqual(1);
      expect(r.counts.failedPayments).toBeGreaterThanOrEqual(1);
      expect(r.attention.some((a) => a.firm === firm.id && a.kind === 'past_due')).toBe(true);
    } finally {
      await stripe.testHelpers.testClocks.del(clock.id).catch(() => {});
    }
  }, 300_000);

  it('lets the super admin override Stripe: mark an invoice paid, switch to manual, record and void payments', async () => {
    const manual = await import('@/lib/os/billing-manual');
    const pb = await server.adminPb();
    const owner = await pb.collection('users').create<any>({ email: `owner+${tag}@example.com`, password: `Pw-${tag}-owner-long`, passwordConfirm: `Pw-${tag}-owner-long`, name: 'E2E Owner', platform_admin: true, verified: true, role: 'admin' });
    const firm = await makeFirm({ status: 'active', price_monthly: 2000, currency: 'USD', slug: `e2e-${tag}-override` });
    const lawyer = await pb.collection('users').create<any>({ email: `lawyer2+${tag}@example.com`, password: `Pw-${tag}-long-enough`, passwordConfirm: `Pw-${tag}-long-enough`, name: 'E2E Lawyer 2', firm: firm.id, role: 'associate', verified: true });
    const sub = await billing.startBilling(firm.id, { collection: 'send_invoice', daysUntilDue: 15 });
    // Left as a draft on purpose: marking paid finalises it in the same step.
    const inv = (await stripe.invoices.list({ subscription: sub.id, limit: 1 })).data[0];

    // 1. The firm paid the Stripe invoice by wire: mark it paid outside Stripe.
    await manual.recordPayment(firm.id, { method: 'wire', reference: 'WIRE-123', stripe_invoice: inv.id }, owner);
    expect((await stripe.invoices.retrieve(inv.id!)).status).toBe('paid');
    const row = await pb.collection('billing_invoices').getFirstListItem<any>(pb.filter('stripe_invoice = {:i}', { i: inv.id }));
    expect(row.status).toBe('paid');
    let pays = await manual.listPayments(firm.id);
    expect(pays[0]).toMatchObject({ amount: 2000, currency: 'USD', method: 'wire', stripe_invoice: inv.id });
    expect(String(pays[0].period_end).slice(0, 10) > String(pays[0].period_start).slice(0, 10)).toBe(true);
    await expect(manual.recordPayment(firm.id, { method: 'wire', stripe_invoice: inv.id }, owner)).rejects.toThrow(/not open/);
    await expect(manual.voidPayment(firm.id, pays[0].id, 'mistake', owner)).rejects.toThrow(/cannot be reopened/);

    // 2. Switch to manual and end Stripe now: the firm keeps access.
    await manual.setBillingMode(firm.id, 'manual', 'cancel_now', owner);
    await deliver([sub.id], started);
    let f = await firmNow(firm.id);
    expect(f).toMatchObject({ billing_mode: 'manual', billing_status: 'canceled', status: 'active' });
    expect((await pb.collection('users').getOne<any>(lawyer.id)).disabled).toBe(false);

    // 3. Record a UPI payment by hand: paid-through moves a month on; void pulls it back.
    const before = String(f.renews_on).slice(0, 10);
    const rec = await manual.recordPayment(firm.id, { amount: 2000, currency: 'USD', method: 'upi', reference: 'UTR998877', received_at: new Date().toISOString().slice(0, 10) }, owner);
    f = await firmNow(firm.id);
    expect(String(f.renews_on).slice(0, 10) > before).toBe(true);
    await expect(manual.recordPayment(firm.id, { amount: 0, method: 'cash' }, owner)).rejects.toThrow(/amount/);
    await manual.voidPayment(firm.id, rec.id, 'Entered twice', owner);
    pays = await manual.listPayments(firm.id);
    expect(pays.find((p) => p.id === rec.id)).toMatchObject({ voided: true, void_reason: 'Entered twice' });
    expect(String((await firmNow(firm.id)).renews_on).slice(0, 10)).toBe(before);

    const r = await analytics.revenueOverview();
    expect(r.counts.manualPaying).toBeGreaterThanOrEqual(1);
    const audit = await pb.collection('events').getFullList<any>({ filter: pb.filter('firm = {:f} && type ~ "billing."', { f: firm.id }), fields: 'type' });
    expect(audit.map((a) => a.type)).toEqual(expect.arrayContaining(['billing.payment_recorded', 'billing.mode', 'billing.payment_voided']));
  }, 120_000);
});
