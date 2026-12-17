// (server-only) "Is this you?" and "Is this your case?" for cause-list items
// (round 2 spec 4). The engine leaves fuzzy name matches in
// causelist_items.suggest; the advocate answers here:
//
//  - me:      the printed name is saved to their confirmed names (every later
//             item with it matches for certain) and the item is theirs.
//  - not_me:  the printed name is saved as "not me" and never asked again.
//  - my_case: as "me", and the answer returns what the new-matter form needs
//             (court, case number, parties); the client opens the matter.
//  - add_to:  as "me", and the case number joins an existing matter of theirs;
//             the firm's items with that number are linked to it and get their
//             hearing on the matter.
// An answer applies to every pending suggestion of the same printed name for
// that person in the firm, so one "not me" quiets them all.
import { adminPb, audit, HttpError, teamMatter } from './server';
import { COURTS, normaliseCaseNumber, printedKey, isRemoved, type CauselistAnswerState, type CauselistItemRecord, type CauselistSuggestion, type CourtCode } from './causelist';
import { localDate } from './schedule-time';
import type { UserRecord } from './types';
import { terms } from '@/lib/os/country';

export type ConfirmAnswer = 'me' | 'not_me' | 'my_case' | 'add_to';
const IST = 'Asia/Kolkata';
const arr = <T = string>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const obj = (v: unknown): Record<string, CauselistAnswerState> => (v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Record<string, CauselistAnswerState>) } : {});
const addOnce = (list: string[], v: string) => (list.some((x) => printedKey(x) === printedKey(v)) ? list : [...list, v]);

export interface MatterPrefill { name: string; court_code: CourtCode; case_numbers: string[]; petitioner: string; respondent: string; court_hall: string; item_no: string; date: string }

/** What the new-matter form needs from a cause-list item ("This is my case"). */
export function prefillFrom(item: CauselistItemRecord): MatterPrefill {
  const party = (s: string) => String(s || '').split(/\n|;/)[0].trim().slice(0, 80);
  const pet = party(item.petitioner), res = party(item.respondent);
  return {
    name: [pet, res].filter(Boolean).join(' v. ').slice(0, 160) || item.case_number,
    court_code: item.court_code, case_numbers: [item.case_number],
    petitioner: item.petitioner || '', respondent: item.respondent || '',
    court_hall: item.court_hall || '', item_no: item.item_no || '', date: String(item.date || '').slice(0, 10),
  };
}

/** Pending suggestions for a person: items from today (IST) on that still ask them. */
export async function pendingFor(user: Pick<UserRecord, 'id' | 'firm'>, now = new Date()): Promise<CauselistItemRecord[]> {
  const pb = await adminPb();
  const today = localDate(now, IST);
  const rows = await pb.collection('causelist_items').getFullList<CauselistItemRecord>({
    filter: pb.filter('firm = {:f} && date >= {:d} && suggest ~ {:u}', { f: user.firm, d: `${today} 00:00:00.000Z`, u: user.id }),
    sort: 'date,court_code,court_hall', batch: 500,
  });
  return rows.filter((r) => arr<CauselistSuggestion>(r.suggest).some((s) => s.user === user.id) && !obj(r.confirm_state)[user.id]);
}

/** The person's pending suggestions in the firm with the same printed name (the item itself included). */
async function samePrinted(firm: string, user: string, printed: string): Promise<CauselistItemRecord[]> {
  const pb = await adminPb();
  const rows = await pb.collection('causelist_items').getFullList<CauselistItemRecord>({ filter: pb.filter('firm = {:f} && suggest ~ {:u}', { f: firm, u: user }), batch: 500 });
  const key = printedKey(printed);
  return rows.filter((r) => arr<CauselistSuggestion>(r.suggest).some((s) => s.user === user && printedKey(s.printed) === key));
}

/**
 * Link the firm's unlinked items with this case number to the matter, and
 * give each item still listed from today on its hearing on the matter (one per
 * date, as the engine's read would). Returns the item ids linked.
 */
export async function linkCaseItems(firm: string, matter: { id: string; walled_users?: string[] | null }, court: CourtCode, caseNumber: string, now = new Date()): Promise<string[]> {
  const pb = await adminPb();
  const key = normaliseCaseNumber(caseNumber);
  if (!key) return [];
  const today = localDate(now, IST);
  const rows = await pb.collection('causelist_items').getFullList<CauselistItemRecord>({ filter: pb.filter('firm = {:f} && court_code = {:c} && case_number = {:n}', { f: firm, c: court, n: key }), batch: 500 });
  const linked: string[] = [];
  for (const r of rows) {
    if (r.matter && r.matter !== matter.id) continue;
    if (!r.matter) {
      const walled = new Set(matter.walled_users || []);
      await pb.collection('causelist_items').update(r.id, { matter: matter.id, users: arr(r.users).filter((u) => !walled.has(u)) });
      linked.push(r.id);
    }
    const date = String(r.date).slice(0, 10);
    if (date < today || isRemoved(r)) continue;
    const open = await pb.collection('deadlines').getList(1, 1, { filter: pb.filter('matter = {:m} && kind = "hearing" && status = "open" && due >= {:s} && due < {:e}', { m: matter.id, s: `${date} 00:00:00.000Z`, e: `${date} 23:59:59.999Z` }), fields: 'id' });
    if (open.items.length) continue;
    const sentence = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    await pb.collection('deadlines').create({
      matter: matter.id, title: `Listed for hearing${r.section ? ` (${sentence(r.section)})` : ''}`.slice(0, 480), due: `${date} 12:00:00.000Z`, all_day: true,
      kind: 'hearing', status: 'open', origin: 'causelist', verified_at: r.fetched_at || now.toISOString(), created_by_lisa: true,
      court: `${COURTS[r.court_code]?.short || r.court_code}, ${r.court_hall}`, court_hall: r.court_hall, item_no: r.item_no, bench: arr(r.bench),
      note: `${r.case_number}, ${[r.heading, r.section].filter(Boolean).join(', ')}. ${r.hearing || ''}`.slice(0, 1990),
    });
  }
  return linked;
}

