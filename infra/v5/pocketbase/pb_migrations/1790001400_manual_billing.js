/// <reference path="../pb_data/types.d.ts" />
// Manual billing: the platform owner can bill a firm outside Stripe and record
// what it paid (bank transfer, cheque, UPI, cash...), or mark a Stripe invoice
// as paid outside Stripe.
//
// 1. firms.billing_mode: 'stripe' or 'manual'. In manual mode Stripe never
//    changes the firm's access, even if its old subscription ends.
// 2. billing_payments: the ledger of payments recorded by the platform owner.
//    A payment is never deleted; a mistake is voided with a reason. Firm
//    admins can read their own firm's payments (their receipts).

const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';

migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  firms.fields.add(new Field({ name: 'billing_mode', type: 'text', max: 10 }));
  app.save(firms);
  const users = app.findCollectionByNameOrId('users');

  app.save(new Collection({
    type: 'base', name: 'billing_payments',
    listRule: LIVE + ' && firm = @request.auth.firm && @request.auth.role = "admin"',
    viewRule: LIVE + ' && firm = @request.auth.firm && @request.auth.role = "admin"',
    createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { name: 'firm', type: 'relation', collectionId: firms.id, maxSelect: 1, required: true, cascadeDelete: true },
      // Smallest currency unit (cents, paise).
      { name: 'amount', type: 'number', min: 0, required: true },
      { name: 'currency', type: 'text', max: 3, required: true },
      // bank_transfer, cheque, upi, wire, cash, card_offline, other
      { name: 'method', type: 'text', max: 20, required: true },
      { name: 'reference', type: 'text', max: 200 },
      { name: 'received_at', type: 'date', required: true },
      { name: 'period_start', type: 'date' },
      { name: 'period_end', type: 'date' },
      { name: 'note', type: 'text', max: 2000 },
      // Set when the payment settled a Stripe invoice (marked paid outside Stripe).
      { name: 'stripe_invoice', type: 'text', max: 100 },
      { name: 'recorded_by', type: 'relation', collectionId: users.id, maxSelect: 1 },
      { name: 'voided', type: 'bool' },
      { name: 'void_reason', type: 'text', max: 500 },
      { name: 'voided_at', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_billing_payments_firm ON billing_payments (firm, received_at)'],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId('billing_payments')); } catch (_) {}
  const firms = app.findCollectionByNameOrId('firms');
  firms.fields.removeByName('billing_mode');
  app.save(firms);
});
