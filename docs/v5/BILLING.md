# Billing (Stripe)

Firms are billed through Stripe. Each firm has one Stripe customer and one
monthly subscription at the price agreed with the firm. Stripe is the source of
truth for money; the app keeps a copy of what Stripe says so pages and revenue
numbers never wait on Stripe.

Status: **sandbox only** (Stripe account AequitasAI, test mode). Nothing here
can charge a real card until the live switch below is made on purpose.

## How it works

| Piece | Where |
|---|---|
| Rules (key safety, status mapping, amounts) | `lib/os/billing-map.ts` |
| Stripe calls, webhook processing | `lib/os/billing.ts` |
| Revenue analytics | `lib/os/billing-analytics.ts` |
| Webhook endpoint | `POST /api/stripe/webhook` |
| Super admin | `/platform` (Revenue panel), firm page → **Billing** tab |
| Firm admin | Admin → **Billing** (invoices, Stripe customer portal) |
| Data | `firms.billing_*`, `firms.stripe_*`, `billing_invoices`, `billing_events` (migration `1790001300_billing.js`) |

- **Products**: one per plan, created on first use with fixed ids
  (`cgpt_plan_pilot`, `cgpt_plan_standard`, `cgpt_plan_enterprise`), so test
  and live set themselves up the same way.
- **Price**: the firm's monthly price as a flat amount on the plan's product.
  Seats travel in subscription metadata. Plan and price changes made under
  Subscription go to Stripe and apply from the next invoice (no proration).
  A firm's currency is fixed once billing starts (cancel and restart to change it).
- **Collection**: either *invoice by email* (default; Stripe emails the invoice,
  the firm pays by card or bank transfer within N days) or *charge the card on
  file*. Trials keep their end date; the first invoice follows the trial.
- **Webhooks**: every delivery is signature-checked, recorded once by event id
  (`billing_events`), and applied from a fresh read of the subscription or
  invoice, so retries and out-of-order deliveries end in Stripe's current state.
  A failure answers 500 and Stripe retries for three days. **Sync from Stripe**
  (overview) or **Sync** (firm) repairs anything missed.

### Manual billing (override Stripe)

Each firm's Billing tab on /platform has a **Stripe | Manual** switch.

- **Manual**: you bill the firm yourself (bank transfer, wire, UPI, cheque, cash).
  Stripe never changes the firm's access, even if an old Stripe subscription
  ends. When switching a firm that has a live Stripe subscription you choose:
  end it at period end, end it now, or keep it running. A firm never linked to
  Stripe is manual by default. Stripe updates never touch a manual firm's
  paid-through or trial dates, and plan or price changes under Subscription are
  not pushed to a subscription left running.
- **Back to Stripe**: only when Stripe is set up on the server. The firm's
  subscription is synced and access follows it again at once (an unpaid or
  paused subscription can sign the firm out). With no live subscription, access
  is left alone and nothing is billed until you start billing.
- **Record payment**: amount, currency, method, reference (UTR, cheque, wire
  number), date received and paid-through date (empty: one month on from the
  current paid-through date). The period always starts at the current
  paid-through date, so a late payment covers the days in arrears first. It
  moves the firm's paid-through date and counts as collected revenue. A mistake
  is **voided** with a reason, never deleted; voiding puts the paid-through date
  back to the latest remaining payment, or to what it was before the first one.
- **Mark paid** (Stripe mode): an open or draft Stripe invoice the firm paid
  outside Stripe is marked *paid out of band* in Stripe, so Stripe stops
  chasing it and both sides agree. This cannot be undone (issue a credit note
  in Stripe if needed).
- Analytics: manual firms count in monthly recurring revenue at their agreed
  price while active; their payments count as collected; a manual firm past its
  paid-through date shows under *Needs attention*. Payments that settled a
  Stripe invoice are not counted twice. A Stripe subscription ended while
  switching to manual is not churn.
- Firm admins see "Invoiced by CouncilGPT", the paid-through date and their
  payments as receipts (without your notes or who recorded them). While a
  Stripe subscription still runs or a Stripe invoice is open, they also see it
  with the invoices and the Stripe portal. Every action is on the firm's audit trail.
- Data: `firms.billing_mode`, `billing_payments` (migrations `1790001400_manual_billing.js`
  and `1790001500_manual_billing_fixes.js`; server access only, firm admins read it through the API),
  code in `lib/os/billing-manual.ts`.

### Access follows the subscription

