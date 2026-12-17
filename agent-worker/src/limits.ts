/**
 * Per-user spending limits (worker side).
 *
 * Enterprise spend control: every user has a MONTHLY spending cap in USD. When
 * their current-month spend reaches the cap, new runs are hard-blocked. The cap
 * is resolved at check time as: per-user override (`users.monthly_cap`) ??
 * system default (`global/limits.monthlyCapUsd`, default $100). An admin raises a
 * user's cap from the PocketBase admin UI; no redeploy needed.
 *
 * Periods reset LAZILY (the worker is stateless — no cron): the stored
 * `users.usage_period` belongs to `users.usage_period_start`'s month; if that
 * month is not the current one, the period spend is treated as 0 and overwritten
 * on the next billing write.
 *
 * NOTE: this module is intentionally duplicated in the Next.js app at
 * `lib/usage-limits.ts` (the two are separate packages with no shared imports,
 * exactly like `userIdFromToken`). Keep DEFAULT_LIMITS, LIMITS_GLOBAL_ID, and the
 * period math IDENTICAL in both files.
 */

/** System-wide limit defaults; overridable per user and via global/limits. */
export interface Limits {
  /** Monthly spending cap in USD (default fallback when a user has no override). */
  monthlyCapUsd: number;
  /** Optional per-run safety ceiling in USD; 0 disables it (post-hoc flag only). */
  perRunCapUsd: number;
  /** Reserved; only USD is supported in v1. */
  currency?: string;
}

export const DEFAULT_LIMITS: Limits = {
  monthlyCapUsd: 100, // inspired by Claude's $100 Max plan
  perRunCapUsd: 0,
  currency: 'USD',
};

/** Singleton record in the `global` collection holding limit overrides. */
export const LIMITS_GLOBAL_ID = 'limits';
const LIMITS_TTL_MS = 5 * 60_000;
let lastLimitsLoad = 0;
let activeLimits: Limits = { ...DEFAULT_LIMITS };

/** The per-user limit fields stored on the `users` collection. */
export interface UserLimitFields {
  /** Current-period (this calendar month) spend in USD. Distinct from lifetime `usage`. */
  usage_period?: number;
  /** ISO `YYYY-MM-01` (UTC) marking the start of the current period. */
  usage_period_start?: string;
  /** Per-user cap override in USD; null/absent → use the global default. */
  monthly_cap?: number | null;
  /** Admin escape hatch: when true, no cap is enforced. */
  unlimited?: boolean;
}

/** Coerce an arbitrary override blob into a clean Limits object. */
function sanitizeLimits(raw: unknown): Partial<Limits> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<Limits> = {};
  if (typeof r.monthlyCapUsd === 'number' && isFinite(r.monthlyCapUsd) && r.monthlyCapUsd >= 0) {
    out.monthlyCapUsd = r.monthlyCapUsd;
  }
  if (typeof r.perRunCapUsd === 'number' && isFinite(r.perRunCapUsd) && r.perRunCapUsd >= 0) {
    out.perRunCapUsd = r.perRunCapUsd;
  }
  if (typeof r.currency === 'string') out.currency = r.currency;
  return out;
}

/** Replace the live limits with DEFAULT_LIMITS overlaid by the given overrides. */
export function setLimits(table: unknown): Limits {
  activeLimits = { ...DEFAULT_LIMITS, ...sanitizeLimits(table) };
  return activeLimits;
}

export function getLimits(): Limits {
  return activeLimits;
}

/** Pull the override field out of the global record, tolerating a few shapes. */
function extractTable(rec: Record<string, unknown> | undefined): unknown {
  if (!rec) return undefined;
  return rec.limits ?? rec.data ?? rec.value;
}

/**
 * Refresh the live limits from PocketBase `global/limits`, at most once per TTL
 * window. Never throws — on any error (missing record/collection, network) it
 * keeps the current limits. Pass force to bypass the TTL.
 */
export async function refreshLimitsFromGlobal(
  pb: { collection: (name: string) => { getOne: (id: string) => Promise<any> } },
  opts: { force?: boolean } = {},
): Promise<void> {
  const now = Date.now();
  if (!opts.force && now - lastLimitsLoad < LIMITS_TTL_MS) return;
  lastLimitsLoad = now; // set first so failures also respect the TTL
  try {
    const rec = await pb.collection('global').getOne(LIMITS_GLOBAL_ID);
    const table = extractTable(rec);
    if (table) setLimits(table);
  } catch {
    // No override record yet, or unreadable — keep DEFAULT_LIMITS.
  }
}

