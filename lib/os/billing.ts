// (server-only) Stripe billing for firms.
//
// One Stripe customer and one subscription per firm. The platform owner starts
// billing from /platform once a firm is onboarded; the subscription carries the
// firm's negotiated monthly price (a flat amount on the plan's product, seats in
// metadata). Stripe is the source of truth for money: webhooks (and "Sync")
// copy subscription status, period end and every invoice onto the firm, and the
// firm's access follows the subscription (see firmStatusFor).
//
// Safety:
//  - live keys are refused unless STRIPE_LIVE=1 (checkStripeKey)
//  - every webhook is signature-checked, recorded once by event id, and then
//    applied from a fresh read of the object, so retries and out-of-order
//    deliveries converge on Stripe's current state
//  - the firm's people only ever see the Stripe customer portal for their own
//    firm (admins only), never another firm's customer
import Stripe from 'stripe';
import { adminPb, audit, HttpError } from './server';
import { lockPeopleForStatus } from './platform';
import { billingMode, checkStripeKey, firmStatusFor, fromMinor, pbDate, planProductId, toMinor, WEBHOOK_EVENTS, type StripeMode } from './billing-map';

let client: { stripe: Stripe; mode: StripeMode; key: string } | null = null;

/** The Stripe client, or a 503 when billing is not set up on this server. */
export function stripe(): Stripe {
  return stripeWithMode().stripe;
}

export function stripeWithMode(): { stripe: Stripe; mode: StripeMode } {
  const k = checkStripeKey(process.env);
  if ('error' in k) throw new HttpError(503, k.error);
  if (!client || client.key !== k.key) {
    client = {
      key: k.key,
      mode: k.mode,
      stripe: new Stripe(k.key, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: 'Nyaya Setu', url: 'https://councilgpt.com' } }),
    };
  }
  return client;
}

/** Whether billing is usable, for pages to show the right state. */
export function billingState(): { enabled: boolean; mode: StripeMode | null; reason?: string; webhook: boolean } {
  const k = checkStripeKey(process.env);
  if ('error' in k) return { enabled: false, mode: null, reason: k.error, webhook: false };
  return { enabled: true, mode: k.mode, webhook: !!process.env.STRIPE_WEBHOOK_SECRET };
}

/** Link to an object in the Stripe dashboard (test or live). */
export function dashboardUrl(path: string): string {
  const mode = billingState().mode;
  return `https://dashboard.stripe.com/${mode === 'test' ? 'test/' : ''}${path}`;
}

// ---------------------------------------------------------------- catalogue

const productCache = new Map<string, string>();

/** The Stripe product for a plan, created on first use (same id in test and live). */
export async function ensurePlanProduct(plan: string): Promise<string> {
  const id = planProductId(plan || 'Pilot');
  if (productCache.has(id)) return id;
  const s = stripe();
  try {
    const p = await s.products.retrieve(id);
    if (!p.active) await s.products.update(id, { active: true });
  } catch (e: any) {
    if (e?.statusCode !== 404) throw e;
    await s.products.create({
      id, name: `Nyaya Setu ${plan || 'Pilot'}`,
      description: `Nyaya Setu ${plan || 'Pilot'} plan, billed monthly per firm`,
      metadata: { app: 'councilgpt', plan: plan || 'Pilot' },
    }, { idempotencyKey: `product-${id}` });
  }
  productCache.set(id, id);
  return id;
}

let portalConfig: string | null = null;

/**
 * The customer portal configuration for firms: invoices, payment methods and
 * billing details. Firms cannot cancel or change plans there; that is agreed
 * with Nyaya Setu and done from /platform.
 */
export async function ensurePortalConfiguration(): Promise<string> {
  if (process.env.STRIPE_PORTAL_CONFIGURATION) return process.env.STRIPE_PORTAL_CONFIGURATION;
  if (portalConfig) return portalConfig;
  const s = stripe();
  const list = await s.billingPortal.configurations.list({ active: true, limit: 100 });
  const hit = list.data.find((c) => c.metadata?.app === 'councilgpt');
  if (hit) return (portalConfig = hit.id);
  const created = await s.billingPortal.configurations.create({
    name: 'Nyaya Setu firms',
    business_profile: { headline: 'Nyaya Setu billing' },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      customer_update: { enabled: true, allowed_updates: ['email', 'address', 'name', 'tax_id'] },
      subscription_cancel: { enabled: false },
    },
    metadata: { app: 'councilgpt' },
  });
  return (portalConfig = created.id);
}

