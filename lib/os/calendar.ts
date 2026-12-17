// The calendar as one list (LAWYER-WORKFLOW-PLAN.md section 11): hearings and
// deadlines on the lawyer's matters, their tasks with a due date, and their own
// Google or Outlook events, with clashes flagged. Pure, so the page, the
// server and the voice tools agree (__tests__/calendar.test.ts).

export type CalKind = 'hearing' | 'filing' | 'deadline' | 'task' | 'event' | 'busy';
export interface CalItem {
  id: string;
  kind: CalKind;
  title: string;
  start: string;           // ISO
  end?: string;            // ISO
  allDay: boolean;
  matter?: string;
  matterName?: string;
  court?: string;
  location?: string;
  meetingUrl?: string;
  webLink?: string;
  /** A date Nyaya Setu took from a document, email or note, not yet confirmed by a lawyer. */
  unconfirmed?: boolean;
  /** From a High Court cause list: hall and item (serial) number, and the bench. */
  courtHall?: string;
  itemNo?: string;
  bench?: string[];
  /** Whose item (firm view). */
  person?: string;
  personName?: string;
  /** Suggested matter for an external event, waiting for the lawyer. */
  suggestedMatter?: string;
  href?: string;
  status?: string;
}

export interface Clash { a: string; b: string; reason: string }

/**
 * A date Nyaya Setu took from a document, email or note that no lawyer confirmed.
 * Hearings from a High Court cause list (origin causelist) are the court's own
 * list, so they count as confirmed.
 */
export function dateUnconfirmed(d: { origin?: string | null; verified_by?: string | null }): boolean {
  return !!d.origin && d.origin !== 'manual' && d.origin !== 'causelist' && !d.verified_by;
}

/** "Court 3, item 12" for a hearing read from a cause list; empty otherwise. */
export function hallAndItem(d: { court_hall?: string | null; item_no?: string | null }): string {
  const hall = String(d.court_hall || '').replace(/^COURT NO\.\s*/i, 'Court ');
  return [hall, d.item_no ? `item ${d.item_no}` : ''].filter(Boolean).join(', ');
}

const ms = (s: string) => Date.parse(s);
const endOf = (i: CalItem) => (i.end ? ms(i.end) : i.allDay ? ms(i.start) + 86400_000 : ms(i.start) + (i.kind === 'hearing' ? 2 : 1) * 3600_000);

/**
 * Clashes worth a lawyer's attention:
 *  - a hearing overlapping any other timed item of the same person,
 *  - two hearings on the same morning or afternoon in different courts,
 *  - a hearing or filing deadline on a weekend.
 */
export function findClashes(items: CalItem[], tz = 'UTC'): Clash[] {
  const out: Clash[] = [];
  const seen = new Set<string>();
  const add = (a: string, b: string, reason: string) => {
    const k = [a, b].sort().join('|') + reason;
    if (!seen.has(k)) { seen.add(k); out.push({ a, b, reason }); }
  };
  const timed = items.filter((i) => !i.allDay && i.kind !== 'task' && i.status !== 'cancelled');
  const hearings = timed.filter((i) => i.kind === 'hearing');
  for (const h of hearings) {
    for (const o of timed) {
      if (o.id === h.id || (o.person || '') !== (h.person || '')) continue;
      if (ms(o.start) < endOf(h) && ms(h.start) < endOf(o)) {
        if (o.kind === 'hearing' && h.court && o.court && h.court.trim().toLowerCase() !== o.court.trim().toLowerCase()) add(h.id, o.id, 'Two hearings in different courts at the same time');
        else add(h.id, o.id, o.kind === 'hearing' ? 'Two hearings overlap' : `Hearing overlaps "${o.title}"`);
      }
    }
  }
  const half = (iso: string) => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
    const g = (t: string) => p.find((x) => x.type === t)?.value || '';
    return `${g('year')}-${g('month')}-${g('day')}-${Number(g('hour')) < 13 ? 'am' : 'pm'}`;
  };
  for (let i = 0; i < hearings.length; i++) for (let j = i + 1; j < hearings.length; j++) {
    const a = hearings[i], b = hearings[j];
    if ((a.person || '') !== (b.person || '') || !a.court || !b.court || a.court.trim().toLowerCase() === b.court.trim().toLowerCase()) continue;
    if (half(a.start) === half(b.start)) add(a.id, b.id, 'Two hearings in different courts the same half day');
  }
  for (const i of items) {
    if (i.kind !== 'hearing' && i.kind !== 'filing') continue;
    const wd = new Intl.DateTimeFormat('en-US', { timeZone: i.allDay ? 'UTC' : tz, weekday: 'short' }).format(new Date(i.start));
    if (wd === 'Sat' || wd === 'Sun') add(i.id, i.id, `${i.kind === 'hearing' ? 'Hearing' : 'Filing deadline'} falls on a ${wd === 'Sat' ? 'Saturday' : 'Sunday'}`);
  }
  return out;
}

export const KIND_LABEL: Record<CalKind, string> = { hearing: 'Hearing', filing: 'Filing', deadline: 'Deadline', task: 'Task', event: 'Event', busy: 'Busy' };