| Stripe | Firm |
|---|---|
| trialing | trial |
| active | active |
| past_due | stays active; flagged on /platform and to the firm admin |
| unpaid | stays active unless `STRIPE_SUSPEND_UNPAID=1` (then suspended) |
| paused | suspended |
| canceled / expired | cancelled: everyone at the firm is signed out, data kept |

None of this applies to a firm in manual mode: its access is only what you set under Subscription.

A late payment never locks a law firm out by itself. Access changes only when
Stripe's status changes, so suspending a firm by hand on /platform is not undone
by an unrelated Stripe update. Every change is written to the firm's audit trail.

### Revenue analytics (/platform)

Monthly recurring revenue, annual run rate, revenue per paying firm, trial
revenue to come, money collected (30 days and this month), outstanding and
overdue invoices, churn this month (count, rate and monthly value), scheduled
cancellations, failed payments, a 12-month collected chart, firms that need
attention, and recent billing activity. INR and USD are always kept apart,
never converted or added together.

## Environment

| Variable | |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` now. For live, prefer a restricted key (`rk_live_…`) with write on Customers, Subscriptions, Invoices, Products, Prices, Customer portal; read on Payment methods and Events. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the endpoint (below). Without it the webhook answers 503 and the panel shows a warning. |
| `STRIPE_LIVE` | Must be `1` for a live key to be accepted. A live key without it, or `1` with a test key, is refused. |
| `STRIPE_SUSPEND_UNPAID` | `1` = suspend a firm whose subscription is unpaid after all retries. |
| `STRIPE_PORTAL_CONFIGURATION` | Optional. Otherwise the app creates a portal configuration (invoices, payment method, billing details; no self-cancel). |

Local: the keys are in `.env.local` (git-ignored). Docker (`docker-compose.v5.yml`)
reads them from `.env` next to the compose file.

## Set up a deployment

```sh
# 1. keys in .env.prod (STRIPE_SECRET_KEY)
# 2. webhook endpoint; prints STRIPE_WEBHOOK_SECRET once
STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-webhook.mjs https://app.in.councilgpt.com/api/stripe/webhook
# 3. put STRIPE_WEBHOOK_SECRET in .env.prod and restart the app
```

Then on `/platform`: a firm's **Subscription** tab must have a monthly price and a
billing email; **Billing** tab → *Start billing*.

In the Stripe dashboard (once per account, not code): business name, logo and
support email for invoices and receipts; **Settings → Billing → Subscriptions and
emails**: retry schedule, what happens after retries fail (mark unpaid
recommended), and invoice/receipt/failed-payment emails to customers.

## Testing

- Unit: `npx vitest run __tests__/billing.test.ts` (key safety, status mapping,
  amounts, analytics, signatures, webhook event list).
- End to end against the sandbox, on a **throwaway** PocketBase only (it creates
  made-up firms; never the real client PB):

  ```sh
  docker build -t cgpt-billtest-pb infra/v5/pocketbase
  docker run -d --name cgpt-billtest-pb -p 127.0.0.1:8096:8090 -e PB_ADMIN_EMAIL=admin@billtest.local -e PB_ADMIN_PASSWORD=billtest-local-admin cgpt-billtest-pb
  STRIPE_E2E=1 OS_PB_URL=http://127.0.0.1:8096 OS_PB_ADMIN_EMAIL=admin@billtest.local OS_PB_ADMIN_PASSWORD=billtest-local-admin \
    STRIPE_SECRET_KEY=sk_test_... npx vitest run __tests__/billing.stripe.test.ts
  docker rm -f cgpt-billtest-pb
  ```

  Covers: invoicing by email, invoice copy, duplicate deliveries, payment,
  price change and currency refusal, customer portal, cancel at period end and
  resume, cancel now (people signed out), and with a Stripe test clock an INR
  card subscription renewing a month later with a failed payment (past due,
  firm keeps access).

## Going live (checklist)

1. Activate the Stripe account (business details, bank account). The account is
   US-based; INR prices work in test. Before charging Indian firms in INR,
   confirm with Stripe that live INR presentment and recurring card payments
   (RBI e-mandate rules) fit; *invoice by email* avoids stored-card mandates.
2. Decide tax: Stripe Tax (US sales tax, India GST on exported services) is not
   switched on in code. If needed, enable it in Stripe and add `automatic_tax`.
3. Create a restricted live key, set `STRIPE_SECRET_KEY=rk_live_…` and `STRIPE_LIVE=1`.
4. Run `scripts/stripe-webhook.mjs` with the live key for the production URL;
   set the new `STRIPE_WEBHOOK_SECRET`.
5. Set the dashboard billing settings above again in live mode (they are per mode).
6. Firms billed in the sandbox are not carried over: start billing again per firm.