// ---------------------------------------------------------------- firms

async function getFirm(id: string): Promise<any> {
  const pb = await adminPb();
  return pb.collection('firms').getOne<any>(id);
}

/** The firm a Stripe object belongs to: metadata first, then the stored customer id. */
async function firmFor(customer: string | null | undefined, metaFirm?: string | null): Promise<any | null> {
  const pb = await adminPb();
  if (metaFirm && /^[a-z0-9]{1,30}$/.test(metaFirm)) {
    try {
      const f = await pb.collection('firms').getOne<any>(metaFirm);
      if (!customer || !f.stripe_customer || f.stripe_customer === customer) return f;
    } catch { /* fall through to the customer id */ }
  }
  if (!customer) return null;
  try { return await pb.collection('firms').getFirstListItem<any>(pb.filter('stripe_customer = {:c}', { c: customer })); } catch { return null; }
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id || '');

/** The Stripe customer for a firm, created once. */
async function ensureCustomer(firm: any): Promise<string> {
  const s = stripe();
  if (firm.stripe_customer) {
    try {
      const c = await s.customers.retrieve(firm.stripe_customer);
      if (!(c as any).deleted) return c.id;
    } catch (e: any) { if (e?.statusCode !== 404) throw e; }
  }
  const email = String(firm.billing_email || '').trim();
  if (!email) throw new HttpError(400, 'Add a billing email on the subscription first. Stripe sends invoices there.');
  const c = await s.customers.create({
    name: firm.name, email,
    preferred_locales: [firm.region === 'IN' ? 'en-IN' : 'en-US'],
    metadata: { app: 'councilgpt', firm_id: firm.id, firm_slug: firm.slug || '', region: firm.region || '' },
  }, { idempotencyKey: `customer-${firm.id}-${firm.stripe_customer || 'new'}` });
  const pb = await adminPb();
  await pb.collection('firms').update(firm.id, { stripe_customer: c.id });
  return c.id;
}

export interface StartOptions { collection: 'send_invoice' | 'charge_automatically'; daysUntilDue: number }

/**
 * Start billing a firm: its customer, and a monthly subscription at the
 * firm's price. A firm on trial keeps its trial end date; Stripe sends the
 * first invoice when the trial ends.
 */
export async function startBilling(firmId: string, opts: StartOptions) {
  const firm = await getFirm(firmId);
  const s = stripe();
  if (firm.stripe_subscription) {
    const existing = await s.subscriptions.retrieve(firm.stripe_subscription).catch(() => null);
    if (existing && !['canceled', 'incomplete_expired'].includes(existing.status)) throw new HttpError(409, 'This firm already has a Stripe subscription');
  }
  const price = Number(firm.price_monthly || 0);
  if (!(price > 0)) throw new HttpError(400, 'Set a monthly price on the subscription first');
  const currency = String(firm.currency || 'USD').toLowerCase();
  const customer = await ensureCustomer(firm);
  const product = await ensurePlanProduct(firm.plan || 'Pilot');

  const trialEnd = firm.status === 'trial' && firm.trial_ends ? Math.floor(Date.parse(String(firm.trial_ends).replace(' ', 'T')) / 1000) : 0;
  // Stripe needs a trial end at least a little in the future; a past date means the trial is over.
  const trial = trialEnd > Date.now() / 1000 + 3600 ? trialEnd : 0;

  const params: Stripe.SubscriptionCreateParams = {
    customer,
    items: [{ price_data: { currency, product, unit_amount: toMinor(price, currency), recurring: { interval: 'month' } }, quantity: 1 }],
    collection_method: opts.collection,
    metadata: { app: 'councilgpt', firm_id: firm.id, plan: firm.plan || 'Pilot', seats: String(firm.seats || 0) },
    description: `Nyaya Setu ${firm.plan || 'Pilot'} for ${firm.name}`,
    proration_behavior: 'none',
  };
  if (opts.collection === 'send_invoice') params.days_until_due = Math.min(90, Math.max(1, Math.round(opts.daysUntilDue || 15)));
  else {
    // Charge the payment method on file now; with none (or a declined one) the
    // subscription waits as incomplete and the firm pays the open invoice.
    params.payment_behavior = 'allow_incomplete';
    params.payment_settings = { save_default_payment_method: 'on_subscription' };
  }
  if (trial) {
    params.trial_end = trial;
    if (opts.collection === 'charge_automatically') params.trial_settings = { end_behavior: { missing_payment_method: 'create_invoice' } };
  }
  const sub = await s.subscriptions.create(params, { idempotencyKey: `subscription-${firm.id}-${firm.stripe_subscription || 'first'}-${opts.collection}` });
  const pb = await adminPb();
  await pb.collection('firms').update(firm.id, { stripe_subscription: sub.id, billing_status: '', billing_mode: 'stripe' });
  await audit({ firm: firm.id, actorType: 'system', actorLabel: 'CouncilGPT (platform)', type: 'billing.started', summary: `Billing started: ${firm.plan || 'Pilot'} at ${price} ${currency.toUpperCase()} a month, ${opts.collection === 'send_invoice' ? 'invoiced by email' : 'charged to the payment method on file'}`, resourceType: 'firm', resourceId: firm.id });
  await applySubscription(sub);
  return sub;
}

