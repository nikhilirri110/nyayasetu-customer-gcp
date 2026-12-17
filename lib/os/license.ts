// Nyaya Setu licenses (pure: no server code, so the console, the instance and
// tests share it). Keep licenseHold, istMonthStart and meteredCostUsd in step
// with engine/src/license.ts: the engine cannot import from the app.
//
// The console sets a firm's license; the instance stores it at
// firms.settings.license and mirrors seats and ai_budget_usd onto the firm.
// When the license has ended or the month's AI budget is used, the firm is on
// hold: no new AI work (model calls, voice, transcription), while people can
// still sign in, read and export.
import { z } from 'zod';

export const LicenseSchema = z.object({
  seats: z.number().int().min(1).max(500).default(5),
  /** Last day the license covers (YYYY-MM-DD, India time), '' for no end. */
  expires_on: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
  /** Monthly AI budget in rupees, 0 for no cap. */
  budget_inr: z.number().min(0).max(100_000_000).default(0),
  inr_per_usd: z.number().min(1).max(1000).default(84),
  features: z.object({ voice: z.boolean().default(true), causelists: z.boolean().default(true) }).default({ voice: true, causelists: true }),
});
export type License = z.infer<typeof LicenseSchema>;
export type Hold = '' | 'expired' | 'budget';

export function normaliseLicense(v: unknown): License {
  return LicenseSchema.parse(v ?? {});
}

/** Monthly AI budget in US dollars (what the engine counts in), to the cent. */
export function budgetUsd(l: License): number {
  return Math.round((l.budget_inr / (l.inr_per_usd || 84)) * 100) / 100;
}

const IST_MS = 330 * 60_000;

/** Today's date in India, YYYY-MM-DD. */
export function istToday(now = new Date()): string {
  return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** The instant the current month began in India. */
export function istMonthStart(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_MS);
}

/** Why the firm is on hold ('' when it is not). */
export function licenseHold(l: License | undefined | null, spentUsd: number, capUsd: number, todayIst: string): Hold {
  if (l?.expires_on && todayIst > l.expires_on) return 'expired';
  if (capUsd > 0 && spentUsd >= capUsd) return 'budget';
  return '';
}

// Metered usage rows (usage_daily) carry seconds; a row without a cost is
// priced at these list rates (Gemini 3.5 Transcribe, Gemini Live voice).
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
