# PocketBase server hooks

These files configure the PocketBase server at `us.councilgpt.com`. They are **not
loaded by the Next.js app** — they must be deployed to the PocketBase server's
`pb_hooks/` directory (next to the `pocketbase` executable and `pb_data/`).

PocketBase watches `pb_hooks/` and auto-reloads on change, so no manual restart is
needed after copying a file.

## `pb_hooks/oauth2_access_gate.pb.js`

Enforces that **only pre-approved users** (`status = true`) can sign in via Google
OAuth2. Brand-new Google identities are rejected **before any record is written**,
so unapproved people never get a database record — the web client catches the
rejection and sends them to `/login/request`.

This is required for the "Continue with Google" button: without it, PocketBase
auto-creates a `users` record for any Google account that signs in.