/** Plan or price changes from /platform, applied from the next invoice. */
export async function pushSubscriptionChange(firm: any, s: { plan?: string; price_monthly?: number; currency?: string; seats?: number }): Promise<string> {
  const api = stripe();
  const sub = await api.subscriptions.retrieve(firm.stripe_subscription);
  if (['canceled', 'incomplete_expired'].includes(sub.status)) return '';
  const item = sub.items.data[0];
  const currency = item?.price.currency || String(firm.currency || 'usd').toLowerCase();
  if (s.currency && s.currency.toLowerCase() !== currency) throw new HttpError(400, `This firm is billed in ${currency.toUpperCase()} on Stripe. To change the currency, cancel billing and start it again.`);
  const plan = s.plan ?? firm.plan ?? 'Pilot';
  const price = s.price_monthly ?? Number(firm.price_monthly || 0);
  const seats = s.seats ?? firm.seats ?? 0;
  const priceChanged = item && (toMinor(price, currency) !== item.price.unit_amount || planProductId(plan) !== idOf(item.price.product as any));
  if (priceChanged && !(price > 0)) throw new HttpError(400, 'A firm billed through Stripe needs a monthly price above 0. To stop billing, cancel it under Billing.');
  const update: Stripe.SubscriptionUpdateParams = {
    metadata: { ...sub.metadata, plan, seats: String(seats) },
    proration_behavior: 'none',
  };
  if (priceChanged) {
    update.items = [{ id: item.id, price_data: { currency, product: await ensurePlanProduct(plan), unit_amount: toMinor(price, currency), recurring: { interval: 'month' } }, quantity: 1 }];
    update.description = `Nyaya Setu ${plan} for ${firm.name}`;
  }
  const next = await api.subscriptions.update(sub.id, update);
  await applySubscription(next);
  return priceChanged ? `Stripe price now ${price} ${currency.toUpperCase()} a month from the next invoice` : '';
}

export async function cancelBilling(firmId: string, when: 'period_end' | 'now') {
  const firm = await getFirm(firmId);
  if (!firm.stripe_subscription) throw new HttpError(400, 'This firm is not billed through Stripe');
  const s = stripe();
  const sub = when === 'now'
    ? await s.subscriptions.cancel(firm.stripe_subscription, { invoice_now: false, prorate: false })
    : await s.subscriptions.update(firm.stripe_subscription, { cancel_at_period_end: true });
  await audit({ firm: firm.id, actorType: 'system', actorLabel: 'CouncilGPT (platform)', type: 'billing.cancelled', summary: when === 'now' ? 'Billing cancelled now' : 'Billing set to end at the close of the current period', resourceType: 'firm', resourceId: firm.id });
  await applySubscription(sub);
}

