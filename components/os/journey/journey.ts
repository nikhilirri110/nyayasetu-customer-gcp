// The case journey (spec section 5): one vertical line per matter, past and
// future, with the next date always on top. Pure ordering and labels.
import type { EventKind, MatterEventRecord, Round2Deadline } from '@/components/os/round2-types';
import { hallLabel } from '@/lib/os/causelist';
import { terms } from '@/lib/os/country';

export const EVENT_LABEL: Record<EventKind, string> = {
  get opened() { return `${terms().Matter} opened`; },
  intake: 'Intake',
  conversation: 'Conversation',
  client_call: 'Client call',
  filing: 'Filing',
  hearing_listed: 'Hearing listed',
  hearing_outcome: 'Hearing outcome',
  next_date: 'Next date',
  adjourned_suggested: 'Possibly adjourned',
  order: 'Order',
  judgment: 'Judgment',
  deadline_set: 'Deadline set',
  closed: 'Closed',
  reopened: 'Reopened',
  note: 'Note',
  portal: 'Court portal',
  other: 'Event',
};

/** Kinds the advocate can add by hand. */
export const MANUAL_KINDS: EventKind[] = ['hearing_listed', 'hearing_outcome', 'next_date', 'filing', 'order', 'judgment', 'client_call', 'note', 'other'];

export const SOURCE_LABEL: Record<NonNullable<MatterEventRecord['source']>, string> = {
  lawyer: 'Recorded by hand',
  causelist: 'From the cause list',
  court_site: 'From the court site',
  lisa: 'From Nyaya Setu',
  system: 'From CouncilGPT',
};

const t = (s?: string | null) => {
  const n = Date.parse(String(s || '').replace(' ', 'T'));
  return Number.isNaN(n) ? NaN : n;
};
/** "YYYY-MM-DD" of a PocketBase date, as stored (dates are calendar days). */
export const dayOf = (s?: string | null) => String(s || '').slice(0, 10);

export interface Journey {
  /** Today onward, soonest first. */
  future: MatterEventRecord[];
  /** Before today, newest first, grouped by month ("October 2026"). */
  past: { month: string; events: MatterEventRecord[] }[];
  /** Suggestions waiting for Confirm or Dismiss (also inside future/past). */
  suggested: number;
}

/**
 * Orders a matter's events: dismissed ones out (unless asked for), today and
 * later on top soonest first, then the past newest first by month. Same-day
 * events keep the order they were written in.
 */
/** Still to come: a later day, or something scheduled for today. What already happened today is history. */
const SCHEDULED = new Set(['hearing_listed', 'next_date', 'deadline_set']);
function ahead(e: MatterEventRecord, today: string): boolean {
  const d = dayOf(e.date);
  return d > today || (d === today && SCHEDULED.has(e.kind));
}

