/// <reference path="../pb_data/types.d.ts" />
// Two-step sign-in for lawyers (launch blocker 7). The users already carry the
// authenticator fields from the super admin work (1790001000_tenancy.js:
// totp_enabled, totp_secret, totp_pending, totp_last_step, recovery_hashes).
// This adds the firm switch: when require_2fa is on, everyone in the firm
// sets up an authenticator at their next sign-in. Only the app writes it
// (firms.updateRule stays null). pb_hooks/two_factor.pb.js makes the app's
// sign-in route the only way in for anyone the second step applies to.
migrate((app) => {
  const firms = app.findCollectionByNameOrId('firms');
  if (!firms.fields.getByName('require_2fa')) firms.fields.add(new Field({ name: 'require_2fa', type: 'bool' }));
  app.save(firms);
}, (app) => {
  const firms = app.findCollectionByNameOrId('firms');
  firms.fields.removeByName('require_2fa');
  app.save(firms);
});
