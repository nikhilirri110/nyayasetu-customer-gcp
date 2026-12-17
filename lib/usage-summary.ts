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