export async function resumeBilling(firmId: string) {
  const firm = await getFirm(firmId);
  if (!firm.stripe_subscription) throw new HttpError(400, 'This firm is not billed through Stripe');
  const sub = await stripe().subscriptions.update(firm.stripe_subscription, { cancel_at_period_end: false });
  await audit({ firm: firm.id, actorType: 'system', actorLabel: 'CouncilGPT (platform)', type: 'billing.resumed', summary: 'Scheduled cancellation withdrawn: billing continues', resourceType: 'firm', resourceId: firm.id });
  await applySubscription(sub);
}

/** Re-read a firm's subscription and invoices from Stripe (repairs a missed webhook). */
export async function syncFirm(firmId: string) {
  const firm = await getFirm(firmId);
  const s = stripe();
  if (firm.stripe_subscription) await applySubscription(await s.subscriptions.retrieve(firm.stripe_subscription));
  let invoices = 0;
  if (firm.stripe_customer) {
    for await (const inv of s.invoices.list({ customer: firm.stripe_customer, limit: 100 })) { await applyInvoice(inv); invoices += 1; }
  }
  return { invoices };
}

/** A one-time link to the Stripe customer portal for the firm's admin. */
export async function portalUrl(firmId: string, returnUrl: string): Promise<string> {
  const firm = await getFirm(firmId);
  if (!firm.stripe_customer) throw new HttpError(404, 'Billing has not been set up for your firm yet. Nyaya Setu will set it up with you.');
  const session = await stripe().billingPortal.sessions.create({ customer: firm.stripe_customer, return_url: returnUrl, configuration: await ensurePortalConfiguration() });
  return session.url;
}

/** What the next invoice will be (null when none is due). */
export async function upcomingInvoice(firm: any) {
  if (!firm.stripe_subscription || !firm.stripe_customer) return null;
  try {
    const inv = await stripe().invoices.createPreview({ customer: firm.stripe_customer, subscription: firm.stripe_subscription });
    return { amount: fromMinor(inv.amount_due, inv.currency), currency: inv.currency.toUpperCase(), at: pbDate(inv.next_payment_attempt || inv.period_end || null) };
  } catch { return null; }
}

/** Payment method on file, as brand and last four only. */
export async function paymentMethodSummary(firm: any): Promise<string> {
  if (!firm.stripe_customer) return '';
  try {
    const c = await stripe().customers.retrieve(firm.stripe_customer, { expand: ['invoice_settings.default_payment_method'] });
    const pm = (c as any).invoice_settings?.default_payment_method as Stripe.PaymentMethod | null;
    if (!pm) return '';
    if (pm.card) return `${pm.card.brand} ending ${pm.card.last4}`;
    if (pm.us_bank_account) return `Bank account ending ${pm.us_bank_account.last4}`;
    return pm.type.replace(/_/g, ' ');
  } catch { return ''; }
}

// ---------------------------------------------------------------- apply Stripe state

/** Copy a subscription onto its firm, and move the firm's access when Stripe's status changes. */
export async function applySubscription(sub: Stripe.Subscription) {
  const customer = idOf(sub.customer as any);
  const firm = await firmFor(customer, sub.metadata?.firm_id);
  if (!firm) return { ignored: 'no firm for this subscription' };
  // A firm that moved to a newer subscription ignores news about an old one.
  if (firm.stripe_subscription && firm.stripe_subscription !== sub.id) return { ignored: 'not the firm\'s current subscription' };

  const item = sub.items.data[0];
  const price = item?.price;
  const pb = await adminPb();
  const patch: Record<string, unknown> = {
    stripe_customer: customer,
    stripe_subscription: sub.id,
    billing_status: sub.status,
    billing_collection: sub.collection_method,
    billing_amount: (price?.unit_amount || 0) * (item?.quantity || 1),
    billing_currency: (price?.currency || '').toUpperCase(),
    billing_interval: price?.recurring?.interval || 'month',
    billing_period_end: pbDate(item?.current_period_end),
    billing_cancel_at: pbDate(sub.cancel_at || (sub.cancel_at_period_end ? item?.current_period_end : null)),
    billing_canceled_at: pbDate(sub.ended_at || null),
    billing_synced: new Date().toISOString(),
  };
  // A firm billed by hand keeps the paid-through and trial dates the platform owner records.
  if (billingMode(firm) === 'stripe') {
    if (item?.current_period_end && sub.status !== 'canceled') patch.renews_on = pbDate(item.current_period_end);
    if (sub.trial_end) patch.trial_ends = pbDate(sub.trial_end);
  }

  // Access follows Stripe only when Stripe's status changes, so a manual
  // suspension from /platform is not undone by an unrelated update.
  const changed = sub.status !== firm.billing_status;
  // A firm the platform owner bills by hand keeps its access whatever Stripe says.
  const target = changed && billingMode(firm) === 'stripe' ? firmStatusFor(sub.status, { suspendUnpaid: process.env.STRIPE_SUSPEND_UNPAID === '1' }) : null;
  if (target && target !== firm.status) patch.status = target;
  await pb.collection('firms').update(firm.id, patch);

  if (changed) {
    let note = '';
    if (patch.status) note = await lockPeopleForStatus(firm.id, firm.status, String(patch.status));
    await audit({
      firm: firm.id, actorType: 'system', actorLabel: 'Stripe', type: 'billing.status',
      summary: `Subscription ${firm.billing_status ? `${firm.billing_status} to ` : ''}${sub.status}${patch.status ? `; firm ${patch.status}` : ''}${note ? ` (${note})` : ''}`,
      resourceType: 'firm', resourceId: firm.id,
    });
  }
  return { firm: firm.id };
}

