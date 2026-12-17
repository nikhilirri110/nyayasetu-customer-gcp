// (server-only) Closing a case (spec section 8): the structured result, the
// certified copy, the remedies Nyaya Setu computes from the rules table
// (lib/os/limitation-rules.ts), the client's instruction and the follow-ups.
// The existing closure checklist (lib/os/closure.ts) stays as it is.
//
// Every computed date becomes a deadline with origin "closing", the rule id
// and confirmed: false ("Nyaya Setu's calculation, check before relying on it")
// until the advocate confirms it. Remedy deadlines carry the rule id
// ("writ_appeal"); follow-up deadlines "followup:<rule id>".
//
// Journey: every step writes a matter_events row through addMatterEvent. The
// collection is WS1's (1790003000_round2_core.js); until that lands, or in a
// test without it, the write is skipped and the step still succeeds.
import type PocketBase from 'pocketbase';
import {
  computeFollowups, computeRemedies, day, FOLLOWUP_RULES, LISA_CALC_LABEL, remedyDueText,
  type CaseType, type CopyLike, type CourtLevel, type Disposal, type FollowupKind, type MatterLike, type OfferedFollowup, type OutcomeLike, type Remedy, type Result,
} from '@/lib/os/limitation-rules';
import type { AckPayload } from '@/lib/os/ack-text';
import { terms } from '@/lib/os/country';

export interface Outcome extends OutcomeLike {
  disposal: Disposal;
  result: Result;
  decided_on: string;
  court?: string;
  bench?: string;
  our_side?: string;
  summary?: string;
  judgment_source?: string;
  case_type?: CaseType;
  court_level?: CourtLevel;
  recorded_by: string;
  recorded_at: string;
}

export interface CertifiedCopy { applied_on?: string; ready_on?: string; received_on?: string }
export interface ClientInstruction { decision: 'appeal' | 'no_appeal' | 'undecided'; on: string; note?: string; ack?: string; by?: string }
export interface Followup { kind: FollowupKind; status: 'open' | 'done' | 'dropped'; rule?: string; deadline?: string; due?: string; note?: string; by?: string; at?: string }
export interface FilingNumber { portal: string; number: string; on: string; task?: string }

export type ClosingMatter = MatterLike & {
  id: string; firm: string; name?: string; outcome?: Outcome | null; certified_copy?: CertifiedCopy | null;
  client_instruction?: ClientInstruction | null; followups?: Followup[] | null; filing_numbers?: FilingNumber[] | null;
};

// ── Journey events ───────────────────────────────────────────────────────

export type EventKind = 'opened' | 'intake' | 'conversation' | 'client_call' | 'filing' | 'hearing_listed' | 'hearing_outcome' | 'next_date'
  | 'adjourned_suggested' | 'order' | 'judgment' | 'deadline_set' | 'closed' | 'reopened' | 'note' | 'portal' | 'other';

export interface MatterEvent {
  firm: string; matter: string; date: string; kind: EventKind; title: string; detail?: string;
  source: 'lawyer' | 'causelist' | 'court_site' | 'lisa' | 'system'; status: 'confirmed' | 'suggested' | 'dismissed';
  actor?: string; refs?: Record<string, string>; data?: Record<string, unknown>; dedupe?: string;
}

let eventsMissing = false;
const missing = (e: any) => e?.status === 404 || /missing collection|not found|wasn't found|no such table/i.test(String(e?.message || e?.response?.message || ''));

/**
 * Write one journey event. With `dedupe`, an event already written for that
 * key is updated instead (so a recomputed deadline does not repeat). Never
 * throws: the journey must not fail the step it records.
 * MERGE NOTE: matter_events comes from WS1's migration 1790003000.
 */
