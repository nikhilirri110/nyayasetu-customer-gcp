# Mobile Usage Meter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show mobile users a monthly `$spend / $limit` usage meter (profile sheet card + chat-drawer compact line) backed by a new display-ready `GET /api/mobile/usage` route.

**Architecture:** A pure lisa helper (`buildUsageSummary`) composes the existing cap-resolution/period helpers from `lib/usage-limits.ts` with the 2× markup from `lib/billing/usage-display.ts`; a thin mobile route serves it. Flutter gets a `UsageSummary` model, `UsageService` on the shared `ApiClient`, a Riverpod notifier, and one self-refreshing `UsageMeter` widget with card/compact variants. The chat provider refreshes usage after each run and maps HTTP 402 to a specific message.

**Tech Stack:** Next.js app router + vitest (lisa); Flutter/Riverpod (mobile).

**Spec:** `docs/superpowers/specs/2026-08-14-mobile-usage-meter-design.md` (lisa repo).

## Global Constraints

- Two repos. **lisa** = `/Users/hemanthkumar/Documents/GitHub/councilgpt/lisa`, work on branch `predev`. **mobile** = `/Users/hemanthkumar/Documents/GitHub/councilgpt/mobile`, create branch `feat/usage-meter` from `main` before Task 3.
- lisa gates: `npx tsc --noEmit` + `npx vitest run`. mobile gates: `flutter analyze` + `flutter test`. No new dependencies in either repo; do not touch lisa's package.json/lockfiles.
- All customer-facing dollars are internal cost × 2, computed ONLY via `customerVisibleUsage` from `lib/billing/usage-display.ts` — never re-declare the multiplier.
- Cap/period logic is reused from `lib/usage-limits.ts` (`resolveEffectiveCap`, `effectivePeriodSpend`, `currentPeriodKey`, `refreshLimitsFromGlobal`) — never re-implemented, and the route performs **no writes**.
- Route contract: `GET /api/mobile/usage` → 200 `{ periodSpend: number, limit: number|null, unlimited: boolean, isOverCap: boolean, period: "YYYY-MM" }`; 401/404/500 `{ error }`. `limit` is null exactly when `unlimited` is true.
- The usage meter must never block or clutter chat: with no data it renders nothing (`SizedBox.shrink`).
- Over-cap send toast text is exactly: `Monthly spending limit reached.`
- Commit after every task, in the repo the task touched, appending a blank line then `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` to each message.

## File Structure

| File | Responsibility |
|---|---|
| lisa `lib/usage-summary.ts` (create) | Pure display-summary builder (reset + markup + over-cap) |
| lisa `__tests__/usage-summary.test.ts` (create) | Unit tests for the builder |
| lisa `app/api/mobile/usage/route.ts` (create) | Thin authenticated GET adapter |
| mobile `lib/core/config/app_config.dart` (modify) | `mobileUsageApiUrl` const |
| mobile `lib/features/usage/models/usage_summary.dart` (create) | `UsageSummary` model + display getters |
| mobile `lib/features/usage/services/usage_service.dart` (create) | `getUsage()` via ApiClient |
| mobile `lib/features/usage/providers/usage_provider.dart` (create) | `UsageNotifier` (load/refresh, keep-last-on-error) |
| mobile `lib/shared/widgets/usage_meter.dart` (create) | `UsageMeter` widget, card + compact variants, self-refreshing |
| mobile `lib/features/chat/providers/chat_provider.dart` (modify) | refresh after run completion; 402 → specific message + refresh |
| mobile `lib/features/chat/widgets/user_profile_sheet.dart` (modify) | card variant above the options list |
| mobile `lib/features/chat/widgets/chat_history_drawer.dart` (modify) | compact variant pinned under the chat list |
| mobile tests under `test/features/usage/` + `test/shared/widgets/` | service, provider, widget tests |

---

### Task 1: lisa — `buildUsageSummary` helper

**Files:**
- Create: `lib/usage-summary.ts`
- Test: `__tests__/usage-summary.test.ts`

**Interfaces:**
- Consumes: `resolveEffectiveCap(user, limits?)`, `effectivePeriodSpend(user, now?)`, `currentPeriodKey(now?)`, types `Limits`/`UserLimitFields` from `@/lib/usage-limits`; `customerVisibleUsage(value)` from `@/lib/billing/usage-display`.
- Produces: `interface UsageSummary { periodSpend: number; limit: number | null; unlimited: boolean; isOverCap: boolean; period: string }` and `buildUsageSummary(user: UserLimitFields, opts?: { limits?: Limits; now?: Date }): UsageSummary`. Task 2 calls it.

