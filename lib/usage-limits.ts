/**
 * Per-user spending limits (app side).
 *
 * Enterprise spend control: every user has a MONTHLY spending cap in USD. When
 * their current-month spend reaches the cap, new runs are hard-blocked at run
 * start (in `createRun`) so nothing is ever sent to the agent-worker. The cap is
 * resolved as: per-user override (`users.monthly_cap`) ?? system default
 * (`global/limits.monthlyCapUsd`, default $100). Admins raise a user's cap from
 * the PocketBase admin UI; no redeploy needed.
 *
 * NOTE: this module is intentionally duplicated in the worker at
 * `agent-worker/src/limits.ts` (separate packages, no shared imports — exactly
 * like `userIdFromToken`). Keep DEFAULT_LIMITS, LIMITS_GLOBAL_ID, and the period
 * math IDENTICAL in both files.
 */
import type PocketBase from 'pocketbase';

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
  usage_period?: number;
  usage_period_start?: string;
  monthly_cap?: number | null;
  unlimited?: boolean;
}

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

export function setLimits(table: unknown): Limits {
  activeLimits = { ...DEFAULT_LIMITS, ...sanitizeLimits(table) };
  return activeLimits;
}

export function getLimits(): Limits {
  return activeLimits;
}

function extractTable(rec: Record<string, unknown> | undefined): unknown {
  if (!rec) return undefined;
  return rec.limits ?? rec.data ?? rec.value;
}

/**
 * Refresh the live limits from PocketBase `global/limits`, at most once per TTL
 * window. Never throws — on any error it keeps the current limits.
 */
export async function refreshLimitsFromGlobal(
  pb: Pick<PocketBase, 'collection'>,
  opts: { force?: boolean } = {},
): Promise<void> {
  const now = Date.now();
  if (!opts.force && now - lastLimitsLoad < LIMITS_TTL_MS) return;
  lastLimitsLoad = now;
  try {
    const rec = await pb.collection('global').getOne(LIMITS_GLOBAL_ID);
    const table = extractTable(rec as unknown as Record<string, unknown>);
    if (table) setLimits(table);
  } catch {
    // No override record yet, or unreadable — keep DEFAULT_LIMITS.
  }
}

// ---- Period math (UTC, calendar month) ----

const pad2 = (n: number) => String(n).padStart(2, '0');

export function currentPeriodKey(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

export function periodKeyOf(start: string | undefined | null): string {
  if (!start || typeof start !== 'string' || start.length < 7) return '';
  return start.slice(0, 7);
}

export function firstOfMonthUtcIso(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-01`;
}

// ---- Cap resolution ----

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

export function effectivePeriodSpend(user: UserLimitFields, now: Date = new Date()): number {
  if (periodKeyOf(user.usage_period_start) !== currentPeriodKey(now)) return 0;
  const v = Number(user.usage_period);
  return isFinite(v) && v > 0 ? v : 0;
}

const LIMIT_FIELDS = 'usage_period,usage_period_start,monthly_cap,unlimited';

/** Thrown by enforceQuota when a user has reached their monthly cap. */
export class QuotaExceededError extends Error {
  readonly code = 'quota_exceeded' as const;
  readonly cap: number;
  readonly spent: number;
  constructor(cap: number, spent: number) {
    super('Monthly spending limit reached.');
    this.name = 'QuotaExceededError';
    this.cap = cap;
    this.spent = spent;
  }
}

/** Map any thrown error to the 402 quota body, or null if it isn't a quota error. */
export function quotaErrorBody(err: unknown): { error: string; code: 'quota_exceeded'; cap: number; spent: number } | null {
  if (err instanceof QuotaExceededError) {
    return { error: err.message, code: err.code, cap: err.cap, spent: err.spent };
  }
  return null;
}

/**
 * Block the run if the user has reached their monthly cap. Refreshes the global
 * default (TTL-cached) and reads the user's own limit fields with the authed pb.
 *
 * Fails OPEN: if the user record can't be read (transient PB blip), we allow the
 * run rather than locking everyone out — the worker re-checks as a backstop.
 */
export async function enforceQuota(pb: PocketBase, userId: string): Promise<void> {
  await refreshLimitsFromGlobal(pb);
  let u: UserLimitFields;
  try {
    u = (await pb.collection('users').getOne(userId, { fields: LIMIT_FIELDS })) as UserLimitFields;
  } catch {
    return; // fail open — worker defense-in-depth is the backstop
  }
  const { cap, unlimited } = resolveEffectiveCap(u);
  if (unlimited) return;
  const spent = effectivePeriodSpend(u);
  if (spent >= cap) throw new QuotaExceededError(cap, spent);
}