// ---- Period math (UTC, calendar month) ----

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM" for the given date (defaults to now), in UTC. */
export function currentPeriodKey(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

/** "YYYY-MM" derived from a stored usage_period_start marker, or '' if absent/invalid. */
export function periodKeyOf(start: string | undefined | null): string {
  if (!start || typeof start !== 'string' || start.length < 7) return '';
  return start.slice(0, 7);
}

/** ISO `YYYY-MM-01` for the first day of the given date's month, in UTC. */
export function firstOfMonthUtcIso(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-01`;
}

// ---- Cap resolution ----

/** Resolve the effective monthly cap for a user: per-user override ?? global default. */
export function resolveEffectiveCap(
  user: UserLimitFields,
  limits: Limits = getLimits(),
): { cap: number; unlimited: boolean } {
  const unlimited = user.unlimited === true;
  // A positive monthly_cap is a real per-user override. 0/empty/null means "no
  // override" → fall back to the global default. (PocketBase reports an unset
  // number field as 0, so existing users must NOT be read as having a $0 cap.)
  const override =
    typeof user.monthly_cap === 'number' && isFinite(user.monthly_cap) && user.monthly_cap > 0
      ? user.monthly_cap
      : null;
  const cap = override != null ? override : limits.monthlyCapUsd;
  return { cap, unlimited };
}

/** Current-period spend, applying the lazy reset (0 if the stored period is a past month). */
export function effectivePeriodSpend(user: UserLimitFields, now: Date = new Date()): number {
  if (periodKeyOf(user.usage_period_start) !== currentPeriodKey(now)) return 0;
  const v = Number(user.usage_period);
  return isFinite(v) && v > 0 ? v : 0;
}

const LIMIT_FIELDS = 'usage_period,usage_period_start,monthly_cap,unlimited';

/**
 * Whether the user has reached their effective monthly cap (so the next run must
 * be blocked). Reads the user's limit fields; uses the currently-loaded global
 * limits (call refreshLimitsFromGlobal first). Throws if the user read fails —
 * callers decide whether to fail open or closed.
 */
export async function isOverCap(
  pb: { collection: (name: string) => { getOne: (id: string, opts?: any) => Promise<any> } },
  userId: string,
): Promise<boolean> {
  const u = (await pb.collection('users').getOne(userId, { fields: LIMIT_FIELDS })) as UserLimitFields;
  const { cap, unlimited } = resolveEffectiveCap(u);
  if (unlimited) return false;
  return effectivePeriodSpend(u) >= cap;
}

// ---- Durable monthly ledger (invoicing) ----

/** Minimal PB surface this module needs for the ledger upsert. */
interface LedgerPb {
  collection: (name: string) => {
    getFirstListItem: (filter: string) => Promise<{ id: string }>;
    update: (id: string, data: Record<string, unknown>) => Promise<unknown>;
    create: (data: Record<string, unknown>) => Promise<unknown>;
  };
}

const USAGE_PERIODS = 'usage_periods';

/**
 * Append this run's cost to the user's monthly ledger row (user_id, period). The
 * `users.usage_period` counter is overwritten at month rollover, so this is the
 * durable, per-month record invoices are generated from — one row per user-month,
 * never reset. Call with the ADMIN client so users can't tamper with their bill.
 *
 * Upsert without a native upsert: increment if the row exists, else create. A
 * concurrent create loses to the unique (user_id, period) index — we catch that
 * and fall back to incrementing the row the winner created.
 */
export async function recordMonthlyUsage(
  pb: LedgerPb,
  userId: string,
  costUsd: number,
  now: Date = new Date(),
): Promise<void> {
  const period = currentPeriodKey(now);
  const filter = `user_id = "${userId}" && period = "${period}"`;
  const inc = { 'amount+': costUsd, 'requests+': 1 };

  try {
    const row = await pb.collection(USAGE_PERIODS).getFirstListItem(filter);
    await pb.collection(USAGE_PERIODS).update(row.id, inc);
    return;
  } catch {
    // Most likely 404 (no row yet) — create it below.
  }
  try {
    await pb.collection(USAGE_PERIODS).create({
      user_id: userId,
      period,
      period_start: firstOfMonthUtcIso(now),
      amount: costUsd,
      requests: 1,
    });
  } catch {
    // Lost the create race (unique index) — increment the existing row instead.
    const row = await pb.collection(USAGE_PERIODS).getFirstListItem(filter);
    await pb.collection(USAGE_PERIODS).update(row.id, inc);
  }
}
