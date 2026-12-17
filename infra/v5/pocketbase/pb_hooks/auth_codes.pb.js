/// <reference path="../pb_data/types.d.ts" />
// Sign-in codes (users OTP, see 1790001800_email_codes.js).
// PocketBase itself stops wrong-code guessing (429 "Too many attempts" after a
// few misses). This adds the other limit: one address gets at most 5 codes in
// 15 minutes, so nobody can flood an inbox, and codes go only to active accounts. Counted per address, not per IP:
// every request reaches PocketBase through the same proxy. Unknown addresses
// get the same answer as known ones, so the form does not reveal who has an account.

// New accounts come only from the app (invitation, firm admin, platform owner),
// so they start verified; see 1790001800_email_codes.js for why that matters.
onRecordCreate((e) => {
  e.record.setVerified(true);
  e.next();
}, "users");

routerUse((e) => {
  if (e.request.method !== "POST" || e.request.url.path !== "/api/collections/users/request-otp") return e.next();
  const email = String((e.requestInfo().body || {}).email || "").trim().toLowerCase();
  if (email) {
    // Only people with a working account get an email. PocketBase already sends
    // nothing for unknown addresses; deactivated accounts (and people of a
    // suspended firm) cannot sign in, so they get the same silent answer.
    let user = null;
    try { user = e.app.findAuthRecordByEmail("users", email); } catch (_) { /* unknown: PocketBase answers without sending */ }
    if (user && user.getBool("disabled")) return e.json(200, { otpId: $security.randomString(15) });
    const store = $app.store();
    const now = Date.now();
    const key = "otp_req:" + email;
    const recent = (store.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (recent.length >= 5) throw new ApiError(429, "Too many codes requested. Wait a few minutes and try again.");
    recent.push(now);
    store.set(key, recent);
  }
  return e.next();
});
