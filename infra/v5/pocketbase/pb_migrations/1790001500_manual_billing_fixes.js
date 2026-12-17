/// <reference path="../pb_data/types.d.ts" />
// Manual billing fixes.
//
// 1. billing_payments is read only through the app's API, which leaves out the
//    platform owner's private note, who recorded a payment and voided rows.
//    Firm admins could read all of that straight from PocketBase; now nobody
//    but the server can.
// 2. billing_payments.renews_before: the firm's paid-through date before the
//    payment, so voiding it can put the date back exactly. Existing rows take
//    their period start, the closest record there is.

migrate((app) => {
  const pays = app.findCollectionByNameOrId('billing_payments');
  pays.listRule = null;
  pays.viewRule = null;
  pays.fields.add(new Field({ name: 'renews_before', type: 'date' }));
  app.save(pays);
  app.db().newQuery("UPDATE billing_payments SET renews_before = period_start WHERE stripe_invoice = ''").execute();
}, (app) => {
  const LIVE = '@request.auth.id != "" && @request.auth.disabled = false';
  const pays = app.findCollectionByNameOrId('billing_payments');
  pays.listRule = LIVE + ' && firm = @request.auth.firm && @request.auth.role = "admin"';
  pays.viewRule = pays.listRule;
  pays.fields.removeByName('renews_before');
  app.save(pays);
});
