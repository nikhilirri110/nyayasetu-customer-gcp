// (server-only) Nyaya Setu: is this firm on license hold? Read by the routes
// that start AI work outside the engine (voice, transcription) and by the
// banner. The engine checks the same rule itself (engine/src/budget.ts).
import { adminPb, HttpError } from './server';
import { holdMessage, istMonthStart, istToday, licenseHold, meteredCostUsd, type Hold, type License } from './license';

const cache = new Map<string, { at: number; v: HoldState }>();
export interface HoldState { hold: Hold; message: string; license: License | null; spentUsd: number; capUsd: number }

const pbTime = (d: Date) => d.toISOString().replace('T', ' ');

export async function firmHold(firmId: string): Promise<HoldState> {
  const hit = cache.get(firmId);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  const pb = await adminPb();
  const firm: any = await pb.collection('firms').getOne(firmId, { fields: 'ai_budget_usd,settings' }).catch(() => null);
  const license: License | null = firm?.settings?.license || null;
  const capUsd = Number(firm?.ai_budget_usd || 0);
  let spentUsd = 0;
  if (capUsd > 0) {
    const start = istMonthStart();
    const [events, metered] = await Promise.all([
      pb.collection('events').getFullList<any>({ filter: pb.filter('firm = {:f} && type = "model.call" && created >= {:s}', { f: firmId, s: pbTime(start) }), fields: 'cost_usd', batch: 1000 }),
      pb.collection('usage_daily').getFullList<any>({ filter: pb.filter('firm = {:f} && day >= {:d}', { f: firmId, d: start.toISOString().slice(0, 10) }), fields: 'kind,quantity,cost_usd' }).catch(() => []),
    ]);
    spentUsd = events.reduce((n, e) => n + Number(e.cost_usd || 0), 0) + meteredCostUsd(metered);
  }
  const hold = licenseHold(license, spentUsd, capUsd, istToday());
  const v = { hold, message: holdMessage(hold, license), license, spentUsd, capUsd };
  cache.set(firmId, { at: Date.now(), v });
  return v;
}

/** Throws 402 with the reason when the firm may not start AI work. */
export async function assertAiAllowed(firmId: string): Promise<void> {
  if (!firmId) return;
  const s = await firmHold(firmId);
  if (s.hold) throw new HttpError(402, s.message);
}

export function forgetHold(firmId: string) { cache.delete(firmId); }
