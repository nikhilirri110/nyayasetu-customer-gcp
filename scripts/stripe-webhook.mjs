// Create (or update) the Stripe webhook endpoint for a deployment.
//
//   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-webhook.mjs https://app.in.councilgpt.com/api/stripe/webhook
//
// Prints the signing secret once, on creation: put it in STRIPE_WEBHOOK_SECRET.
// Running it again for the same URL updates the event list and keeps the secret.
// Keep EVENTS in step with WEBHOOK_EVENTS in lib/os/billing-map.ts.
import Stripe from 'stripe';

const EVENTS = [
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed', 'customer.subscription.trial_will_end',
  'invoice.created', 'invoice.finalized', 'invoice.updated', 'invoice.paid', 'invoice.payment_failed',
  'invoice.payment_action_required', 'invoice.voided', 'invoice.marked_uncollectible', 'invoice.overdue',
  'customer.deleted',
];

const url = process.argv[2];
const key = process.env.STRIPE_SECRET_KEY || '';
if (!url || !/^https:\/\//.test(url)) { console.error('Usage: node scripts/stripe-webhook.mjs https://<domain>/api/stripe/webhook'); process.exit(1); }
if (!/^(sk|rk)_(test|live)_/.test(key)) { console.error('Set STRIPE_SECRET_KEY'); process.exit(1); }
if (/_live_/.test(key) && process.env.STRIPE_LIVE !== '1') { console.error('Live key: set STRIPE_LIVE=1 to confirm'); process.exit(1); }

const stripe = new Stripe(key);
const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((w) => w.url === url);
if (existing) {
  await stripe.webhookEndpoints.update(existing.id, { enabled_events: EVENTS, disabled: false });
  console.log(`Updated ${existing.id} (${url}). The signing secret is unchanged; find it in the Stripe dashboard if you need it again.`);
} else {
  const w = await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS, description: 'CouncilGPT billing', metadata: { app: 'councilgpt' } });
  console.log(`Created ${w.id} for ${url}`);
  console.log(`STRIPE_WEBHOOK_SECRET=${w.secret}`);
}
