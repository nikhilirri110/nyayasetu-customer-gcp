/// <reference path="../pb_data/types.d.ts" />
// Two-step sign-in (see lib/os/two-factor.ts and 1790002620_two_factor.js).
// A person with an authenticator turned on, or in a firm that requires one,
// cannot get a session straight from PocketBase with a password, an emailed
// code or OAuth. Only the app's sign-in route (/api/os/auth/login), which
// calls as the superuser, can sign them in, and it hands the session over
// only after the second step. Session refresh (authMethod "") is untouched.
onRecordAuthRequest((e) => {
  const m = e.authMethod;
  if ((m === "password" || m === "otp" || m === "oauth2") && !e.hasSuperuserAuth()) {
    let gated = e.record.getBool("totp_enabled");
    const firmId = e.record.getString("firm");
    if (!gated && firmId) {
      try { gated = e.app.findRecordById("firms", firmId).getBool("require_2fa"); } catch (_) { /* firm missing: not gated */ }
    }
    if (gated) throw new ForbiddenError("Sign in on the Nyaya Setu sign-in page.");
  }
  return e.next();
}, "users");
