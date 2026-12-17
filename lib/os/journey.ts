// The case journey (round 2 spec 5): the life of a case in order, one
// matter_events row per event. Events come from three places:
//  - the engine derives them from existing records (engine/src/workflow/journey.ts:
//    matter opened, conversations, client calls, hearings, deadlines, hearing
//    notes, closing and reopening, "possibly adjourned" when an item drops from
//    the final cause list), each written once thanks to `dedupe`;
//  - the app writes them on new actions (hearing update, pinned notes, manual events);
//  - the advocate confirms, dismisses or edits them (history kept).
// `dedupe` keys (unique per matter), shared with the engine and other writers:
//   opened · audit:<event id> (closed / reopened) · conversation:<id> · client_call:<id>
//   hearing:<deadline id> (listed) · outcome:<deadline id> or outcome:<YYYY-MM-DD>
//   next_date:<deadline id> · deadline:<deadline id> · hearing_note:<id>
//   adjourned:<YYYY-MM-DD> · note:<matter_note id> · judgment:<YYYY-MM-DD> · manual:<random>
import { randomBytes } from 'node:crypto';
import type PocketBase from 'pocketbase';
import type { DeadlineRecord, MatterEventKind, MatterEventRecord, MatterEventRefs } from './types';

import { HEARING_OUTCOMES, JOURNEY_KINDS as KINDS, MANUAL_JOURNEY_KINDS } from './round2-wire';

export { HEARING_OUTCOMES, HEARING_OUTCOME_IDS, type HearingOutcome } from './round2-wire';
export const JOURNEY_KINDS: MatterEventKind[] = [...KINDS];
/** What an advocate may add by hand (a suggestion is Nyaya Setu's, never typed in). */
export const MANUAL_KINDS: MatterEventKind[] = [...MANUAL_JOURNEY_KINDS];
const OUTCOME_LABEL = new Map<string, string>(HEARING_OUTCOMES.map((o) => [o.id, o.label]));

/** "Adjourned, Notice issued" for a list of outcome ids. */
export const outcomesText = (ids: string[] | null | undefined) => (ids || []).map((i) => OUTCOME_LABEL.get(i) || i).join(', ');

export const manualDedupe = () => `manual:${randomBytes(8).toString('hex')}`;

const pbDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d} 12:00:00.000Z` : d);

export interface EventDraft {
  firm: string; matter: string; date: string; kind: MatterEventKind; title: string; detail?: string;
  source: MatterEventRecord['source']; status: MatterEventRecord['status']; actor?: string;
  refs?: MatterEventRefs; data?: Record<string, unknown>; dedupe: string;
}

function body(e: EventDraft) {
  return {
    firm: e.firm, matter: e.matter, date: pbDate(e.date), kind: e.kind, title: e.title.slice(0, 200), detail: (e.detail || '').slice(0, 2000),
    source: e.source, status: e.status, actor: e.actor || '', refs: e.refs || {}, data: e.data || {}, history: [], dedupe: e.dedupe,
  };
}

/** The event with this dedupe key on the matter, if any. */
export async function findEvent(pb: PocketBase, matter: string, dedupe: string): Promise<MatterEventRecord | null> {
  const r = await pb.collection('matter_events').getList<MatterEventRecord>(1, 1, { filter: pb.filter('matter = {:m} && dedupe = {:d}', { m: matter, d: dedupe }) });
  return r.items[0] || null;
}

/** Write an event once: an existing row with the same dedupe key is returned as it is. */
export async function addEvent(pb: PocketBase, e: EventDraft): Promise<{ event: MatterEventRecord; created: boolean }> {
  const cur = await findEvent(pb, e.matter, e.dedupe);
  if (cur) return { event: cur, created: false };
  try {
    return { event: await pb.collection('matter_events').create<MatterEventRecord>(body(e)), created: true };
  } catch (err) {
    // The unique (matter, dedupe) index: another writer was first.
    const again = await findEvent(pb, e.matter, e.dedupe);
    if (again) return { event: again, created: false };
    throw err;
  }
}

export interface EventPatch { date?: string; title?: string; detail?: string; data?: Record<string, unknown>; status?: MatterEventRecord['status']; refs?: MatterEventRefs }

/** Change an event, keeping what it was in `history`. */
export async function editEvent(pb: PocketBase, ev: MatterEventRecord, patch: EventPatch, by: string): Promise<MatterEventRecord> {
  const before = { date: ev.date, title: ev.title, detail: ev.detail, data: ev.data || null, status: ev.status };
  const history = [...(Array.isArray(ev.history) ? ev.history : []), { at: new Date().toISOString(), by, before }].slice(-50);
  const next: Record<string, unknown> = { history };
  if (patch.date !== undefined) next.date = pbDate(patch.date);
  if (patch.title !== undefined) next.title = patch.title.slice(0, 200);
  if (patch.detail !== undefined) next.detail = patch.detail.slice(0, 2000);
  if (patch.data !== undefined) next.data = patch.data;
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.refs !== undefined) next.refs = { ...(ev.refs || {}), ...patch.refs };
  return pb.collection('matter_events').update<MatterEventRecord>(ev.id, next);
}

/** Write the event, or bring an existing one up to date (with history), by dedupe key. */
export async function upsertEvent(pb: PocketBase, e: EventDraft, by: string): Promise<{ event: MatterEventRecord; created: boolean }> {
  const cur = await findEvent(pb, e.matter, e.dedupe);
  if (!cur) return addEvent(pb, e);
  const same = cur.title === e.title && (cur.detail || '') === (e.detail || '') && JSON.stringify(cur.data || {}) === JSON.stringify(e.data || {}) && cur.status === e.status && String(cur.date).slice(0, 10) === pbDate(e.date).slice(0, 10);
  if (same) return { event: cur, created: false };
  return { event: await editEvent(pb, cur, { date: e.date, title: e.title, detail: e.detail || '', data: e.data || {}, status: e.status, refs: e.refs }, by), created: false };
}

const day = (d: string) => String(d || '').slice(0, 10);
const shortDate = (d: string) => new Date(`${day(d)}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * "Next: 24 Oct, Court Hall 21, item 14" from the matter's open hearings on or
 * after `today` (YYYY-MM-DD), or "No next date. Add it".
 */
export function nextDateLine(deadlines: Pick<DeadlineRecord, 'id' | 'kind' | 'status' | 'due' | 'court_hall' | 'item_no'>[], today: string): { text: string; deadline: string | null } {
  const next = deadlines.filter((d) => d.kind === 'hearing' && d.status === 'open' && day(d.due) >= today).sort((a, b) => String(a.due).localeCompare(String(b.due)))[0];
  if (!next) return { text: 'No next date. Add it', deadline: null };
  const hall = String(next.court_hall || '').replace(/^COURT NO\.\s*/i, 'Court Hall ');
  return { text: ['Next: ' + shortDate(next.due), hall, next.item_no ? `item ${next.item_no}` : ''].filter(Boolean).join(', '), deadline: next.id };
}
