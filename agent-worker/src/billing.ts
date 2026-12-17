/** Run-cost billing shared by assistant runs and background jobs. */
import {
  recordMonthlyUsage,
  currentPeriodKey,
  periodKeyOf,
  firstOfMonthUtcIso,
} from './limits.js';

/**
 * Charge a run's cost to (1) the user's running total (sidebar Usage meter), (2)
 * the current-month spend the cap is enforced against, and (3) the durable
 * monthly invoicing ledger. Called for completed AND cancelled/timed-out runs —
 * an aborted run still spent tokens. No-op for a zero/negative cost.
 *
 * Atomic increments keep concurrent runs from clobbering each other; each write
 * is guarded so one failure never drops the others, and the running-total charge
 * is never silently dropped (it falls back to a read-modify-write). Pass the
 * ADMIN client when available since users typically can't update their own usage.
 */
export async function billRunCost(billPb: any, userId: string, costUsd: number, runId: string): Promise<void> {
  if (!(costUsd > 0)) return;
  try {
    await billPb.collection('users').update(userId, { 'usage+': costUsd });
  } catch (err) {
    // The `usage+` atomic modifier can fail (field type/permissions). Don't
    // silently drop the charge — fall back to a read-modify-write so the cost
    // still lands on the user's meter. (Slightly racy vs. concurrent runs, but
    // a near-correct charge beats a dropped one.)
    console.warn(`[run ${runId}] usage+ increment failed, falling back to set:`, (err as Error).message);
    try {
      const u: any = await billPb.collection('users').getOne(userId, { fields: 'usage' });
      const current = Number(u?.usage) || 0;
      await billPb.collection('users').update(userId, { usage: current + costUsd });
    } catch (err2) {
      console.error(`[run ${runId}] usage charge DROPPED (both paths failed):`, (err2 as Error).message);
    }
  }

  // Current-MONTH spend, which the spending cap is enforced against. Lazy reset:
  // if the stored period belongs to a past month, overwrite it with this run's
  // cost (and stamp the new period start) instead of adding to last month's
  // total; otherwise atomic-increment so concurrent runs don't clobber.
  try {
    const u: any = await billPb.collection('users').getOne(userId, { fields: 'usage_period,usage_period_start' });
    if (periodKeyOf(u?.usage_period_start) !== currentPeriodKey()) {
      await billPb.collection('users').update(userId, {
        usage_period: costUsd,
        usage_period_start: firstOfMonthUtcIso(),
      });
    } else {
      await billPb.collection('users').update(userId, { 'usage_period+': costUsd });
    }
  } catch (err) {
    console.warn(`[run ${runId}] usage_period update failed:`, (err as Error).message);
  }

  // Durable monthly ledger for invoicing. Unlike users.usage_period (which is
  // overwritten each new month), this keeps one immutable row per user-month.
  try {
    await recordMonthlyUsage(billPb, userId, costUsd);
  } catch (err) {
    console.warn(`[run ${runId}] usage_periods ledger update failed:`, (err as Error).message);
  }
}
