/// <reference path="../pb_data/types.d.ts" />
// Stripe billing.
//
// 1. Each firm can be linked to one Stripe customer and one subscription. The
//    firm record keeps a copy of what Stripe says (status, amount, period end)
//    so pages and analytics never wait on Stripe. Stripe stays the source of
//    truth: webhooks and "Sync" refresh the copy.
// 2. billing_events: every Stripe webhook event once (unique event id), so a
//    retried delivery is never applied twice. Server only.
// 3. billing_invoices: a copy of each invoice, for the firm's invoice list and
//    revenue analytics. The firm's own people can read their firm's invoices.

const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';

migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  firms.fields.add(new Field({ name: 'stripe_customer', type: 'text', max: 100, hidden: true }));
  firms.fields.add(new Field({ name: 'stripe_subscription', type: 'text', max: 100, hidden: true }));
  // Stripe's subscription status: trialing, active, past_due, unpaid, canceled, incomplete, paused.
  firms.fields.add(new Field({ name: 'billing_status', type: 'text', max: 40 }));
  firms.fields.add(new Field({ name: 'billing_collection', type: 'text', max: 40 }));
  // Recurring amount in the smallest currency unit (cents, paise), per interval.
  firms.fields.add(new Field({ name: 'billing_amount', type: 'number', min: 0 }));
  firms.fields.add(new Field({ name: 'billing_currency', type: 'text', max: 3 }));
  firms.fields.add(new Field({ name: 'billing_interval', type: 'text', max: 10 }));
  firms.fields.add(new Field({ name: 'billing_period_end', type: 'date' }));
  firms.fields.add(new Field({ name: 'billing_cancel_at', type: 'date' }));
  firms.fields.add(new Field({ name: 'billing_canceled_at', type: 'date' }));
  firms.fields.add(new Field({ name: 'billing_synced', type: 'date' }));
  app.save(firms);

  app.save(new Collection({
    type: 'base', name: 'billing_events', listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'stripe_event', type: 'text', max: 100, required: true },
      { name: 'type', type: 'text', max: 100, required: true },
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, cascadeDelete: false },
      { name: 'object_id', type: 'text', max: 100 },
      { name: 'livemode', type: 'bool' },
      // received → processed | ignored | failed
      { name: 'state', type: 'text', max: 20 },
      { name: 'error', type: 'text', max: 2000 },
      // Amount and currency of the object, for analytics (never card details).
      { name: 'amount', type: 'number' },
      { name: 'currency', type: 'text', max: 3 },
      { name: 'stripe_created', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_billing_events_event ON billing_events (stripe_event)',
      'CREATE INDEX idx_billing_events_type ON billing_events (type, created)',
    ],
  }));

  app.save(new Collection({
    type: 'base', name: 'billing_invoices',
    listRule: LIVE + ' && firm = @request.auth.firm && @request.auth.role = "admin"',
    viewRule: LIVE + ' && firm = @request.auth.firm && @request.auth.role = "admin"',
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'stripe_invoice', type: 'text', max: 100, required: true },
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, cascadeDelete: true },
      { name: 'stripe_subscription', type: 'text', max: 100 },
      { name: 'number', type: 'text', max: 100 },
      // draft, open, paid, uncollectible, void
      { name: 'status', type: 'text', max: 20 },
      { name: 'currency', type: 'text', max: 3 },
      { name: 'amount_due', type: 'number' },
      { name: 'amount_paid', type: 'number' },
      { name: 'amount_remaining', type: 'number' },
      { name: 'total', type: 'number' },
      { name: 'issued_at', type: 'date' },
      { name: 'due_at', type: 'date' },
      { name: 'paid_at', type: 'date' },
      { name: 'period_start', type: 'date' },
      { name: 'period_end', type: 'date' },
      { name: 'attempts', type: 'number' },
      { name: 'hosted_url', type: 'text', max: 1000 },
      { name: 'pdf_url', type: 'text', max: 1000 },
      { name: 'livemode', type: 'bool' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_billing_invoices_invoice ON billing_invoices (stripe_invoice)',
      'CREATE INDEX idx_billing_invoices_firm ON billing_invoices (firm, issued_at)',
    ],
  }));
}, (app) => {
  for (const n of ['billing_invoices', 'billing_events']) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
  const firms = app.findCollectionByNameOrId('firms');
  for (const n of ['stripe_customer', 'stripe_subscription', 'billing_status', 'billing_collection', 'billing_amount', 'billing_currency', 'billing_interval', 'billing_period_end', 'billing_cancel_at', 'billing_canceled_at', 'billing_synced']) firms.fields.removeByName(n);
  app.save(firms);
});