/** Copy an invoice onto the firm's invoice list. */
export async function applyInvoice(inv: Stripe.Invoice) {
  const sub = inv.parent?.subscription_details;
  const firm = await firmFor(idOf(inv.customer as any), sub?.metadata?.firm_id);
  if (!firm || !inv.id) return { ignored: 'no firm for this invoice' };
  const pb = await adminPb();
  const row = {
    stripe_invoice: inv.id,
    firm: firm.id,
    stripe_subscription: idOf(sub?.subscription as any),
    number: inv.number || '',
    status: inv.status || '',
    currency: (inv.currency || '').toUpperCase(),
    amount_due: inv.amount_due || 0,
    amount_paid: inv.amount_paid || 0,
    amount_remaining: inv.amount_remaining || 0,
    total: inv.total || 0,
    issued_at: pbDate(inv.status_transitions?.finalized_at || inv.created),
    due_at: pbDate(inv.due_date),
    paid_at: pbDate(inv.status_transitions?.paid_at),
    period_start: pbDate(inv.period_start),
    period_end: pbDate(inv.period_end),
    attempts: inv.attempt_count || 0,
    hosted_url: inv.hosted_invoice_url || '',
    pdf_url: inv.invoice_pdf || '',
    livemode: !!inv.livemode,
  };
  try {
    const hit = await pb.collection('billing_invoices').getFirstListItem<any>(pb.filter('stripe_invoice = {:i}', { i: inv.id }));
    await pb.collection('billing_invoices').update(hit.id, row);
  } catch {
    await pb.collection('billing_invoices').create(row).catch(async () => {
      // Lost a race with another delivery for the same invoice: update instead.
      const hit = await pb.collection('billing_invoices').getFirstListItem<any>(pb.filter('stripe_invoice = {:i}', { i: inv.id }));
      await pb.collection('billing_invoices').update(hit.id, row);
    });
  }
  return { firm: firm.id };
}

// ---------------------------------------------------------------- webhooks

/** Verify a webhook delivery. Throws 400 on a bad signature. */
export function verifyWebhook(raw: string, signature: string | null): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new HttpError(503, 'Stripe webhooks are not set up on this server (STRIPE_WEBHOOK_SECRET)');
  if (!signature) throw new HttpError(400, 'Missing Stripe-Signature');
  try {
    return stripe().webhooks.constructEvent(raw, signature, secret);
  } catch {
    throw new HttpError(400, 'Invalid Stripe signature');
  }
}

/**
 * Apply one verified event, exactly once. The event is recorded first (unique
 * by event id); a delivery that was already processed is acknowledged without
 * doing anything. Failures are recorded and rethrown so Stripe retries.
 */
