# Notifications centre and connector health

## Problem

Two related gaps, both discovered while smoke-testing the connector merge.

**Dead permissions are invisible.** When a vendor revokes a refresh token, the
worker logs `invalid_grant` and silently drops that provider from the agent's
tool set. The Settings → Connectors panel still renders the connector green,
because it only reads rows from the `connectors` collection and never checks
whether the stored token still works. The user's only signal is the agent
saying "Gmail isn't connected" — which is both wrong (it *is* connected) and
unactionable.

**Notifications have nowhere to land.** A `notifications` collection already
exists in PocketBase and `lib/doc-comments.ts` writes `doc_mention` records to
it, but nothing in the app ever reads them. They have been accumulating unseen.

## Approach

Extend the existing `notifications` collection rather than add a parallel one.
A separate `user_alerts` collection would keep case-scoped and system-scoped
messages apart, but that means two schemas, two hooks and two list UIs for what
the user experiences as one inbox. A client-only (localStorage) store cannot
support "must be acknowledged" across devices. The existing collection already
carries `user_id`, `readAt`, `link` and correct per-user access rules.

## Data model

### `notifications` — three new fields

| Field | Type | Purpose |
| --- | --- | --- |
| `mandatory` | bool, default false | Renders in the pinned "Action required" section with a **Got it** button instead of a dismiss `×` |
| `acknowledgedAt` | date, optional | Set by **Got it**. Distinct from `readAt`, which only means the list has been opened |
| `dedupeKey` | text, optional | e.g. `connector_revoked:gmail`. Stops one broken connector producing a notification per agent run |

`caseId` is already optional, so system notifications need no rule change there.

The existing create rule requires case membership and is left untouched.
System notifications are written server-side with the admin client, which
bypasses collection rules — so client write access is not widened.

**Dedupe semantics.** At most one *unacknowledged* notification per
`user_id` + `dedupeKey`. Acknowledging therefore does not permanently silence
the condition: a *later* refresh failure raises a fresh notification. This is
deliberate — "must be acknowledged" means the user dismisses that message, not
that they opt out of the underlying problem forever.

**Enforced by a partial unique index, not by a read.** The first
implementation checked for an existing record and then created one. That
produced duplicate rows within minutes of testing: the worker and the panel's
health check run concurrently (as do two open tabs, and React's dev-mode double
effect), so both read zero and both wrote. Verified against staging — five
concurrent creates with one key yielded five rows.

The fix is `idx_notifications_dedupe_open`:

```sql
CREATE UNIQUE INDEX idx_notifications_dedupe_open
  ON notifications (user_id, dedupeKey)
  WHERE dedupeKey != '' AND acknowledgedAt = ''
```

The predicate is what makes recurrence work: acknowledging sets
`acknowledgedAt`, which drops the row out of the index, so the next genuine
failure can insert again. Re-verified after the change — five concurrent
creates now yield exactly one row and four rejections.

`createUserNotification` keeps the pre-read as a cheap fast path that avoids
most write attempts, and treats a unique-constraint rejection as a clean
"already exists" rather than an error. Note that PocketBase stores an unset
date as `''`, not `null`, which both the filter and the index predicate rely on.

### `connectors` — two new fields

| Field | Type | Purpose |
| --- | --- | --- |
| `needs_reconnect` | bool, default false | Single source of truth for connector health |
| `last_error` | text, optional | The vendor message, for display and debugging |

## Detection

`needs_reconnect` is written from two places. Neither polls.

**Reactive — the worker.** `agent-worker/src/lib/connector-tokens.ts` already
catches refresh failures. On a *revocation* it sets `needs_reconnect = true`,
stores `last_error`, and creates the deduped notification. On any successful
refresh it clears both fields.

**On-open — the app.** `GET /api/connectors/health` is called by the Connectors
panel on mount. To stay cheap it probes only connectors whose
`token_expires_at` has already passed; an unexpired access token is valid by
definition, so refreshing it would teach us nothing.

### Revoked vs transient

Only a vendor statement that the *grant* is bad may flip the flag. A 500, a
timeout or a network error must not — those are transient and would produce
false alarms.

Treated as revoked (matched against the vendor's error body):

- `invalid_grant` — both Google and Microsoft
- `AADSTS700082` — Microsoft refresh token expired through inactivity
- `AADSTS50173` — credentials changed since the token was issued
- `AADSTS65001` — user or admin revoked consent
- `invalid_client` is **not** included: that means *our* app credentials are
  wrong, which no amount of user reconnecting will fix

This lives in one small classifier, `isGrantRevoked(message)`, duplicated
across the app and worker packages because they do not share a module graph.
Both copies are unit-tested against the same fixtures.

## UI

### Sidebar

The footer's **Support** mailto is replaced by a **Notifications** button
carrying a count badge. Support moves into the existing user dropdown, above
Log out, so the link is not lost.

Badge count = unacknowledged mandatory + unread non-mandatory.

### Panel

A popover anchored to the sidebar button, opening to the right (matching the
user dropdown's `side="right"`).

- **Action required** — mandatory and unacknowledged, pinned to the top. Each
  has its primary action (e.g. *Reconnect*, which deep-links to
  Settings → Connectors) and a **Got it** button.
- **Earlier** — everything else, each dismissable with `×` (which deletes the
  record; the delete rule already allows a user to delete their own).
- Opening the panel marks visible non-mandatory items read. Mandatory items
  stay in place until explicitly acknowledged.
- Empty state: "You're all caught up."

### Connectors panel

A connector with `needs_reconnect` renders a "Reconnect" state — an amber
badge and a button that restarts the OAuth flow — instead of the misleading
green toggle. `GET /api/connectors` returns the two new fields.

### Settings deep-linking

`SettingsPage` reads `?section=` and initialises `activeSection` from it, so
`/dashboard/settings?section=connectors` opens the right panel. Without this
the notification's action button cannot land the user anywhere useful.

## Testing

- `isGrantRevoked` — table test over real vendor error bodies, both packages.
  Must include the negative cases (500, timeout, `invalid_client`).
- Dedupe — a second failure with an unacknowledged notification present creates
  nothing; a second failure *after* acknowledgement creates a new one.
- Health route — an unexpired connector is not probed; an expired one is;
  a transient failure leaves `needs_reconnect` untouched.
- Notification selectors — badge count and the mandatory/dismissable split,
  tested as pure functions over fixture records.

## Out of scope

- Reworking `components/realtime-notifications.tsx` (transient toasts). It
  keeps its current behaviour; unifying it with this inbox is separate work.
- Wiring FCM push to write inbox records.
- Per-type notification preferences.
