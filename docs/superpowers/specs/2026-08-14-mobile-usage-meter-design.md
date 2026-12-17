# Mobile Usage Meter — Design

**Date:** 2026-08-14
**Repos:** `councilgpt/lisa` (one new route + helper) and `councilgpt/mobile` (Flutter UI)
**Status:** Approved

## Goal

Show mobile users their monthly usage the way the web does: a `$spend / $limit` meter with a progress bar and an over-cap warning. Scope is deliberately the **meter only** — no ledger table, no recent-runs list, no per-agent breakdown.

## Context (as built today)

- Web shows usage in the sidebar (`components/usage-indicator.tsx`: `$X.XX / $200`, progress bar, color thresholds) and in Settings. Data comes from the `users` record (`usage_period`, `usage_period_start`, `monthly_cap`, `unlimited`) read directly from PocketBase, with cap resolution in `lib/usage-limits.ts` (unlimited → no cap; per-user `monthly_cap` override; else `global/limits` default `monthlyCapUsd`, TTL-cached).
- **Every customer-facing dollar is the stored internal cost × `MARKUP_MULTIPLIER` (2)** from `lib/billing/usage-display.ts`. Stored values are internal; displayed values are doubled.
- The month resets lazily: `usage_period_start` names the period; when it isn't the current UTC month, the effective spend is $0 (the worker overwrites on the next billed run).
- Send routes return HTTP **402** `{ error: 'Monthly spending limit reached.', code: 'quota_exceeded', cap, spent }` when over cap (`enforceQuota` in `lib/agent-runs-server.ts`, shared by web and mobile send paths). The 402 body's `cap`/`spent` are **raw internal** values.
- Mobile has no usage endpoint; its architecture is REST-only against `/api/mobile/*` with the PocketBase JWT as bearer (PocketBase itself is auth-only on mobile).

## Decisions

| Decision | Choice |
|---|---|
| Scope | Monthly meter only |
| Placement | Card in the existing user profile sheet + compact line at the bottom of the chat-history drawer |
| Data source | New `GET /api/mobile/usage` returning display-ready (marked-up) values; no direct PocketBase reads, no third copy of markup/period/cap logic |

## Backend (lisa)

### Pure helper: `lib/usage-summary.ts`

`buildUsageSummary(user, effectiveCapUsd)` — takes the user record fields (`usage_period`, `usage_period_start`, `unlimited`) plus the already-resolved internal cap, and returns the display-ready summary:

- Read-only lazy month reset: if `periodKeyOf(usage_period_start)` ≠ current period key (reusing `lib/usage-limits.ts` helpers), effective internal spend is 0. **No writes.**
- Markup: `periodSpend` and `limit` are internal values × `MARKUP_MULTIPLIER`.
- `unlimited: true` → `limit: null`, `isOverCap: false`.
- `isOverCap` = internal spend ≥ internal cap (only when a cap applies) — same comparison `enforceQuota` uses, so the meter and the 402 agree.
- Currency values rounded to 2 decimals for display.

Unit-tested with vitest (current month vs stale month, markup applied to both spend and limit, unlimited, monthly_cap override passthrough, over-cap boundary).

### Route: `GET /api/mobile/usage`

- Auth: `createAuthenticatedPB`; the route's own `pb.collection('users').getOne(userId)` validates the token against PocketBase (same natural validation as the other mobile data routes — no explicit `authRefresh` needed).
- Cap resolution via the existing `lib/usage-limits.ts` (`refreshLimitsFromGlobal` + `resolveEffectiveCap` or their exported equivalents; whatever the module actually exports is the source of truth — the route must not re-implement resolution).
- Response 200:

```json
{ "periodSpend": 8.24, "limit": 200, "unlimited": false, "isOverCap": false, "period": "2026-08" }
```

`limit` is `null` when unlimited. Errors: 401/404/500 `{ error }` per the mobile convention.

## Mobile (Flutter)

### Service & model

- `UsageSummary` model (`lib/features/usage/models/usage_summary.dart`): `periodSpend: double`, `limit: double?`, `unlimited: bool`, `isOverCap: bool`, `period: String`; tolerant `fromJson`.
- `UsageService` (`lib/features/usage/services/usage_service.dart`) on the shared `ApiClient`: `getUsage() → Future<UsageSummary>` hitting `${AppConfig.apiHost}/api/mobile/usage` (new const `mobileUsageApiUrl` in `AppConfig`). Uses `ApiClient.check` (401/403 → logout path is correct here).

### Provider

- `UsageNotifier` (Riverpod, `lib/features/usage/providers/usage_provider.dart`): state `{ summary: UsageSummary?, isLoading }`; `load()` (no-throw — failure leaves summary null), `refresh()`.
- Refresh triggers: chat-history drawer opened, profile sheet opened, and after each run completes (where the chat provider already fetches `RunMeta`).

### UI: `UsageMeter` (`lib/shared/widgets/usage_meter.dart`)

One widget, `variant: card | compact`:

- **Card** (in `user_profile_sheet.dart`, above Logout): "This month" label, `$X.XX / $Y.YY`, progress bar colored by fraction (accent < 70%, orange ≥ 70%, red ≥ 90% — the web's escalation), red "Limit reached — contact your admin" line when `isOverCap`. `unlimited` → `$X.XX this month`, no bar.
- **Compact** (pinned at the bottom of `chat_history_drawer.dart`): one line `$X.XX / $Y.YY` above a 3 px bar, same colors. When `unlimited`, it shows the `$X.XX this month` text only, no bar.
- When `summary == null` (loading/failed): render nothing (usage must never block or clutter chat). No spinner in the drawer; the card may show a brief shimmer if trivially available.

### Over-cap send handling

The mobile send error path maps HTTP 402 / `quota_exceeded` to a specific toast — "Monthly spending limit reached." — and triggers `usageProvider.refresh()` so the meter turns red in sync. No composer lockout (the server enforces; a retry simply 402s again).

### Testing

- `UsageService`: MockClient tests — path, bearer header, parsing, `limit: null`.
- Provider: refresh-after-run-completion wiring.
- Widget: card variant normal / over-cap / unlimited states.

## Out of scope

- Ledger, recent runs, per-agent breakdown, realtime subscription (mobile refreshes on the triggers above instead of subscribing to the `users` record).
- Fixing the web's raw-vs-marked-up banner inconsistency (`assistant-chat.tsx:3464`) — noted, not touched.
- Billing/plan UI.

## Rollout

The mobile build depends on the new lisa route — deploy lisa before or with the mobile release (same ordering constraint as the cases/improve/voice feature).
