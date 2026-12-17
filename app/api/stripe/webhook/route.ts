// POST /api/stripe/webhook: Stripe event deliveries. The signature is checked
// against the raw body (STRIPE_WEBHOOK_SECRET), each event is applied once, and
// a failure answers 500 so Stripe retries with backoff.
import { handle } from '@/lib/os/server';
import { processEvent, verifyWebhook } from '@/lib/os/billing';

export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  const event = verifyWebhook(raw, req.headers.get('stripe-signature'));
  const out = await processEvent(event);
  return Response.json({ received: true, state: out.state });
});
