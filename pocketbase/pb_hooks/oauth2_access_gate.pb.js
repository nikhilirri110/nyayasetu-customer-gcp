/// <reference path="../pb_data/types.d.ts" />

// ---------------------------------------------------------------------------
// OAuth2 access gate — LISA only admits PRE-APPROVED users.
//
// PocketBase's default OAuth2 behaviour is to AUTO-CREATE a user record for any
// provider identity that signs in. We do NOT want that: an unapproved person
// must never get a database record. They should be turned away and sent to the
// request-access page instead.
//
// This hook runs during the OAuth2 auth request, BEFORE any record is written,
// and aborts the request (rolling back the would-be insert) when:
//   1. the OAuth identity has no existing user record  -> would be a new signup
//   2. the existing user is not approved (status != true) -> inactive account
//
// The thrown message starts with "oauth2_not_authorized" so the web client can
// detect it and route the person to /login/request without showing a scary
// error. Because we throw before e.next(), PocketBase never persists the record.
//
// Deploy: drop this file in the PocketBase server's `pb_hooks/` directory (next
// to the pocketbase executable / pb_data). PocketBase auto-reloads pb_hooks, so
// no manual restart is needed. Applies to the `users` auth collection only.
// ---------------------------------------------------------------------------
onRecordAuthWithOAuth2Request((e) => {
  // No matching user record exists -> this would create a brand-new account.
  if (e.isNewRecord) {
    throw new BadRequestError(
      "oauth2_not_authorized: this account is not approved — please request access"
    );
  }

  // Existing user, but not approved/active.
  if (!e.record || !e.record.getBool("status")) {
    throw new BadRequestError(
      "oauth2_not_authorized: this account is not approved — please request access"
    );
  }

  e.next();
}, "users");
