// Nyaya Setu licenses, as the engine reads them. Keep in step with
// lib/os/license.ts (the engine cannot import from the app).
export interface License {
  seats?: number;
  expires_on?: string;
  budget_inr?: number;
  inr_per_usd?: number;
  features?: { voice?: boolean; causelists?: boolean };
}
export type Hold = '' | 'expired' | 'budget';

const IST_MS = 330 * 60_000;

export function istToday(now = new Date()): string {
  return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
}

export function istMonthStart(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_MS);
}

export function licenseHold(l: License | undefined | null, spentUsd: number, capUsd: number, todayIst: string): Hold {
  if (l?.expires_on && todayIst > l.expires_on) return 'expired';
  if (capUsd > 0 && spentUsd >= capUsd) return 'budget';
  return '';
}

const RATE_PER_MIN: Record<string, number> = { transcribe_seconds: 0.005, voice_seconds: 0.03 };

export function meteredCostUsd(rows: { kind: string; quantity: number; cost_usd?: number }[]): number {
  let usd = 0;
  for (const r of rows) {
    const cost = Number(r.cost_usd || 0);
    usd += cost > 0 ? cost : (Number(r.quantity || 0) / 60) * (RATE_PER_MIN[r.kind] || 0);
  }
  return usd;
}

const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function holdMessage(h: Hold, l: License | undefined | null, now = new Date()): string {
  if (h === 'expired') return `This firm's Nyaya Setu license ended on ${longDate(l?.expires_on || istToday(now))}. Ask CouncilGPT to renew it.`;
  if (h === 'budget') return `This firm's AI budget for ${new Date(now.getTime() + IST_MS).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} is used. Ask CouncilGPT to raise it.`;
  return '';
}

/** The causelists feature: on unless the license turns it off. */
export const causelistsOn = (firm: any) => firm?.settings?.license?.features?.causelists !== false;