export interface AnswerResult { ok: true; matter?: string; prefill?: MatterPrefill; items: number }

export async function answerItem(user: UserRecord, itemId: string, answer: ConfirmAnswer, matterId?: string): Promise<AnswerResult> {
  if (!/^[a-z0-9]{1,30}$/.test(itemId)) throw new HttpError(404, 'That cause-list entry was not found');
  const pb = await adminPb();
  const item = await pb.collection('causelist_items').getOne<CauselistItemRecord>(itemId).catch(() => null);
  if (!item || item.firm !== user.firm) throw new HttpError(404, 'That cause-list entry was not found');
  if (item.matter) {
    const m = await pb.collection('matters').getOne<any>(item.matter, { fields: 'id,status,walled_users' }).catch(() => null);
    if (!m || m.status === 'deleted' || arr(m.walled_users).includes(user.id)) throw new HttpError(404, 'That cause-list entry was not found');
  }
  const mine = arr<CauselistSuggestion>(item.suggest).find((s) => s.user === user.id);
  const certain = arr(item.users).includes(user.id);
  if (!mine && !certain) throw new HttpError(404, 'That cause-list entry was not found');
  if ((answer === 'my_case' || answer === 'add_to') && item.matter) throw new HttpError(409, `This entry is already on a ${terms().matter}`);
  let target: { id: string; walled_users?: string[] | null; case_numbers?: string[] | null; court_code?: string } | null = null;
  if (answer === 'add_to') {
    if (!matterId) throw new HttpError(400, `Choose the ${terms().matter} to add this listing to`);
    target = await teamMatter(user, matterId);
  }

  // The person's names: "me" (and the case answers) confirm the printed name; "not me" rejects it.
  const me: any = await pb.collection('users').getOne(user.id, { fields: 'id,causelist_confirmed,causelist_rejected' });
  let confirmed = arr(me.causelist_confirmed), rejected = arr(me.causelist_rejected);
  const yes = answer !== 'not_me';
  if (mine) {
    if (yes) { confirmed = addOnce(confirmed, mine.printed); rejected = rejected.filter((x) => printedKey(x) !== printedKey(mine.printed)); }
    else { rejected = addOnce(rejected, mine.printed); confirmed = confirmed.filter((x) => printedKey(x) !== printedKey(mine.printed)); }
    await pb.collection('users').update(user.id, { causelist_confirmed: confirmed.slice(-200), causelist_rejected: rejected.slice(-200) });
  }

  // This item, and every pending suggestion of the same printed name for this person.
  const state: CauselistAnswerState = answer === 'not_me' ? 'not_me' : answer === 'my_case' ? 'my_case' : answer === 'add_to' ? 'added' : 'me';
  const others = mine ? (await samePrinted(user.firm, user.id, mine.printed)).filter((r) => r.id !== item.id) : [];
  const apply = async (r: CauselistItemRecord, s: CauselistAnswerState) => {
    const users = arr(r.users).filter((u) => u !== user.id);
    await pb.collection('causelist_items').update(r.id, {
      suggest: arr<CauselistSuggestion>(r.suggest).filter((x) => x.user !== user.id),
      users: yes ? [...users, user.id].sort() : users,
      confirm_state: { ...obj(r.confirm_state), [user.id]: s },
    });
  };
  await apply(item, state);
  for (const r of others) await apply(r, yes ? 'me' : 'not_me');

  let prefill: MatterPrefill | undefined;
  let matter = item.matter || undefined;
  if (answer === 'my_case') prefill = prefillFrom(item);
  if (answer === 'add_to' && target) {
    const key = normaliseCaseNumber(item.case_number) || item.case_number;
    const numbers = arr(target.case_numbers);
    await pb.collection('matters').update(target.id, {
      case_numbers: numbers.includes(key) ? numbers : [...numbers, key].slice(0, 20),
      ...(!target.court_code ? { court_code: item.court_code } : {}),
    });
    await linkCaseItems(user.firm, target, item.court_code, key);
    matter = target.id;
  }

  const what = { me: 'confirmed a cause-list name as theirs', not_me: 'said a cause-list name is not theirs', my_case: 'said a listed case is theirs', add_to: `added a cause-list entry to a ${terms().matter}` }[answer];
  await audit({
    firm: user.firm, matter, actor: user, type: 'causelist.confirm',
    summary: `${user.name} ${what}${mine ? ` ("${mine.printed.slice(0, 80)}")` : ''}: ${item.case_number}`,
    resourceType: 'causelist_item', resourceId: item.id,
    detail: { answer, printed: mine?.printed || '', score: mine?.score ?? null, also: others.length },
  });
  return { ok: true, ...(matter ? { matter } : {}), ...(prefill ? { prefill } : {}), items: 1 + others.length };
}
