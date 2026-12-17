/// <reference path="../pb_data/types.d.ts" />
// Rate limits on the PocketBase API (launch review: security H1 and M6).
//
// PocketBase ships with rate limiting off. These rules limit guests (callers
// with no session) per client address: sign-in attempts, one-time codes,
// creates and the API as a whole. Signed-in callers and the app's own
// superuser (the app and the engine) are not limited by these rules, because
// the app checks every lawyer session from its own container address and one
// shared bucket would throttle the whole firm.
//
// Behind Traefik every request reaches PocketBase from a proxy address, so
// the real client comes from X-Forwarded-For. Traefik replaces any
// client-sent X-Forwarded-For with the real peer address, and the app's /pb
// proxy passes that header on unchanged, so the RIGHTMOST address is the
// client (useLeftmostIP false: a client cannot pick its own bucket).
//
// Superuser MFA is NOT turned on here: the app and the engine sign in as the
// superuser with a password only, and MFA would lock them out. The superuser
// API is no longer published (docker-compose.prod.yml routes /pb/api through
// the app's allow-list), which is the control for now.
migrate((app) => {
  const s = app.settings();
  unmarshal({
    trustedProxy: { headers: ['X-Forwarded-For'], useLeftmostIP: false },
    rateLimits: {
      enabled: true,
      rules: [
        // Password, code and OAuth sign-in: a whole office behind one address
        // signs in a few times a minute at most.
        { label: '*:auth', audience: '@guest', duration: 60, maxRequests: 15 },
        { label: '*:requestOTP', audience: '@guest', duration: 60, maxRequests: 6 },
        { label: '*:requestPasswordReset', audience: '@guest', duration: 60, maxRequests: 3 },
        { label: '*:create', audience: '@guest', duration: 10, maxRequests: 10 },
        { label: '/api/batch', audience: '@guest', duration: 1, maxRequests: 3 },
        // File downloads carry a ?token, not a session, so they count as guest: a
        // whole office behind one address opens many previews at once.
        { label: '/api/', audience: '@guest', duration: 10, maxRequests: 1000 },
      ],
    },
  }, s);
  app.save(s);
}, (app) => {
  const s = app.settings();
  unmarshal({ rateLimits: { enabled: false } }, s);
  app.save(s);
});
