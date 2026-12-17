// Per-firm monthly AI budget (firms.ai_budget_usd, set by the platform owner on
// the subscription; 0 means no cap) and, on Nyaya Setu, the license
// (firms.settings.license: an expiry date). Spend is the month's model.call
// costs in the firm's audit trail plus metered voice and transcription
// (usage_daily); the month starts at midnight in India. Checked before model
// work starts, so a step that is already running finishes; the next one waits
// for a renewal, a higher budget or the new month.
import { db } from './pb.js';
import { holdMessage, istMonthStart, istToday, licenseHold, meteredCostUsd } from './license.js';

export class BudgetError extends Error {
  status = 402;
}

const cache = new Map<string, { at: number; spent: number; cap: number; license: any }>();
const TTL_MS = 60_000;

export function resetBudgetCache() { cache.clear(); }

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');

export async function firmSpend(firmId: string): Promise<{ spent: number; cap: number; license?: any }> {
  const hit = cache.get(firmId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const pb = await db();
  const firm: any = await pb.collection('firms').getOne(firmId, { fields: 'ai_budget_usd,settings' }).catch(() => null);
  const cap = Number(firm?.ai_budget_usd || 0);
  let spent = 0;
  if (cap > 0) {
    const start = istMonthStart();
    const [rows, metered] = await Promise.all([
      pb.collection('events').getFullList<any>({
        filter: pb.filter('firm = {:f} && type = "model.call" && created >= {:s}', { f: firmId, s: pbTime(start) }),
        fields: 'cost_usd', batch: 1000,
      }),
      // usage_daily days are UTC dates: from the UTC day the India month began.
      pb.collection('usage_daily').getFullList<any>({
        filter: pb.filter('firm = {:f} && day >= {:d}', { f: firmId, d: start.toISOString().slice(0, 10) }),
        fields: 'kind,quantity,cost_usd', batch: 500,
      }).catch(() => []),
    ]);
    spent = rows.reduce((n, r) => n + Number(r.cost_usd || 0), 0) + meteredCostUsd(metered);
  }
  const v = { at: Date.now(), spent, cap, license: firm?.settings?.license };
  cache.set(firmId, v);
  return v;
}

export async function assertBudget(firmId: string) {
  if (!firmId) return;
  const { spent, cap, license } = await firmSpend(firmId);
  const hold = licenseHold(license, spent, cap, istToday());
  if (hold) throw new BudgetError(holdMessage(hold, license));
}