export function buildJourney(events: MatterEventRecord[], today: string, opts: { showDismissed?: boolean } = {}): Journey {
  const list = events.filter((e) => opts.showDismissed || e.status !== 'dismissed').filter((e) => !Number.isNaN(t(e.date)));
  const created = (e: MatterEventRecord) => t(e.created) || 0;
  const future = list.filter((e) => ahead(e, today)).sort((a, b) => t(a.date) - t(b.date) || created(a) - created(b));
  const pastFlat = list.filter((e) => !ahead(e, today)).sort((a, b) => t(b.date) - t(a.date) || created(b) - created(a));
  const past: Journey['past'] = [];
  for (const e of pastFlat) {
    const month = new Date(`${dayOf(e.date)}T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const last = past[past.length - 1];
    if (last && last.month === month) last.events.push(e); else past.push({ month, events: [e] });
  }
  return { future, past, suggested: list.filter((e) => e.status === 'suggested').length };
}

export interface NextDate { date: string; hall?: string; item?: string; from: 'deadline' | 'event'; id: string; unconfirmed?: boolean }

/**
 * The next hearing date: the soonest open hearing from today on, else a
 * confirmed "next date" event from today on. Suggestions are not certain, so
 * they only count when nothing else is known (and say so).
 */
export function nextDate(deadlines: Round2Deadline[], events: MatterEventRecord[], today: string): NextDate | null {
  const hearings = deadlines
    .filter((d) => d.kind === 'hearing' && d.status === 'open' && dayOf(d.due) >= today)
    .sort((a, b) => t(a.due) - t(b.due));
  const fromEvents = events
    .filter((e) => (e.kind === 'next_date' || e.kind === 'hearing_listed') && e.status !== 'dismissed' && dayOf(e.data?.next_date || e.date) >= today)
    .sort((a, b) => t(a.data?.next_date || a.date) - t(b.data?.next_date || b.date));
  const confirmed = fromEvents.find((e) => e.status !== 'suggested');
  const h = hearings[0];
  if (h && (!confirmed || dayOf(h.due) <= dayOf(confirmed.data?.next_date || confirmed.date))) {
    return { date: h.due, hall: h.court_hall || undefined, item: h.item_no || undefined, from: 'deadline', id: h.id, unconfirmed: h.origin !== 'manual' && !!h.origin && !h.verified_by && h.confirmed !== true };
  }
  const e = confirmed || fromEvents[0];
  if (!e) return null;
  return { date: e.data?.next_date || e.date, hall: e.data?.court_hall || undefined, item: e.data?.item_no || undefined, from: 'event', id: e.id, unconfirmed: e.status === 'suggested' };
}

/** "Next: 24 Oct, Court Hall 21, item 14" or "No next date. Add it". */
export function nextDateLine(n: NextDate | null): string {
  if (!n) return 'No next date. Add it';
  const day = new Date(`${dayOf(n.date)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const hall = n.hall ? (/^\d+$/.test(n.hall.trim()) ? `Court Hall ${n.hall.trim()}` : hallLabel(n.hall).replace(/^Court (\d)/, 'Court Hall $1')) : '';
  return `Next: ${[day, hall, n.item ? `item ${n.item}` : ''].filter(Boolean).join(', ')}`;
}

/** Body for POST /api/os/matters/:id/events (a manual event). */
export function manualEventBody(v: { date: string; kind: EventKind; title: string; detail?: string }) {
  const title = v.title.trim() || EVENT_LABEL[v.kind];
  return { date: v.date, kind: v.kind, title: title.slice(0, 200), ...(v.detail?.trim() ? { detail: v.detail.trim().slice(0, 2000) } : {}) };
}

/** Body for POST /api/os/matters/:id/events/:eid {action: 'edit'}: date, title and detail (the server keeps the kind). */
export function editEventBody(b: { date: string; title: string; detail?: string }, detail: string) {
  return { action: 'edit' as const, date: b.date, title: b.title, detail: detail.trim().slice(0, 2000) };
}

/**
 * Before the journey collection exists: a minimal journey from what the
 * matter already has (opened, and each hearing date), so the tab is not empty.
 */
export function fallbackEvents(matter: { id: string; created?: string; name?: string }, deadlines: Round2Deadline[]): MatterEventRecord[] {
  const out: MatterEventRecord[] = [];
  if (matter.created) out.push({ id: `opened-${matter.id}`, matter: matter.id, date: matter.created, kind: 'opened', title: `${terms().Matter} opened`, source: 'system', status: 'confirmed' });
  for (const d of deadlines) {
    if (d.kind !== 'hearing') continue;
    out.push({
      id: `dl-${d.id}`, matter: matter.id, date: d.due, kind: 'hearing_listed', title: d.title || 'Hearing',
      detail: [d.court, d.court_hall ? hallLabel(d.court_hall) : '', d.item_no ? `item ${d.item_no}` : ''].filter(Boolean).join(', '),
      source: d.origin === 'causelist' ? 'causelist' : 'lawyer', status: 'confirmed', refs: { deadline: d.id },
      data: { outcomes: d.outcome || undefined, court_hall: d.court_hall, item_no: d.item_no },
    });
  }
  return out;
}