- [ ] **Step 1: Write the failing test**

Create `__tests__/usage-summary.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildUsageSummary } from '@/lib/usage-summary'

// Fixed clock: August 2026. usage-limits period math is UTC calendar month.
const NOW = new Date('2026-08-14T12:00:00Z')
const LIMITS = { monthlyCapUsd: 100, perRunCapUsd: 0, currency: 'USD' }

describe('buildUsageSummary', () => {
  it('doubles spend and limit for display (2x markup)', () => {
    const s = buildUsageSummary(
      { usage_period: 4.12, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s).toEqual({
      periodSpend: 8.24,
      limit: 200,
      unlimited: false,
      isOverCap: false,
      period: '2026-08',
    })
  })

  it('reports $0 spend when usage_period_start is a previous month (lazy reset, read-only)', () => {
    const s = buildUsageSummary(
      { usage_period: 55, usage_period_start: '2026-07-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.periodSpend).toBe(0)
    expect(s.isOverCap).toBe(false)
  })

  it('uses the per-user monthly_cap override when positive', () => {
    const s = buildUsageSummary(
      { usage_period: 10, usage_period_start: '2026-08-01', monthly_cap: 500, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.limit).toBe(1000)
  })

  it('unlimited users get limit null and never over-cap', () => {
    const s = buildUsageSummary(
      { usage_period: 9999, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: true },
      { limits: LIMITS, now: NOW },
    )
    expect(s.limit).toBeNull()
    expect(s.unlimited).toBe(true)
    expect(s.isOverCap).toBe(false)
  })

  it('flags over-cap on the internal comparison (spend >= cap), matching enforceQuota', () => {
    const s = buildUsageSummary(
      { usage_period: 100, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.isOverCap).toBe(true)
    expect(s.periodSpend).toBe(200)
    expect(s.limit).toBe(200)
  })

  it('rounds display values to 2 decimals', () => {
    const s = buildUsageSummary(
      { usage_period: 0.005, usage_period_start: '2026-08-01', monthly_cap: 0, unlimited: false },
      { limits: LIMITS, now: NOW },
    )
    expect(s.periodSpend).toBe(0.01)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run (lisa repo root): `npx vitest run __tests__/usage-summary.test.ts`
Expected: FAIL — cannot resolve `@/lib/usage-summary`.

- [ ] **Step 3: Implement**

Create `lib/usage-summary.ts`:

```ts
import {
  currentPeriodKey,
  effectivePeriodSpend,
  resolveEffectiveCap,
  type Limits,
  type UserLimitFields,
} from '@/lib/usage-limits';
import { customerVisibleUsage } from '@/lib/billing/usage-display';

/**
 * Display-ready usage summary for the mobile app.
 *
 * Composes the existing cap-resolution + lazy-month-reset helpers with the
 * customer-facing markup so the mobile client never re-implements any of it.
 * Read-only: reports a stale period as $0 without writing anything (the
 * worker performs the real reset on the next billed run).
 */
