import PocketBase from "pocketbase";
import { getPocketBaseAdmin } from "@/lib/pocketbase-admin";
import {
  firstOfMonthUtcIso,
  currentPeriodKey,
  periodKeyOf,
} from "@/lib/usage-limits";
import { REALTIME_SESSION_EST_COST_USD } from "@/lib/voice/realtime-config";

/**
 * Charge one Realtime transcription session (one minted ephemeral token) to
 * the user's usage meter. Mirror of the worker's `billRunCost`, minus the
 * agent-run plumbing: realtime sessions aren't agent_runs, so only the two
 * aggregate surfaces are touched —
 *   1. `users.usage` / `users.usage_period(+_start)` — what the monthly
 *      spending cap is enforced against,
 *   2. `usage_periods` — the durable per-month ledger row (upsert by race-safe
 *      increment-else-create, unique on (user_id, period)).
 *
 * Cost is a flat conservative estimate (see REALTIME_SESSION_EST_COST_USD):
 * sessions are capped at 300s wall-clock and mint-time is the only
 * server-authoritative moment. Every step fails soft — a billing write must
 * never break the actual voice session, the ledger catches up on the next one.
 */
export async function billRealtimeSession(
  userId: string,
  costUsd: number = REALTIME_SESSION_EST_COST_USD,
): Promise<void> {
  if (!(costUsd > 0)) return;

  const admin = await getPocketBaseAdmin();
  // No superuser configured — the session still runs (fail open); usage will
  // be under-counted until env is fixed.
  if (!admin) {
    console.warn("[realtime-billing] No admin client; realtime usage not metered");
    return;
  }

  await billUsage(admin, userId, costUsd);
}

async function billUsage(pb: PocketBase, userId: string, costUsd: number): Promise<void> {
  // 1. Running totals (sidebar meter + cap-facing month spend), with the same
  //    month-rollover rewrite the worker uses.
  try {
    await pb.collection("users").update(userId, { "usage+": costUsd });
  } catch {
    // `usage+` can fail (field type/permissions) — fall back to read-modify-write
    // so the charge still lands (slightly racy, but a near-correct charge beats
    // a dropped one).
    try {
      const u = (await pb.collection("users").getOne(userId, { fields: "usage" })) as { usage?: number };
      await pb.collection("users").update(userId, { usage: (Number(u?.usage) || 0) + costUsd });
    } catch (err2) {
      console.warn("[realtime-billing] usage charge failed:", (err2 as Error).message);
    }
  }

  try {
    const u = (await pb.collection("users").getOne(userId, {
      fields: "usage_period,usage_period_start",
    })) as { usage_period?: number; usage_period_start?: string };
    if (periodKeyOf(u?.usage_period_start) !== currentPeriodKey()) {
      await pb.collection("users").update(userId, {
        usage_period: costUsd,
        usage_period_start: firstOfMonthUtcIso(),
      });
    } else {
      await pb.collection("users").update(userId, { "usage_period+": costUsd });
    }
  } catch (err) {
    console.warn("[realtime-billing] usage_period update failed:", (err as Error).message);
  }

  // 2. Durable monthly ledger (one row per user-month, never reset).
  try {
    await recordMonthlyLedger(pb, userId, costUsd);
  } catch (err) {
    console.warn("[realtime-billing] usage_periods ledger update failed:", (err as Error).message);
  }
}

interface LedgerRow {
  id: string;
}

async function recordMonthlyLedger(pb: PocketBase, userId: string, costUsd: number): Promise<void> {
  const period = currentPeriodKey();
  const filter = `user_id = "${userId}" && period = "${period}"`;
  const increment = { "amount+": costUsd, "requests+": 1 };

  try {
    const row = await pb.collection("usage_periods").getFirstListItem<LedgerRow>(filter);
    await pb.collection("usage_periods").update(row.id, increment);
    return;
  } catch {
    // Most likely 404 — no row for this month yet; create it below.
  }

  try {
    await pb.collection("usage_periods").create({
      user_id: userId,
      period,
      period_start: firstOfMonthUtcIso(),
      amount: costUsd,
      requests: 1,
    });
  } catch {
    // Lost the create race against the unique (user_id, period) index —
    // increment the row the winner created.
    const row = await pb.collection("usage_periods").getFirstListItem<LedgerRow>(filter);
    await pb.collection("usage_periods").update(row.id, increment);
  }
}