export async function addMatterEvent(pb: PocketBase, ev: MatterEvent): Promise<string | null> {
  if (eventsMissing) return null;
  const row = {
    ...ev, date: ev.date.length === 10 ? `${ev.date} 12:00:00.000Z` : ev.date, title: ev.title.slice(0, 200), detail: (ev.detail || '').slice(0, 2000),
    refs: ev.refs || {}, data: ev.data || {}, actor: ev.actor || '', dedupe: ev.dedupe || '',
  };
  try {
    if (ev.dedupe) {
      const hit = await pb.collection('matter_events').getList(1, 1, { filter: pb.filter('matter = {:m} && dedupe = {:d}', { m: ev.matter, d: ev.dedupe }) });
      const cur = hit.items[0] as any;
      if (cur) { await pb.collection('matter_events').update(cur.id, row); return cur.id; }
    }
    const rec = await pb.collection('matter_events').create(row);
    return rec.id;
  } catch (e: any) {
    if (missing(e)) { eventsMissing = true; console.warn('[closing] matter_events is not there yet: journey events skipped'); }
    else console.warn('[closing] journey event not written:', String(e?.message || e).slice(0, 160));
    return null;
  }
}

/** For tests: try matter_events again. */
export function resetMatterEvents() { eventsMissing = false; }

// ── Dates ────────────────────────────────────────────────────────────────

export const todayIn = (tz = 'Asia/Kolkata', now = new Date()) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); } catch { return now.toISOString().slice(0, 10); }
};
/** A date-only deadline is stored at noon UTC (as /api/os/deadlines does). */
export const dueAt = (d: string) => `${d}T12:00:00.000Z`;
const dueDay = (v: unknown) => day(v);

export const outcomeOf = (m: ClosingMatter): Outcome | null => (m.outcome && (m.outcome as any).disposal && (m.outcome as any).decided_on ? m.outcome as Outcome : null);
export const remediesFor = (m: ClosingMatter): Remedy[] => { const o = outcomeOf(m); return o ? computeRemedies(m, o, m.certified_copy as CopyLike) : []; };
export function followupsFor(m: ClosingMatter, today: string): (OfferedFollowup & { status?: Followup['status']; deadline?: string })[] {
  const o = outcomeOf(m);
  const offered = o ? computeFollowups(m, o, m.certified_copy as CopyLike, { today }) : [];
  const state = m.followups || [];
  const out = offered.map((f) => { const s = state.find((x) => x.kind === f.kind); return s ? { ...f, status: s.status, deadline: s.deadline, due: s.due || f.due } : f; });
  // Ones the advocate set up that the current result no longer offers stay visible.
  for (const s of state) if (!out.some((x) => x.kind === s.kind)) out.push({ rule: s.rule || s.kind, kind: s.kind, title: s.kind, detail: s.note || '', due: s.due || null, source: '', verified: 'verify', flag: '', label: LISA_CALC_LABEL, status: s.status, deadline: s.deadline });
  return out;
}

// ── Deadlines ────────────────────────────────────────────────────────────

const isFollowupRule = (rule: string) => rule.startsWith('followup:');

/**
 * Bring the matter's remedy deadlines in line with the remedies: create what
 * is new, move dates that changed (a moved date needs confirming again), and
 * waive unconfirmed ones that no longer apply. Returns the deadlines.
 */
