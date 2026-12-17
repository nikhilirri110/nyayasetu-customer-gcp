// Closing (spec section 8): labels for the result form, and how remedies and
// their two dates read. Remedies come from the server's rules table
// (POST /api/os/matters/:id/outcome) and are kept as deadlines with origin
// "closing"; every date is Nyaya Setu's calculation until the advocate confirms it.
import type { FollowupKind, ResultKind, Round2Deadline } from '@/components/os/round2-types';
import { DISPOSAL_LABELS, DISPOSALS as SERVER_DISPOSALS } from '@/lib/os/limitation-rules';
import { OUR_SIDES as SERVER_SIDES } from '@/lib/os/round2-wire';

export const CALC_NOTE = "Nyaya Setu's calculation, check before relying on it";

/** The server's lists (lib/os/limitation-rules.ts, lib/os/round2-wire.ts) with their labels, in order. */
export const DISPOSALS = SERVER_DISPOSALS.map((d) => [d, DISPOSAL_LABELS[d]] as const);
export const DISPOSAL_LABEL: Record<string, string> = Object.fromEntries(DISPOSALS);

export const RESULTS: [ResultKind, string][] = [['won', 'Won'], ['lost', 'Lost'], ['partly_won', 'Partly won'], ['neither', 'Neither']];
export const RESULT_LABEL: Record<ResultKind, string> = Object.fromEntries(RESULTS) as Record<ResultKind, string>;

export const OUR_SIDES = SERVER_SIDES.map((x) => [x.id, x.label] as const);
export const OUR_SIDE_LABEL: Record<string, string> = Object.fromEntries(OUR_SIDES);

export const FOLLOWUP_LABEL: Record<FollowupKind, { title: string; detail: string }> = {
  caveat: { title: 'Caveat against an appeal', detail: 'Valid 90 days; Nyaya Setu reminds you to renew it.' },
  compliance: { title: 'Government compliance watch', detail: 'Two months from receipt of the order unless the order says otherwise.' },
  contempt: { title: 'Contempt if not complied', detail: 'Within one year of the default.' },
  execution: { title: 'Execution of the decree and costs', detail: '12 years; 3 years for a mandatory injunction.' },
  originals: { title: 'Collect the original documents', detail: 'Before the records are destroyed, about 2 years after disposal.' },
  bail_appeal: { title: 'Bail pending appeal and suspension of sentence', detail: 'Apply with the appeal.' },
  sureties: { title: 'Release of sureties, passport and property', detail: 'After an acquittal or discharge: discharge the bond and sureties, refund the cash surety, return the passport and release seized property.' },
};

/** Follow-ups that fit the result (the server may return its own list; this is the fallback). */
export function suggestedFollowups(result: ResultKind | undefined, disposal?: string): FollowupKind[] {
  if (disposal === 'conviction') return ['bail_appeal'];
  if (result === 'won' || result === 'partly_won') {
    const out: FollowupKind[] = ['caveat', 'compliance', 'contempt', 'execution', 'originals'];
    return disposal === 'acquittal' || disposal === 'discharge' || disposal === 'quashed' ? ['sureties'] : out;
  }
  return [];
}

export const lostOrPartly = (r?: ResultKind) => r === 'lost' || r === 'partly_won';