export interface UsageSummary {
  /** Customer-visible spend this month (marked up), 2dp. */
  periodSpend: number;
  /** Customer-visible monthly limit (marked up), 2dp; null when unlimited. */
  limit: number | null;
  unlimited: boolean;
  /** Internal spend >= internal cap — the same comparison enforceQuota uses. */
  isOverCap: boolean;
  /** Current UTC period key, e.g. "2026-08". */
  period: string;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export function buildUsageSummary(
  user: UserLimitFields,
  opts: { limits?: Limits; now?: Date } = {},
): UsageSummary {
  const now = opts.now ?? new Date();
  const { cap, unlimited } = opts.limits
    ? resolveEffectiveCap(user, opts.limits)
    : resolveEffectiveCap(user);
  const internalSpend = effectivePeriodSpend(user, now);
  return {
    periodSpend: round2(customerVisibleUsage(internalSpend)),
    limit: unlimited ? null : round2(customerVisibleUsage(cap)),
    unlimited,
    isOverCap: !unlimited && internalSpend >= cap,
    period: currentPeriodKey(now),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run __tests__/usage-summary.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/lisa
git add lib/usage-summary.ts __tests__/usage-summary.test.ts
git commit -m "feat(usage): display-ready usage summary builder"
```

---

### Task 2: lisa — `GET /api/mobile/usage`

**Files:**
- Create: `app/api/mobile/usage/route.ts`

**Interfaces:**
- Consumes: `createAuthenticatedPB`, `handleAuthError` from `../_lib/auth` (path is correct from `app/api/mobile/usage/route.ts`); `refreshLimitsFromGlobal` from `@/lib/usage-limits`; `buildUsageSummary` from Task 1.
- Produces: the route contract in Global Constraints. Task 4's Flutter service consumes it. Note: the route's own `users.getOne` with the caller's token is the PocketBase validation (same pattern as the other mobile data routes); a forged token surfaces as 404 via collection rules.

- [ ] **Step 1: Write the route**

Create `app/api/mobile/usage/route.ts`:

```ts
import { createAuthenticatedPB, handleAuthError } from '../_lib/auth';
import { refreshLimitsFromGlobal } from '@/lib/usage-limits';
import { buildUsageSummary } from '@/lib/usage-summary';

/**
 * GET /api/mobile/usage
 *
 * Monthly usage meter for the mobile app. Returns customer-visible (marked
 * up) dollars with the lazy month reset applied read-only, so the client
 * shows the same numbers as the web sidebar without duplicating any logic.
 *
 * Response: { periodSpend, limit, unlimited, isOverCap, period }
 * `limit` is null exactly when the user is unlimited.
 */
export async function GET(req: Request) {
  try {
    const { pb, userId } = createAuthenticatedPB(req);
    // Refresh the global default cap (TTL-cached; never throws).
    await refreshLimitsFromGlobal(pb);
    // Reading the caller's own record doubles as token validation: a forged
    // token fails the collection rule and 404s before anything is returned.
    const user = await pb.collection('users').getOne(userId, {
      fields: 'usage_period,usage_period_start,monthly_cap,unlimited',
    });
    return Response.json(buildUsageSummary(user));
  } catch (error: any) {
    const authResponse = handleAuthError(error);
    if (authResponse) return authResponse;

    if (error?.status === 404) {
      return Response.json({ error: 'User not found' }, { status: 404 });
    }

    console.error('Error loading usage:', error);
    return Response.json(
      { error: error?.message || 'Failed to load usage' },
      { status: 500 },
    );
  }
}
```

- [ ] **Step 2: Verify**

Run: `npx tsc --noEmit && npx vitest run`
Expected: tsc silent; full suite green.

- [ ] **Step 3: Commit**

```bash
git add app/api/mobile/usage/route.ts
git commit -m "feat(mobile-api): monthly usage summary endpoint"
```

---

### Task 3: mobile — model, config const, and UsageService

**Files:**
- Modify: `lib/core/config/app_config.dart`
- Create: `lib/features/usage/models/usage_summary.dart`
- Create: `lib/features/usage/services/usage_service.dart`
- Test: `test/features/usage/models/usage_summary_test.dart`, `test/features/usage/services/usage_service_test.dart`

**Interfaces:**
- Consumes: `ApiClient` (`lib/core/network/api_client.dart`); the Task 2 route.
- Produces (Tasks 4–6 consume): `AppConfig.mobileUsageApiUrl`; `UsageSummary { periodSpend: double, limit: double?, unlimited: bool, isOverCap: bool, period: String }` with getters `usedFraction: double?` (null when no positive limit; clamped 0..1), `spendLabel: String` (`$X.XX`), `limitLabel: String` (`$Y.YY`, empty when limit null); `UsageService({ApiClient? apiClient})` with `getUsage() → Future<UsageSummary>` (uses `ApiClient.check`: 401/403 → `AuthenticationException`, which is correct for this endpoint).

- [ ] **Step 0: Create the mobile feature branch**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/mobile
git checkout main && git checkout -b feat/usage-meter
```

- [ ] **Step 1: Write the failing tests**

Create `test/features/usage/models/usage_summary_test.dart`:

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt/features/usage/models/usage_summary.dart';

void main() {
  test('fromJson parses a capped summary', () {
    final s = UsageSummary.fromJson({
      'periodSpend': 8.24,
      'limit': 200,
      'unlimited': false,
      'isOverCap': false,
      'period': '2026-08',
    });
    expect(s.periodSpend, 8.24);
    expect(s.limit, 200.0);
    expect(s.usedFraction, closeTo(0.0412, 0.0001));
    expect(s.spendLabel, r'$8.24');
    expect(s.limitLabel, r'$200.00');
  });

  test('fromJson tolerates null limit (unlimited)', () {
    final s = UsageSummary.fromJson({
      'periodSpend': 12.5,
      'limit': null,
      'unlimited': true,
      'isOverCap': false,
      'period': '2026-08',
    });
    expect(s.limit, isNull);
    expect(s.usedFraction, isNull);
    expect(s.limitLabel, '');
  });

  test('usedFraction clamps to 1.0 when over cap', () {
    final s = UsageSummary.fromJson({
      'periodSpend': 250,
      'limit': 200,
      'unlimited': false,
      'isOverCap': true,
      'period': '2026-08',
    });
    expect(s.usedFraction, 1.0);
  });
}
```

Create `test/features/usage/services/usage_service_test.dart`:

```dart
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:councilgpt/core/network/api_client.dart';
import 'package:councilgpt/features/usage/services/usage_service.dart';

void main() {
  test('getUsage hits the usage route with the bearer and parses', () async {
    final service = UsageService(
      apiClient: ApiClient(
        httpClient: MockClient((req) async {
          expect(req.method, 'GET');
          expect(req.url.path, '/api/mobile/usage');
          expect(req.headers['Authorization'], 'Bearer tok');
          return http.Response(
            jsonEncode({
              'periodSpend': 8.24,
              'limit': 200,
              'unlimited': false,
              'isOverCap': false,
              'period': '2026-08',
            }),
            200,
          );
        }),
        tokenProvider: () => 'tok',
      ),
    );
    final s = await service.getUsage();
    expect(s.periodSpend, 8.24);
    expect(s.isOverCap, isFalse);
  });

  test('401 surfaces as AuthenticationException', () async {
    final service = UsageService(
      apiClient: ApiClient(
        httpClient: MockClient((req) async => http.Response('{}', 401)),
        tokenProvider: () => 'tok',
      ),
    );
    expect(() => service.getUsage(), throwsA(isA<AuthenticationException>()));
  });
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/usage/`
Expected: FAIL — files missing.

- [ ] **Step 3: Implement**

In `lib/core/config/app_config.dart`, after the `mobileAiApiBaseUrl` const, add:

```dart
  /// Mobile usage endpoint (monthly spend/limit meter)
  static const String mobileUsageApiUrl = '$apiHost/api/mobile/usage';
```

Create `lib/features/usage/models/usage_summary.dart`:

```dart
/// Monthly usage summary from GET /api/mobile/usage.
///
/// All dollar values arrive customer-visible (already marked up server-side);
/// this model never does money math beyond formatting.
class UsageSummary {
  final double periodSpend;

  /// Customer-visible monthly limit; null when the user is unlimited.
  final double? limit;
  final bool unlimited;
  final bool isOverCap;

  /// Current period key, e.g. "2026-08".
  final String period;

  const UsageSummary({
    required this.periodSpend,
    required this.limit,
    required this.unlimited,
    required this.isOverCap,
    required this.period,
  });

  factory UsageSummary.fromJson(Map<String, dynamic> json) => UsageSummary(
        periodSpend: (json['periodSpend'] as num?)?.toDouble() ?? 0,
        limit: (json['limit'] as num?)?.toDouble(),
        unlimited: json['unlimited'] == true,
        isOverCap: json['isOverCap'] == true,
        period: json['period'] as String? ?? '',
      );

  /// Spend as a fraction of the limit, clamped to 0..1; null when no limit.
  double? get usedFraction {
    final l = limit;
    if (l == null || l <= 0) return null;
    return (periodSpend / l).clamp(0.0, 1.0);
  }

  String get spendLabel => '\$${periodSpend.toStringAsFixed(2)}';

  String get limitLabel =>
      limit == null ? '' : '\$${limit!.toStringAsFixed(2)}';
}
```

Create `lib/features/usage/services/usage_service.dart`:

```dart
import 'dart:convert';
import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../models/usage_summary.dart';

/// Fetches the monthly usage meter from GET /api/mobile/usage.
class UsageService {
  final ApiClient _api;

  UsageService({ApiClient? apiClient}) : _api = apiClient ?? ApiClient();

  Future<UsageSummary> getUsage() async {
    final res =
        _api.check(await _api.get(Uri.parse(AppConfig.mobileUsageApiUrl)));
    return UsageSummary.fromJson(
        jsonDecode(res.body) as Map<String, dynamic>);
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/features/usage/ && flutter analyze`
Expected: 5 tests PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/core/config/app_config.dart lib/features/usage/ test/features/usage/
git commit -m "feat(usage): usage summary model and service"
```

---

### Task 4: mobile — UsageNotifier + chat wiring (run completion, 402)

**Files:**
- Create: `lib/features/usage/providers/usage_provider.dart`
- Modify: `lib/features/chat/providers/chat_provider.dart` (two spots: `_completeRun` ~line 727, `sendMessage`'s catch ~line 558)
- Test: `test/features/usage/providers/usage_provider_test.dart`

**Interfaces:**
- Consumes: `UsageService`/`UsageSummary` (Task 3); `AuthenticationException`/`ApiException` from `core/network/api_client.dart`; `authNotifierProvider` from `features/auth/providers/auth_provider.dart`.
- Produces (Tasks 5–6 consume): `usageServiceProvider: Provider<UsageService>`; `UsageState { summary: UsageSummary?, isLoading: bool }`; `UsageNotifier.refresh() → Future<void>` (no-throw; keeps last summary on failure; skips if already loading); `usageNotifierProvider: NotifierProvider<UsageNotifier, UsageState>`.

- [ ] **Step 1: Write the failing test**

Create `test/features/usage/providers/usage_provider_test.dart`:

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:councilgpt/features/usage/models/usage_summary.dart';
import 'package:councilgpt/features/usage/providers/usage_provider.dart';
import 'package:councilgpt/features/usage/services/usage_service.dart';

class _FakeUsageService extends UsageService {
  _FakeUsageService(this._results);
  final List<Object> _results; // UsageSummary or Exception, consumed in order
  int calls = 0;

  @override
  Future<UsageSummary> getUsage() async {
    final result = _results[calls++ % _results.length];
    if (result is UsageSummary) return result;
    throw result as Exception;
  }
}

UsageSummary _summary(double spend) => UsageSummary(
    periodSpend: spend, limit: 200, unlimited: false, isOverCap: false, period: '2026-08');

void main() {
  test('refresh populates the summary', () async {
    final container = ProviderContainer(overrides: [
      usageServiceProvider.overrideWithValue(_FakeUsageService([_summary(8.24)])),
    ]);
    addTearDown(container.dispose);

    await container.read(usageNotifierProvider.notifier).refresh();
    expect(container.read(usageNotifierProvider).summary?.periodSpend, 8.24);
    expect(container.read(usageNotifierProvider).isLoading, isFalse);
  });

  test('a failed refresh keeps the last known summary', () async {
    final container = ProviderContainer(overrides: [
      usageServiceProvider.overrideWithValue(
          _FakeUsageService([_summary(8.24), Exception('network')])),
    ]);
    addTearDown(container.dispose);

    final notifier = container.read(usageNotifierProvider.notifier);
    await notifier.refresh();
    await notifier.refresh(); // this one throws inside the service
    expect(container.read(usageNotifierProvider).summary?.periodSpend, 8.24);
    expect(container.read(usageNotifierProvider).isLoading, isFalse);
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/features/usage/providers/usage_provider_test.dart`
Expected: FAIL — `usage_provider.dart` missing.

- [ ] **Step 3: Implement the provider**

Create `lib/features/usage/providers/usage_provider.dart`:

```dart
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../auth/providers/auth_provider.dart';
import '../models/usage_summary.dart';
import '../services/usage_service.dart';

final usageServiceProvider = Provider<UsageService>((ref) => UsageService());

class UsageState {
  final UsageSummary? summary;
  final bool isLoading;

  const UsageState({this.summary, this.isLoading = false});
}

/// Holds the latest monthly usage summary.
///
/// refresh() never throws: usage display is best-effort and must never
/// break chat. On failure the last known summary is kept (or stays null).
class UsageNotifier extends Notifier<UsageState> {
  late final UsageService _service;

  @override
  UsageState build() {
    _service = ref.watch(usageServiceProvider);
    return const UsageState();
  }

  Future<void> refresh() async {
    if (state.isLoading) return;
    state = UsageState(summary: state.summary, isLoading: true);
    try {
      final summary = await _service.getUsage();
      state = UsageState(summary: summary);
    } on AuthenticationException {
      state = UsageState(summary: state.summary);
      ref.read(authNotifierProvider.notifier).logout();
    } catch (_) {
      state = UsageState(summary: state.summary);
    }
  }
}

final usageNotifierProvider =
    NotifierProvider<UsageNotifier, UsageState>(UsageNotifier.new);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `flutter test test/features/usage/`
Expected: PASS.

- [ ] **Step 5: Wire the chat provider**

In `lib/features/chat/providers/chat_provider.dart`:

a) Add imports (alongside the existing relative imports; `AuthenticationException` here is the same declaration `mobile_assistant_service.dart` re-exports, so no ambiguity):

```dart
import '../../../core/network/api_client.dart';
import '../../usage/providers/usage_provider.dart';
```

b) In `_completeRun` (~line 727), directly after the `catch (_) {/* usage is best-effort */}` closing of the `getRunMeta` block, add:

```dart
    // A run just billed — refresh the usage meter (best-effort).
    unawaited(ref.read(usageNotifierProvider.notifier).refresh());
```

c) In `sendMessage`'s error handling (~line 558), between the existing `on AuthenticationException` clause and the generic `catch (e)`, insert an `ApiException` clause so the whole block reads:

```dart
    } on AuthenticationException {
      _handleAuthError();
    } on ApiException catch (e) {
      if (e.statusCode == 402) {
        // Monthly cap reached — server enforces; show the specific message.
        _failStreaming(assistantMessageId, 'Monthly spending limit reached.');
        unawaited(ref.read(usageNotifierProvider.notifier).refresh());
      } else {
        _failStreaming(assistantMessageId, e.toString());
      }
    } catch (e) {
      _failStreaming(assistantMessageId, e.toString());
    }
```

- [ ] **Step 6: Verify**

Run: `flutter analyze && flutter test`
Expected: analyzer clean; full suite green.

- [ ] **Step 7: Commit**

```bash
git add lib/features/usage/providers/ lib/features/chat/providers/chat_provider.dart test/features/usage/providers/
git commit -m "feat(usage): usage notifier with run-completion and 402 wiring"
```

---

### Task 5: mobile — UsageMeter widget

**Files:**
- Create: `lib/shared/widgets/usage_meter.dart`
- Test: `test/shared/widgets/usage_meter_test.dart`

**Interfaces:**
- Consumes: `usageNotifierProvider`, `usageServiceProvider` (Task 4), `UsageSummary` (Task 3).
- Produces (Task 6 consumes): `UsageMeter({required UsageMeterVariant variant})` and `enum UsageMeterVariant { card, compact }`. Self-refreshing: calls `refresh()` once on mount (post-frame); renders `SizedBox.shrink()` while `summary == null`.

- [ ] **Step 1: Write the failing widget test**

Create `test/shared/widgets/usage_meter_test.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:councilgpt/features/usage/models/usage_summary.dart';
import 'package:councilgpt/features/usage/providers/usage_provider.dart';
import 'package:councilgpt/features/usage/services/usage_service.dart';
import 'package:councilgpt/shared/widgets/usage_meter.dart';

class _FakeUsageService extends UsageService {
  _FakeUsageService(this.summary);
  final UsageSummary summary;

  @override
  Future<UsageSummary> getUsage() async => summary;
}

Widget _host(UsageSummary summary, UsageMeterVariant variant) => ProviderScope(
      overrides: [
        usageServiceProvider.overrideWithValue(_FakeUsageService(summary)),
      ],
      child: CupertinoApp(
        home: CupertinoPageScaffold(child: UsageMeter(variant: variant)),
      ),
    );

void main() {
  testWidgets('card shows spend over limit', (tester) async {
    await tester.pumpWidget(_host(
      const UsageSummary(
          periodSpend: 8.24, limit: 200, unlimited: false, isOverCap: false, period: '2026-08'),
      UsageMeterVariant.card,
    ));
    await tester.pumpAndSettle();
    expect(find.text('This month'), findsOneWidget);
    expect(find.text(r'$8.24 / $200.00'), findsOneWidget);
    expect(find.text('Limit reached — contact your admin'), findsNothing);
  });

  testWidgets('card shows the over-cap warning', (tester) async {
    await tester.pumpWidget(_host(
      const UsageSummary(
          periodSpend: 250, limit: 200, unlimited: false, isOverCap: true, period: '2026-08'),
      UsageMeterVariant.card,
    ));
    await tester.pumpAndSettle();
    expect(find.text('Limit reached — contact your admin'), findsOneWidget);
  });

  testWidgets('unlimited card shows spend only, no slash', (tester) async {
    await tester.pumpWidget(_host(
      const UsageSummary(
          periodSpend: 12.5, limit: null, unlimited: true, isOverCap: false, period: '2026-08'),
      UsageMeterVariant.card,
    ));
    await tester.pumpAndSettle();
    expect(find.text(r'$12.50'), findsOneWidget);
    expect(find.textContaining('/'), findsNothing);
  });

  testWidgets('compact shows the one-line meter', (tester) async {
    await tester.pumpWidget(_host(
      const UsageSummary(
          periodSpend: 8.24, limit: 200, unlimited: false, isOverCap: false, period: '2026-08'),
      UsageMeterVariant.compact,
    ));
    await tester.pumpAndSettle();
    expect(find.text(r'$8.24 / $200.00'), findsOneWidget);
  });
}
```

Note: if the bare `CupertinoApp` harness fails on theme lookups, copy the wrapper pattern from `test/features/chat/widgets/empty_chat_state_test.dart` (the repo's established harness), as in previous features.

- [ ] **Step 2: Run test to verify it fails**

Run: `flutter test test/shared/widgets/usage_meter_test.dart`
Expected: FAIL — `usage_meter.dart` missing.

- [ ] **Step 3: Implement**

Create `lib/shared/widgets/usage_meter.dart`:

```dart
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart' show Colors, Theme;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../features/usage/models/usage_summary.dart';
import '../../features/usage/providers/usage_provider.dart';

enum UsageMeterVariant { card, compact }

/// Monthly usage meter ($spend / $limit), mirroring the web sidebar.
///
/// Self-refreshes once on mount; renders nothing until data arrives — usage
/// display is best-effort and must never block or clutter chat.
class UsageMeter extends ConsumerStatefulWidget {
  final UsageMeterVariant variant;

  const UsageMeter({super.key, required this.variant});

  @override
  ConsumerState<UsageMeter> createState() => _UsageMeterState();
}

class _UsageMeterState extends ConsumerState<UsageMeter> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) ref.read(usageNotifierProvider.notifier).refresh();
    });
  }

  @override
  Widget build(BuildContext context) {
    final summary = ref.watch(usageNotifierProvider).summary;
    if (summary == null) return const SizedBox.shrink();
    return widget.variant == UsageMeterVariant.card
        ? _CardMeter(summary: summary)
        : _CompactMeter(summary: summary);
  }
}

/// Escalating bar color, matching the web thresholds.
Color _barColor(BuildContext context, double fraction) {
  if (fraction >= 0.9) return CupertinoColors.systemRed;
  if (fraction >= 0.7) return CupertinoColors.systemOrange;
  return Theme.of(context).colorScheme.onSurface;
}

String _meterLabel(UsageSummary summary) => summary.unlimited
    ? summary.spendLabel
    : '${summary.spendLabel} / ${summary.limitLabel}';

class _CardMeter extends StatelessWidget {
  final UsageSummary summary;

  const _CardMeter({required this.summary});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final fraction = summary.usedFraction;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        color: isDark
            ? Colors.white.withValues(alpha: 0.05)
            : Colors.black.withValues(alpha: 0.03),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text('This month', style: theme.textTheme.bodyMedium),
              const Spacer(),
              Text(
                _meterLabel(summary),
                style: theme.textTheme.bodyMedium
                    ?.copyWith(fontWeight: FontWeight.w600),
              ),
            ],
          ),
          if (fraction != null) ...[
            const SizedBox(height: 10),
            _UsageBar(
              fraction: fraction,
              color: _barColor(context, fraction),
              height: 6,
            ),
          ],
          if (summary.isOverCap) ...[
            const SizedBox(height: 8),
            const Text(
              'Limit reached — contact your admin',
              style: TextStyle(
                fontSize: 12,
                color: CupertinoColors.systemRed,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _CompactMeter extends StatelessWidget {
  final UsageSummary summary;

  const _CompactMeter({required this.summary});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final fraction = summary.usedFraction;

    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 10),
      child: Column(
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Usage',
                style: theme.textTheme.bodySmall
                    ?.copyWith(color: theme.colorScheme.onSurfaceVariant),
              ),
              Text(
                _meterLabel(summary),
                style: theme.textTheme.bodySmall?.copyWith(
                  fontWeight: FontWeight.w600,
                  color: summary.isOverCap
                      ? CupertinoColors.systemRed
                      : theme.colorScheme.onSurface,
                ),
              ),
            ],
          ),
          if (fraction != null) ...[
            const SizedBox(height: 4),
            _UsageBar(
              fraction: fraction,
              color: _barColor(context, fraction),
              height: 3,
            ),
          ],
        ],
      ),
    );
  }
}

class _UsageBar extends StatelessWidget {
  final double fraction;
  final Color color;
  final double height;

  const _UsageBar({
    required this.fraction,
    required this.color,
    required this.height,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(height / 2),
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: LayoutBuilder(
          builder: (context, constraints) => Stack(
            children: [
              Container(
                width: double.infinity,
                color: theme.colorScheme.outline.withValues(alpha: 0.2),
              ),
              Container(
                width: constraints.maxWidth * fraction,
                color: color,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `flutter test test/shared/widgets/usage_meter_test.dart && flutter analyze`
Expected: 4 tests PASS, analyzer clean.

- [ ] **Step 5: Commit**

```bash
git add lib/shared/widgets/usage_meter.dart test/shared/widgets/usage_meter_test.dart
git commit -m "feat(usage): usage meter widget with card and compact variants"
```

---

### Task 6: mobile — surface integration + final gates

**Files:**
- Modify: `lib/features/chat/widgets/user_profile_sheet.dart` (~line 71)
- Modify: `lib/features/chat/widgets/chat_history_drawer.dart` (main Column, after the Expanded chat-list Stack, ~line 243)

**Interfaces:**
- Consumes: `UsageMeter`/`UsageMeterVariant` (Task 5). The widget self-refreshes on mount, so opening either surface IS the refresh trigger — no extra wiring here.

- [ ] **Step 1: Add the card to the profile sheet**

In `lib/features/chat/widgets/user_profile_sheet.dart`:

a) Add the import:

```dart
import '../../../shared/widgets/usage_meter.dart';
```

b) Replace this block (between `_buildUserInfo` and the options list, ~line 71):

```dart
            const SizedBox(height: AppTheme.spacing32),

            // Options list
```

with:

```dart
            const SizedBox(height: AppTheme.spacing24),

            // Usage meter (monthly spend vs limit)
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: AppTheme.spacing16),
              child: UsageMeter(variant: UsageMeterVariant.card),
            ),

            const SizedBox(height: AppTheme.spacing16),

            // Options list
```

- [ ] **Step 2: Pin the compact meter in the drawer**

In `lib/features/chat/widgets/chat_history_drawer.dart`:

a) Add the import:

```dart
import '../../../shared/widgets/usage_meter.dart';
```

b) In the main `Column` inside `SafeArea` (the one whose first child is the header `Padding` and whose last child is the `Expanded(...)` wrapping the chat-list `Stack`), add one child AFTER the `Expanded(...)` block closes (immediately before the Column's closing `],` at ~line 244):

```dart
                  // Monthly usage meter, pinned under the chat list
                  const UsageMeter(variant: UsageMeterVariant.compact),
```

- [ ] **Step 3: Verify mobile gates**

Run: `flutter analyze && flutter test`
Expected: analyzer clean; full suite green (including all usage tests).

- [ ] **Step 4: Verify lisa gates + lockfiles**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/lisa
npx tsc --noEmit && npx vitest run
git status --short package.json package-lock.json bun.lock   # expect: empty
```

- [ ] **Step 5: Commit**

```bash
cd /Users/hemanthkumar/Documents/GitHub/councilgpt/mobile
git add lib/features/chat/widgets/user_profile_sheet.dart lib/features/chat/widgets/chat_history_drawer.dart
git commit -m "feat(usage): show usage meter in profile sheet and chat drawer"
```

## Rollout note (from the spec)

The mobile build depends on `GET /api/mobile/usage` — deploy lisa before or with the mobile release.