export async function syncRemedyDeadlines(pb: PocketBase, m: ClosingMatter, remedies: Remedy[], actor: string): Promise<any[]> {
  const existing = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && origin = "closing"', { m: m.id }) });
  const out: any[] = [];
  const keep = new Set(remedies.map((r) => r.rule));
  for (const r of remedies) {
    const due = dueAt(r.safe_date);
    const text = remedyDueText(r);
    const note = `${r.remedy}. ${r.forum}. ${r.days} days from the ${r.from}. Source: ${r.source}.${r.note ? ` ${r.note}` : ''} ${LISA_CALC_LABEL}.`.slice(0, 2000);
    const cur = existing.find((d) => d.rule === r.rule);
    if (cur) {
      const moved = dueDay(cur.due) !== r.safe_date;
      const patch: Record<string, unknown> = { due_text: text, note };
      if (moved && !cur.confirmed) Object.assign(patch, { due, reminders_sent: [] });
      if (cur.status === 'waived' && String(cur.note || '').startsWith('No longer applies')) patch.status = 'open';
      out.push(await pb.collection('deadlines').update(cur.id, patch));
      continue;
    }
    const d = await pb.collection('deadlines').create({
      matter: m.id, title: `Last day: ${r.remedy}`.slice(0, 500), due, due_text: text, kind: 'filing', status: 'open', note,
      created_by_lisa: true, origin: 'closing', rule: r.rule, confirmed: false, court: (m.outcome as any)?.court || '', all_day: true,
    });
    out.push(d);
    await addMatterEvent(pb, {
      firm: m.firm, matter: m.id, date: r.safe_date, kind: 'deadline_set', title: `Last day for ${r.remedy}`, detail: `${text}. ${LISA_CALC_LABEL}.`,
      source: 'lisa', status: 'suggested', actor, refs: { deadline: d.id }, data: { rule: r.rule, safe_date: r.safe_date, outer_date: r.outer_date }, dedupe: `deadline:${d.id}`,
    });
  }
  for (const d of existing) {
    if (isFollowupRule(String(d.rule || '')) || keep.has(d.rule) || d.status !== 'open' || d.confirmed) continue;
    out.push(await pb.collection('deadlines').update(d.id, { status: 'waived', note: `No longer applies after the result was changed. ${String(d.note || '')}`.slice(0, 2000) }));
  }
  return out;
}

/** A remedy as the screens read it: its safe and outer dates plus the deadline that tracks it. */
export type RemedyView = Remedy & { deadline: string | null; confirmed: boolean; status: string | null; due: string | null };

/**
 * Join each remedy to its deadline (same rule id): the screens show the safe
 * and outer dates from the remedy and confirm through the deadline. `due` is
 * the deadline's date (the advocate's own date once they set one).
 */
export function remediesWithDeadlines(remedies: Remedy[], deadlines: any[]): RemedyView[] {
  return remedies.map((r) => {
    const d = deadlines.find((x) => x?.origin === 'closing' && x?.rule === r.rule && x?.status !== 'waived') || deadlines.find((x) => x?.origin === 'closing' && x?.rule === r.rule) || null;
    return { ...r, deadline: d?.id || null, confirmed: !!d?.confirmed, status: d?.status || null, due: d ? dueDay(d.due) : null };
  });
}

/** Open remedy deadlines (not follow-ups): what "do not appeal" stops. */
export async function openRemedyDeadlines(pb: PocketBase, matter: string): Promise<any[]> {
  const rows = await pb.collection('deadlines').getFullList<any>({ filter: pb.filter('matter = {:m} && origin = "closing" && status = "open"', { m: matter }) });
  return rows.filter((d) => !isFollowupRule(String(d.rule || '')));
}

// ── The "do not appeal" acknowledgement ──────────────────────────────────

/** What the advocate acknowledges before the appeal reminders stop: the remedies and their dates. */
export function noAppealPayload(m: ClosingMatter, remedies: Remedy[]): AckPayload {
  return {
    site: 'Nyaya Setu',
    action: `Record that the client does not want to appeal or seek any other remedy in ${String(m.name || `this ${terms().matter}`).slice(0, 200)}, and stop the reminders for these deadlines`,
    fields: [{ label: 'Client instruction', value: 'Do not appeal' }, ...remedies.map((r) => ({ label: r.remedy, value: `Safe date ${r.safe_date}${r.outer_date ? `, outer date ${r.outer_date}` : ''}` }))],
    documents: [],
    fee: null,
  };
}

// ── Follow-ups ───────────────────────────────────────────────────────────

/** The follow-up rule for a kind on this matter: the one the result offers, else the first of that kind. */
export function followupRule(kind: FollowupKind, offered: OfferedFollowup[]) {
  const hit = offered.find((f) => f.kind === kind);
  return { rule: FOLLOWUP_RULES.find((r) => r.id === (hit?.rule || '')) || FOLLOWUP_RULES.find((r) => r.kind === kind)!, offered: hit || null };
}