export interface Remedy {
  key: string;
  name: string;
  days?: number;
  safe?: string;
  outer?: string;
  source?: string;
  verified?: string;
  confirmed: boolean;
  /** Deadline ids behind this remedy (confirm each). */
  deadlines: string[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const day = (s?: string) => str(s).slice(0, 10);

/** A remedy as the server returned it, whatever the exact field names. */
export function remedyFrom(raw: Record<string, unknown>): Remedy {
  const ids = [raw.deadline, raw.deadline_id, raw.safe_deadline, raw.outer_deadline, ...(Array.isArray(raw.deadlines) ? raw.deadlines : [])].map(str).filter(Boolean);
  return {
    key: str(raw.rule || raw.id || raw.name || raw.remedy),
    name: str(raw.name || raw.remedy || raw.title) || 'Remedy',
    days: typeof raw.days === 'number' ? raw.days : undefined,
    safe: day(str(raw.safe_date || raw.safe || raw.safe_on)) || undefined,
    outer: day(str(raw.outer_date || raw.outer || raw.outer_on)) || undefined,
    source: str(raw.source) || undefined,
    verified: str(raw.verified) || undefined,
    confirmed: raw.confirmed === true,
    deadlines: [...new Set(ids)],
  };
}

/**
 * Remedies from the matter's closing deadlines alone (before GET /outcome
 * answers): one deadline per remedy (same `rule`), its date the safe date.
 * The outer date is not on the deadline; it comes from the server's remedies.
 * Follow-up deadlines (rule "followup:...") are not remedies.
 */
export function remediesFromDeadlines(deadlines: Round2Deadline[]): Remedy[] {
  const groups = new Map<string, Round2Deadline[]>();
  for (const d of deadlines) {
    if (d.origin !== 'closing' || d.status === 'waived' || String(d.rule || '').startsWith('followup:')) continue;
    const key = d.rule || d.id;
    groups.set(key, [...(groups.get(key) || []), d]);
  }
  return [...groups.entries()].map(([key, ds]) => {
    const sorted = [...ds].sort((a, b) => day(a.due).localeCompare(day(b.due)));
    const name = sorted[0].title.replace(/^Last day:\s*/i, '');
    return {
      key, name,
      safe: day(sorted[0].due) || undefined,
      outer: sorted.length > 1 ? day(sorted[sorted.length - 1].due) : undefined,
      confirmed: sorted.every((d) => d.confirmed === true),
      deadlines: sorted.map((d) => d.id),
      source: sorted[0].note || undefined,
    };
  }).sort((a, b) => (a.safe || '').localeCompare(b.safe || ''));
}

/**
 * The server's remedies (with safe and outer dates and their deadline ids),
 * their "confirmed" taken from the live deadlines as they change. Without the
 * server's list, the deadlines alone.
 */
export function liveRemedies(server: Remedy[], deadlines: Round2Deadline[]): Remedy[] {
  if (!server.length) return remediesFromDeadlines(deadlines);
  return server.map((r) => {
    const live = r.deadlines.map((id) => deadlines.find((d) => d.id === id)).filter((d): d is Round2Deadline => !!d);
    return live.length ? { ...r, confirmed: live.every((d) => d.confirmed === true) } : r;
  });
}

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "Safe date 12 Nov 2026 · Outer date 3 Dec 2026 (with copy time)". */
export function remedyDates(r: Pick<Remedy, 'safe' | 'outer'>): string {
  const parts: string[] = [];
  if (r.safe) parts.push(`Safe date ${fmt(r.safe)}`);
  if (r.outer && r.outer !== r.safe) parts.push(`Outer date ${fmt(r.outer)} (with copy time)`);
  return parts.join(' · ') || 'Dates after the certified copy dates are in';
}

/** Days from today to the safe date: negative once it has passed. */
export function daysLeft(date: string | undefined, today: string): number | null {
  if (!date) return null;
  return Math.round((Date.parse(`${day(date)}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400_000);
}

/** The outcome form's body for POST /api/os/matters/:id/outcome. */
export function outcomeBody(v: { disposal: string; result: ResultKind | ''; decided_on: string; court?: string; bench?: string; our_side?: string; summary?: string; judgment_source?: string }) {
  const body: Record<string, string> = { disposal: v.disposal, result: v.result, decided_on: v.decided_on };
  for (const k of ['court', 'bench', 'our_side', 'summary', 'judgment_source'] as const) {
    const s = (v[k] || '').trim();
    if (s) body[k] = s;
  }
  return body;
}

export const outcomeReady = (v: { disposal: string; result: string; decided_on: string }) => !!(v.disposal && v.result && v.decided_on);
