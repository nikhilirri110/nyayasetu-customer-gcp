// Pure rules for Stripe billing: key mode checks, how a Stripe subscription
// maps onto a firm, and amounts. No I/O, so every rule here is unit tested.

export type StripeMode = 'test' | 'live';

/** Which mode a secret or restricted key belongs to (null if it is not a Stripe key). */
export function keyMode(key: string | undefined | null): StripeMode | null {
  const m = /^(sk|rk)_(test|live)_/.exec(String(key || ''));
  return m ? (m[2] as StripeMode) : null;
}

/**
 * The key this deployment may use. Live keys are refused unless STRIPE_LIVE=1
 * is set on purpose, so a live key pasted into a test setup cannot charge anyone.
 */
export function checkStripeKey(env: Record<string, string | undefined>): { key: string; mode: StripeMode } | { error: string } {
  const key = (env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return { error: 'Stripe is not set up on this server (STRIPE_SECRET_KEY)' };
  const mode = keyMode(key);
  if (!mode) return { error: 'STRIPE_SECRET_KEY is not a Stripe secret or restricted key' };
  if (mode === 'live' && env.STRIPE_LIVE !== '1') return { error: 'A live Stripe key is set but STRIPE_LIVE is not 1. Refusing to charge real cards.' };
  if (mode === 'test' && env.STRIPE_LIVE === '1') return { error: 'STRIPE_LIVE=1 but the key is a test key' };
  return { key, mode };
}

export type FirmStatus = 'trial' | 'active' | 'suspended' | 'cancelled';

/**
 * The firm status a Stripe subscription status calls for, or null to leave
 * the firm as it is. Late payment alone never locks a law firm out: past_due
 * keeps access and is shown as a warning; unpaid locks only when
 * STRIPE_SUSPEND_UNPAID=1. A cancelled or expired subscription ends access.
 */
export function firmStatusFor(stripeStatus: string, opts: { suspendUnpaid?: boolean } = {}): FirmStatus | null {
  switch (stripeStatus) {
    case 'trialing': return 'trial';
    case 'active': return 'active';
    case 'past_due': return 'active';
    case 'unpaid': return opts.suspendUnpaid ? 'suspended' : null;
    case 'paused': return 'suspended';
    case 'canceled':
    case 'incomplete_expired': return 'cancelled';
    default: return null; // incomplete: waiting for the first payment
  }
}

/** Monthly value of a recurring amount (smallest currency unit). */
export function monthlyAmount(amount: number, interval: string, count = 1): number {
  const n = Math.max(1, count || 1);
  switch (interval) {
    case 'year': return amount / (12 * n);
    case 'week': return (amount * 52) / (12 * n);
    case 'day': return (amount * 365) / (12 * n);
    default: return amount / n;
  }
}

/** Currencies Stripe counts in whole units (no cents). */
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);

/** Major units (e.g. 1500 USD) to Stripe's smallest unit (150000). */
export function toMinor(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toLowerCase()) ? Math.round(amount) : Math.round(amount * 100);
}
export function fromMinor(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toLowerCase()) ? amount : amount / 100;
}

/** Product id per plan, the same in test and live, so setup is idempotent. */
export function planProductId(plan: string): string {
  return `cgpt_plan_${plan.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

/** Stripe seconds (or null) to the PocketBase date format, '' for none. */
export function pbDate(seconds: number | null | undefined): string {
  return seconds ? new Date(seconds * 1000).toISOString().replace('T', ' ') : '';
}

/** Webhook events the app listens to (the endpoint is created with exactly these). */
export const WEBHOOK_EVENTS = [
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'customer.subscription.trial_will_end',
  'invoice.created',
  'invoice.finalized',
  'invoice.updated',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_action_required',
  'invoice.voided',
  'invoice.marked_uncollectible',
  'invoice.overdue',
  'customer.deleted',
] as const;

export type BillingMode = 'stripe' | 'manual';

/**
 * How a firm is billed. Set explicitly once billing starts or the platform owner
 * switches; a firm never linked to Stripe is billed manually by default.
 */
export function billingMode(firm: { billing_mode?: string; stripe_subscription?: string }): BillingMode {
  if (firm.billing_mode === 'manual' || firm.billing_mode === 'stripe') return firm.billing_mode;
  return firm.stripe_subscription ? 'stripe' : 'manual';
}

export const PAYMENT_METHODS = ['bank_transfer', 'wire', 'upi', 'cheque', 'cash', 'card_offline', 'other'] as const;
export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  bank_transfer: 'Bank transfer', wire: 'Wire', upi: 'UPI', cheque: 'Cheque', cash: 'Cash', card_offline: 'Card (outside Stripe)', other: 'Other', stripe: 'Stripe',
};

/** The day a payment covering one month from `from` runs to (same day next month, clamped). */
export function oneMonthFrom(from: Date): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(from.getUTCDate(), last));
  return d;
}