export async function processEvent(event: Stripe.Event): Promise<{ state: string }> {
  const { mode } = stripeWithMode();
  if (event.livemode !== (mode === 'live')) return { state: 'ignored' };
  const pb = await adminPb();
  const obj = event.data.object as any;
  let rec: any;
  try {
    rec = await pb.collection('billing_events').getFirstListItem<any>(pb.filter('stripe_event = {:e}', { e: event.id }));
    if (rec.state === 'processed' || rec.state === 'ignored') return { state: 'duplicate' };
  } catch {
    rec = await pb.collection('billing_events').create({
      stripe_event: event.id, type: event.type, object_id: obj?.id || '', livemode: event.livemode, state: 'received',
      amount: typeof obj?.amount_due === 'number' ? obj.amount_due : 0, currency: String(obj?.currency || '').toUpperCase(),
      stripe_created: pbDate(event.created),
    }).catch(async () => pb.collection('billing_events').getFirstListItem<any>(pb.filter('stripe_event = {:e}', { e: event.id })));
  }
  try {
    const out = await route(event);
    await pb.collection('billing_events').update(rec.id, { state: out.ignored ? 'ignored' : 'processed', firm: out.firm || '', error: out.ignored || '' });
    return { state: out.ignored ? 'ignored' : 'processed' };
  } catch (e: any) {
    await pb.collection('billing_events').update(rec.id, { state: 'failed', error: String(e?.message || e).slice(0, 2000) }).catch(() => {});
    throw e;
  }
}

async function route(event: Stripe.Event): Promise<{ firm?: string; ignored?: string }> {
  const s = stripe();
  const obj = event.data.object as any;
  // Only the events the endpoint is set up for; others (invoice.upcoming has no id) are noted and skipped.
  if (!(WEBHOOK_EVENTS as readonly string[]).includes(event.type) || !obj?.id) return { ignored: `not handled: ${event.type}` };
  if (event.type.startsWith('customer.subscription.')) {
    // Always apply the subscription as it is now, not as it was when the event was sent.
    const sub = await s.subscriptions.retrieve(obj.id);
    const out = await applySubscription(sub);
    if (event.type === 'customer.subscription.trial_will_end' && out.firm) {
      await audit({ firm: out.firm, actorType: 'system', actorLabel: 'Stripe', type: 'billing.trial_ending', summary: `Trial ends ${pbDate(sub.trial_end).slice(0, 10)}; the first invoice follows`, resourceType: 'firm', resourceId: out.firm });
    }
    return out;
  }
  if (event.type.startsWith('invoice.')) {
    const inv = await s.invoices.retrieve(obj.id);
    const out = await applyInvoice(inv);
    if (out.firm) {
      const amount = `${fromMinor(inv.amount_due, inv.currency)} ${inv.currency.toUpperCase()}`;
      const note: Record<string, string> = {
        'invoice.paid': `Invoice ${inv.number || ''} paid: ${fromMinor(inv.amount_paid, inv.currency)} ${inv.currency.toUpperCase()}`,
        'invoice.payment_failed': `Payment failed for invoice ${inv.number || ''} (${amount}), attempt ${inv.attempt_count}`,
        'invoice.payment_action_required': `Invoice ${inv.number || ''} (${amount}) needs the payer to confirm the payment`,
        'invoice.overdue': `Invoice ${inv.number || ''} (${amount}) is overdue`,
        'invoice.marked_uncollectible': `Invoice ${inv.number || ''} (${amount}) marked uncollectible`,
      };
      if (note[event.type]) await audit({ firm: out.firm, actorType: 'system', actorLabel: 'Stripe', type: `billing.${event.type.slice(8)}`, summary: note[event.type], resourceType: 'firm', resourceId: out.firm });
    }
    return out;
  }
  if (event.type === 'customer.deleted') {
    const firm = await firmFor(obj.id, obj.metadata?.firm_id);
    if (!firm) return { ignored: 'no firm for this customer' };
    const pb = await adminPb();
    await pb.collection('firms').update(firm.id, { stripe_customer: '', stripe_subscription: '', billing_status: 'canceled', billing_synced: new Date().toISOString() });
    await audit({ firm: firm.id, actorType: 'system', actorLabel: 'Stripe', type: 'billing.customer_deleted', summary: 'The Stripe customer was deleted; the firm is no longer billed through Stripe', resourceType: 'firm', resourceId: firm.id });
    return { firm: firm.id };
  }
  return { ignored: `not handled: ${event.type}` };
}
