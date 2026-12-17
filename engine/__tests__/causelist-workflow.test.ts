// The cause-list clock (IST windows), matching, the idempotent upsert of items
// and hearings, the removed-item flag and the phone notices, against an
// in-memory store with PocketBase's unique index on items.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  causelistPhase, dayWord, dueCauselist, ingest, isRemoved, nextListedDate, refreshCauselists, resetCauselistClock, runCourt,
  type CauselistStore, type Deps, type HearingRow, type ItemRow, type MatterLite, type PersonLite, type RunRow,
} from '../src/workflow/causelist.js';
import { BlockedError } from '../src/causelist/fetcher.js';
import type { CauseListItem, CourtHall, CourtProvider } from '../src/causelist/types.js';

// 17:00 IST is 11:30 UTC.
const ist = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.parse(`${date}T00:00:00Z`) + ((h * 60 + m) - 330) * 60_000);
};

function memory(seed: { matters?: MatterLite[]; people?: PersonLite[]; hearings?: HearingRow[]; firmNames?: string[]; partners?: string[] } = {}) {
  const s = { matters: seed.matters || [], people: seed.people || [], items: [] as ItemRow[], hearings: [...(seed.hearings || [])], runs: [] as RunRow[], itemWrites: 0, hearingWrites: 0 };
  let n = 0;
  const key = (r: ItemRow) => [r.firm, r.date, r.court_code, r.court_hall, r.item_no, r.case_number].join('|');
  const store: CauselistStore = {
    firms: async () => [{ id: 'f1', causelist_names: seed.firmNames || [] }],
    partners: async () => seed.partners || [],
    matters: async () => s.matters,
    people: async () => s.people,
    items: async (firm, court, date) => s.items.filter((r) => r.firm === firm && r.court_code === court && r.date === date).map((r) => structuredClone(r)),
    saveItem: async (row) => {
      s.itemWrites++;
      if (row.id) { s.items[s.items.findIndex((x) => x.id === row.id)] = structuredClone(row); return; }
      if (s.items.some((x) => key(x) === key(row))) throw new Error('unique index (firm, date, court_code, court_hall, item_no, case_number)');
      s.items.push({ ...structuredClone(row), id: `i${++n}` });
    },
    hearings: async (matters, date) => s.hearings.filter((h) => matters.includes(h.matter) && h.status === 'open' && h.due.slice(0, 10) === date).map((h) => structuredClone(h)),
    saveHearing: async (row) => {
      s.hearingWrites++;
      if (row.id) s.hearings[s.hearings.findIndex((x) => x.id === row.id)] = structuredClone(row);
      else s.hearings.push({ ...structuredClone(row), id: `h${++n}` });
    },
    recordRun: async (r) => { s.runs.push(r); },
    okRun: async (court, q) => s.runs.some((r) => r.court_code === court && r.status === 'ok' && (!q.date || r.date === q.date) && (!q.after || r.date > q.after) && (!q.since || Date.parse(r.fetched_at) >= q.since.getTime()) && (!q.complete || !r.halls_failed)),
  };
  return { s, store };
}

const item = (o: Partial<CauseListItem>): CauseListItem => ({
  court: 'TSHC', date: '2026-10-20', courtHall: 'COURT NO. 3', itemNo: '1', caseNumber: 'WP/1234/2026', caseDetails: [], bench: ['THE HONOURABLE SRI JUSTICE A'],
  heading: 'DAILY LIST', section: 'FOR ADMISSION', hearing: 'To be heard on Tuesday the 20th day of October 2026', petitioner: 'RAVI KUMAR', respondent: 'THE STATE OF TELANGANA',
  petAdvocates: ['SHAIK SHAREEF'], resAdvocates: ['GP FOR REVENUE'], district: '', connectedGroup: '', sourceSha256: 'sha', ...o,
});
const day = (items: CauseListItem[], o: Partial<{ hallsOk: string[]; fetchedAt: string; date: string }> = {}) => ({
  court: 'TSHC' as const, date: o.date || '2026-10-20', status: 'ok' as const, items, hallsOk: o.hallsOk || ['COURT NO. 3', 'COURT NO. 5'], error: '', fetchedAt: o.fetchedAt || '2026-10-19T12:00:00.000Z',
});
const matter = (o: Partial<MatterLite>): MatterLite => ({ id: 'm1', name: 'Ravi Kumar v. State', number: '', team: ['u1'], walled_users: [], court_code: 'TSHC', case_numbers: ['W.P.No.1234 of 2026'], ...o });

let pushes: { users: string[]; ref: string; title: string; body: string; link: string }[] = [];
function deps(store: CauselistStore, providers: Partial<Deps['providers']> = {}): Deps {
  return {
    store,
    providers: { TSHC: providers.TSHC || fakeProvider('TSHC', {}), APHC: providers.APHC || fakeProvider('APHC', {}) },
    push: vi.fn(async (users, _kind, ref, p) => { pushes.push({ users, ref, title: p.title, body: p.body, link: p.data.link }); return users.length; }),
  };
}

function fakeProvider(code: 'TSHC' | 'APHC', o: { dates?: string[] | Error; halls?: CourtHall[]; lists?: Record<string, CauseListItem[] | Error> }): CourtProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    code, name: code, site: `https://${code.toLowerCase()}.example/`, calls,
    async listDates() { calls.push('dates'); if (o.dates instanceof Error) throw o.dates; return o.dates || []; },
    async listHalls() { calls.push('halls'); return o.halls || [{ code: '3', name: 'COURT NO. 3' }]; },
    async fetchHall(date, hall) {
      calls.push(`hall:${hall.code}`);
      const v = o.lists?.[hall.code];
      if (v instanceof Error) throw v;
      return { items: (v || []).map((i) => ({ ...i, date })), sha256: 'sha', fetchedAt: '2026-10-19T12:00:00.000Z' };
    },
  };
}

beforeEach(() => { pushes = []; resetCauselistClock(); vi.spyOn(console, 'log').mockImplementation(() => {}); });

describe('schedule windows (IST)', () => {
  const fresh = { lastAttemptAt: null, nextFoundOn: null, morningDoneOn: null };
  it('polls from 17:00 to 23:00 IST every 30 minutes until the next list is in', () => {
    expect(causelistPhase(ist('2026-10-19', '16:59'), fresh)).toBeNull();
    expect(causelistPhase(ist('2026-10-19', '17:00'), fresh)).toBe('evening');
    const tried = { ...fresh, lastAttemptAt: ist('2026-10-19', '17:00').getTime() };
    expect(causelistPhase(ist('2026-10-19', '17:29'), tried)).toBeNull();
    expect(causelistPhase(ist('2026-10-19', '17:30'), tried)).toBe('evening');
    expect(causelistPhase(ist('2026-10-19', '22:59'), fresh)).toBe('evening');
    expect(causelistPhase(ist('2026-10-19', '23:00'), fresh)).toBeNull();
    expect(causelistPhase(ist('2026-10-19', '18:00'), { ...fresh, nextFoundOn: '2026-10-19' })).toBeNull();
    // Found yesterday evening does not count for tonight.
    expect(causelistPhase(ist('2026-10-20', '18:00'), { ...fresh, nextFoundOn: '2026-10-19' })).toBe('evening');
  });

  it('refreshes once from 07:00 IST, retrying until 10:00 if it fails', () => {
    expect(causelistPhase(ist('2026-10-20', '06:59'), fresh)).toBeNull();
    expect(causelistPhase(ist('2026-10-20', '07:00'), { ...fresh, lastAttemptAt: ist('2026-10-19', '22:40').getTime() })).toBe('morning');
    expect(causelistPhase(ist('2026-10-20', '07:15'), { ...fresh, morningDoneOn: '2026-10-20' })).toBeNull();
    expect(causelistPhase(ist('2026-10-20', '07:35'), { ...fresh, lastAttemptAt: ist('2026-10-20', '07:00').getTime() })).toBe('morning');
    expect(causelistPhase(ist('2026-10-20', '10:00'), fresh)).toBeNull();
    expect(causelistPhase(ist('2026-10-20', '13:00'), fresh)).toBeNull();
  });

  it('picks the next published date and names the day', () => {
    expect(nextListedDate(['2026-10-16', '2026-10-23', '2026-10-20'], '2026-10-19')).toBe('2026-10-20');
    expect(nextListedDate(['2026-10-16', '2026-10-19'], '2026-10-19')).toBeNull();
    expect(dayWord('2026-10-20', '2026-10-19')).toBe('tomorrow');
    expect(dayWord('2026-10-19', '2026-10-19')).toBe('today');
    expect(dayWord('2026-10-26', '2026-10-23')).toBe('on Monday');
  });
});

describe('ingest', () => {
  it('matches matters by normalised case number and people by their cause-list names', async () => {
    const { s, store } = memory({
      matters: [matter({}), matter({ id: 'm2', court_code: 'APHC', case_numbers: ['WP/9/2026'] }), matter({ id: 'm3', team: ['u1', 'u2'], walled_users: ['u2'], case_numbers: ['CRLP 77/2026'] })],
      people: [{ id: 'u2', causelist_names: ['Shaik Shareef'], confirmed: ['SHAIK SHAREEF'] }, { id: 'u3', causelist_names: ['K. Rama Rao'], confirmed: ['K RAMA RAO'] }],
    });
    await ingest(deps(store), day([
      item({}),
      item({ itemNo: '2', caseNumber: 'WP/9/2026', petAdvocates: ['NOBODY'] }),           // an APHC matter: not this court
      item({ itemNo: '3', caseNumber: 'CRLP/77/2026', petAdvocates: ['SHAIK SHAREEF'] }), // u2 named but walled off m3
      item({ itemNo: '4', caseNumber: 'WP/5/2026', petAdvocates: ['K.RAMA RAO'] }),       // name only
      item({ itemNo: '5', caseNumber: 'WP/6/2026', petAdvocates: ['P RAMA RAO'] }),       // nobody
    ]), 'listed', '2026-10-19');
    const by = (no: string) => s.items.find((r) => r.item_no === no);
    expect(s.items).toHaveLength(3);
    expect(by('1')).toMatchObject({ matter: 'm1', users: ['u2'], court_code: 'TSHC', court_hall: 'COURT NO. 3', case_number: 'WP/1234/2026' });
    expect(by('3')).toMatchObject({ matter: 'm3', users: [] });
    expect(by('4')).toMatchObject({ matter: '', users: ['u3'] });
    expect(by('2')).toBeUndefined();
  });

  it('a name that only looks like the advocate is a suggestion, never a listing', async () => {
    const { s, store } = memory({ people: [{ id: 'u3', causelist_names: ['K. Rama Rao'], confirmed: ['K RAMA RAO'] }, { id: 'u4', causelist_names: ['Kota Venkata Ramana Rao'] }] });
    await ingest(deps(store), day([
      item({ itemNo: '1', caseNumber: 'WP/5/2026', petAdvocates: ['KOTA RAMA RAO'] }),        // initial for a word: suggest u3
      item({ itemNo: '2', caseNumber: 'WP/6/2026', resAdvocates: ['K.V.R. RAO (R2)'] }),       // initials for words: suggest u4
      item({ itemNo: '3', caseNumber: 'WP/7/2026', petAdvocates: ['SRI K. RAMA RAO'] }),       // the printed name u3 confirmed: certain
    ]), 'listed', '2026-10-19');
    const by = (no: string) => s.items.find((r) => r.item_no === no)!;
    expect(by('1')).toMatchObject({ users: [], suggest: [{ user: 'u3', printed: 'KOTA RAMA RAO' }] });
    expect(by('1').suggest![0].score).toBeGreaterThan(0.9);
    expect(by('2').users).toEqual([]);
    expect(by('2').suggest!.find((x) => x.user === 'u4')).toMatchObject({ printed: 'K.V.R. RAO (R2)' });
    expect(by('2').suggest!.find((x) => x.user === 'u4')!.score).toBeGreaterThan(by('2').suggest!.find((x) => x.user === 'u3')!.score);
    expect(by('3')).toMatchObject({ users: ['u3'], suggest: [] });
    // "Your matters are listed" counts only what is certain: u3's one item; u4 has nothing certain.
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toMatchObject({ users: ['u3'], body: '1 of your matters is listed tomorrow' });
  });

  it('a confirmed printed name is certain; a rejected one is never suggested again; answers survive a re-read', async () => {
    const { s, store } = memory({ people: [{ id: 'u3', causelist_names: ['K. Rama Rao'], confirmed: ['KOTA RAMA RAO'], rejected: ['K V RAMA RAO'] }, { id: 'u5', causelist_names: ['P Sita'] }] });
    const list = [
      item({ itemNo: '1', caseNumber: 'WP/5/2026', petAdvocates: ['KOTA RAMA RAO'] }),
      item({ itemNo: '2', caseNumber: 'WP/6/2026', petAdvocates: ['K V RAMA RAO'] }),
      item({ itemNo: '3', caseNumber: 'WP/8/2026', petAdvocates: ['SITA P'] }),
    ];
    await ingest(deps(store), day(list), 'listed', '2026-10-19');
    const by = (no: string) => s.items.find((r) => r.item_no === no);
    expect(by('1')).toMatchObject({ users: ['u3'], suggest: [] });
    expect(by('2')).toBeUndefined();
    expect(by('3')).toMatchObject({ users: [], suggest: [{ user: 'u5', printed: 'SITA P' }] });
    // u5 says "not me" on item 3 (the confirm route writes confirm_state): the next read keeps the answer and does not ask again.
    Object.assign(by('3')!, { suggest: [], confirm_state: { u5: 'not_me' } });
    const writes = s.itemWrites;
    await ingest(deps(store), day(list), 'changed', '2026-10-19');
    expect(by('3')).toMatchObject({ users: [], suggest: [], confirm_state: { u5: 'not_me' } });
    expect(s.itemWrites).toBe(writes);
    // A "yes" stands too: the person is on the item for certain.
    Object.assign(by('3')!, { users: ['u5'], confirm_state: { u5: 'me' } });
    await ingest(deps(store), day(list), 'changed', '2026-10-19');
    expect(by('3')).toMatchObject({ users: ['u5'], suggest: [], confirm_state: { u5: 'me' } });
  });

  it('never suggests to someone walled off the matter or already on its team', async () => {
    const { s, store } = memory({
      matters: [matter({ team: ['u1', 'u3'], walled_users: ['u4'] })],
      people: [{ id: 'u3', causelist_names: ['K. Rama Rao'] }, { id: 'u4', causelist_names: ['Rama Rao Kota'] }, { id: 'u6', causelist_names: ['K Rama Rao Naidu'] }],
    });
    await ingest(deps(store), day([item({ petAdvocates: ['KOTA RAMA RAO'] })]), 'listed', '2026-10-19');
    expect(s.items[0]).toMatchObject({ matter: 'm1', users: [], suggest: [{ user: 'u6' }] });
  });

  it('matches the firm-level names: the matter team when the matter is known, else the partners', async () => {
    const { s, store } = memory({
      firmNames: ['S. Ganesh Rao'], partners: ['p1', 'p2'],
      matters: [matter({ team: ['u1', 'u2'], walled_users: ['u2'] })],
      people: [{ id: 'u3', causelist_names: ['K. Rama Rao'], confirmed: ['K RAMA RAO'] }],
    });
    await ingest(deps(store), day([
      item({ petAdvocates: ['S GANESH RAO (SENIOR COUNSEL)'] }),                         // known matter: its team (u2 is walled)
      item({ itemNo: '2', caseNumber: 'WP/5/2026', resAdvocates: ['GANESH RAO S'] }),     // unknown matter, reordered name: a suggestion for the partners
      item({ itemNo: '3', caseNumber: 'WP/6/2026', petAdvocates: ['K RAMA RAO', 'S. GANESH RAO'] }), // both: the person and the partners
      item({ itemNo: '4', caseNumber: 'WP/7/2026', petAdvocates: ['P GANESH RAO'] }),     // someone else
    ]), 'listed', '2026-10-19');
    const by = (no: string) => s.items.find((r) => r.item_no === no);
    expect(by('1')).toMatchObject({ matter: 'm1', users: ['u1'] });
    expect(by('2')).toMatchObject({ matter: '', users: [], suggest: [{ user: 'p1', printed: 'GANESH RAO S', score: expect.any(Number) }, { user: 'p2', printed: 'GANESH RAO S', score: expect.any(Number) }] });
    expect(by('3')).toMatchObject({ matter: '', users: ['p1', 'p2', 'u3'] });
    expect(by('4')).toBeUndefined();
    expect(pushes.map((p) => p.users[0]).sort()).toEqual(['p1', 'p2', 'u1', 'u3']);
  });

  it('ignores firm names when the firm has none', async () => {
    const { s, store } = memory({ partners: ['p1'] });
    await ingest(deps(store), day([item({ petAdvocates: ['S GANESH RAO'] })]), 'listed', '2026-10-19');
    expect(s.items).toHaveLength(0);
  });

  it('is idempotent: a second read of the same list writes nothing and makes no second hearing', async () => {
    const { s, store } = memory({ matters: [matter({})] });
    const d = deps(store);
    await ingest(d, day([item({})]), 'listed', '2026-10-19');
    expect(s.items).toHaveLength(1);
    expect(s.hearings).toHaveLength(1);
    expect(s.hearings[0]).toMatchObject({
      matter: 'm1', kind: 'hearing', status: 'open', origin: 'causelist', verified_at: '2026-10-19T12:00:00.000Z', all_day: true, due: '2026-10-20 12:00:00.000Z',
      court: 'Telangana High Court, COURT NO. 3', court_hall: 'COURT NO. 3', item_no: '1', bench: ['THE HONOURABLE SRI JUSTICE A'], title: 'Listed for hearing (For Admission)',
    });
    const writes = { i: s.itemWrites, h: s.hearingWrites };
    await ingest(d, day([item({})], { fetchedAt: '2026-10-19T12:30:00.000Z' }), 'changed', '2026-10-19');
    expect(s.items).toHaveLength(1);
    expect(s.hearings).toHaveLength(1);
    expect({ i: s.itemWrites, h: s.hearingWrites }).toEqual(writes);
    expect(pushes.filter((p) => p.ref.startsWith('changed'))).toEqual([]);
  });

  it('updates the hearing already on the calendar for that date instead of adding one', async () => {
    const manual: HearingRow = { id: 'hx', matter: 'm1', title: 'Arguments on interim relief', due: '2026-10-20 05:00:00.000Z', kind: 'hearing', status: 'open', origin: 'manual', verified_by: 'u1', verified_at: '2026-10-01', court: 'TSHC', court_hall: '', item_no: '', bench: [], note: 'bring the bundle' };
    const extracted: HearingRow = { ...manual, id: 'hy', matter: 'm2', origin: 'extracted', verified_by: '', verified_at: '', court: '', note: '' };
    const { s, store } = memory({ matters: [matter({}), matter({ id: 'm2', case_numbers: ['WP/77/2026'] })], hearings: [manual, extracted] });
    await ingest(deps(store), day([item({ itemNo: '12' }), item({ itemNo: '13', caseNumber: 'WP/77/2026', courtHall: 'COURT NO. 5' })]), 'listed', '2026-10-19');
    expect(s.hearings).toHaveLength(2);
    expect(s.hearings[0]).toMatchObject({ id: 'hx', title: 'Arguments on interim relief', origin: 'manual', verified_by: 'u1', court: 'TSHC', court_hall: 'COURT NO. 3', item_no: '12', note: 'bring the bundle' });
    // A date Nyaya Setu found earlier is now confirmed by the court's own list.
    expect(s.hearings[1]).toMatchObject({ id: 'hy', origin: 'causelist', verified_at: '2026-10-19T12:00:00.000Z', court_hall: 'COURT NO. 5', item_no: '13', court: 'Telangana High Court, COURT NO. 5' });
  });

  it('flags an item missing from a later read of its hall, and its hearing, without deleting them', async () => {
    const { s, store } = memory({ matters: [matter({}), matter({ id: 'm2', team: ['u2'], case_numbers: ['WP/77/2026'] }), matter({ id: 'm3', team: ['u3'], case_numbers: ['WP/88/2026'] })] });
    const d = deps(store);
    await ingest(d, day([item({}), item({ itemNo: '2', caseNumber: 'WP/77/2026' }), item({ itemNo: '1', caseNumber: 'WP/88/2026', courtHall: 'COURT NO. 5' })]), 'listed', '2026-10-19');
    pushes = [];
    // Morning: hall 3 read again without WP/77; hall 5 could not be read this time.
    await ingest(d, day([item({})], { hallsOk: ['COURT NO. 3'], fetchedAt: '2026-10-20T01:35:00.000Z' }), 'changed', '2026-10-20');
    expect(s.items).toHaveLength(3);
    const gone = s.items.find((r) => r.case_number === 'WP/77/2026')!;
    expect(isRemoved(gone)).toBe(true);
    expect(gone.hearing).toMatch(/^Not in the latest list \(read at 07:05 IST\)\. .*Was: To be heard/);
    expect(isRemoved(s.items.find((r) => r.case_number === 'WP/88/2026')!)).toBe(false);
    expect(s.hearings.find((h) => h.matter === 'm2')!.note).toMatch(/^Not in the latest list/);
    expect(s.hearings.find((h) => h.matter === 'm3')!.note).not.toMatch(/^Not in the latest list/);
    expect(pushes).toEqual([{ users: ['u2'], ref: 'changed:TSHC:2026-10-20', title: 'The cause list changed', body: 'Open Today for the new court halls and item numbers', link: '/m/today' }]);
    // Listed again later: the flag clears.
    await ingest(d, day([item({}), item({ itemNo: '2', caseNumber: 'WP/77/2026' })], { hallsOk: ['COURT NO. 3'], fetchedAt: '2026-10-20T02:05:00.000Z' }), 'changed', '2026-10-20');
    expect(isRemoved(s.items.find((r) => r.case_number === 'WP/77/2026')!)).toBe(false);
    expect(s.hearings.find((h) => h.matter === 'm2')!.note).toMatch(/^WP\/77\/2026, DAILY LIST, FOR ADMISSION/);
  });

  it('tells each person how many of their matters are listed, once per date, with no matter text', async () => {
    const { store } = memory({ matters: [matter({ team: ['u1', 'u2'] }), matter({ id: 'm2', team: ['u1'], case_numbers: ['WP/77/2026'] })], people: [{ id: 'u3', causelist_names: ['Shaik Shareef'], confirmed: ['SHAIK SHAREEF'] }] });
    await ingest(deps(store), day([item({}), item({ itemNo: '2', caseNumber: 'WP/77/2026', petAdvocates: [] }), item({ itemNo: '3', caseNumber: 'WP/99/2026' })]), 'listed', '2026-10-19');
    const to = (u: string) => pushes.find((p) => p.users[0] === u);
    expect(to('u1')).toEqual({ users: ['u1'], ref: 'listed:TSHC:2026-10-20', title: 'Your matters are listed tomorrow', body: '2 of your matters are listed tomorrow', link: '/m/today' });
    expect(to('u2')?.body).toBe('1 of your matters is listed tomorrow');
    // u3 is named on WP/1234 (m1, not on its team) and on WP/99 (no matter): the name-only item counts.
    expect(to('u3')?.body).toBe('1 of your matters is listed tomorrow');
    expect(JSON.stringify(pushes)).not.toMatch(/RAVI|Ravi Kumar|STATE/);
  });
});

describe('runCourt and the clock', () => {
  it('records nothing while tomorrow\'s list is not published, then reads it once found', async () => {
    const { s, store } = memory({ matters: [matter({})] });
    const tshc = fakeProvider('TSHC', { dates: ['2026-10-19'], lists: { 3: [item({})] } });
    const d = deps(store, { TSHC: tshc });
    expect(await runCourt(d, 'TSHC', { phase: 'evening' }, ist('2026-10-19', '17:00'))).toBeNull();
    expect(s.runs).toEqual([]);
    (tshc as any).listDates = async () => ['2026-10-20', '2026-10-19'];
    const r = await runCourt(d, 'TSHC', { phase: 'evening' }, ist('2026-10-19', '17:30'));
    expect(r).toMatchObject({ court_code: 'TSHC', date: '2026-10-20', status: 'ok', items: 1, matched: 1 });
    expect(s.runs).toEqual([expect.objectContaining({ court_code: 'TSHC', date: '2026-10-20', status: 'ok', items: 1 })]);
    expect(pushes[0].ref).toBe('listed:TSHC:2026-10-20');
  });

  it('a captcha is recorded as such and nothing is stored', async () => {
    const { s, store } = memory({ matters: [matter({})] });
    const d = deps(store, { TSHC: fakeProvider('TSHC', { dates: ['2026-10-20'], lists: { 3: new BlockedError('captcha') } }), APHC: fakeProvider('APHC', { dates: new BlockedError('blocked') }) });
    const r = await runCourt(d, 'TSHC', { phase: 'evening' }, ist('2026-10-19', '18:00'));
    expect(r).toMatchObject({ status: 'captcha', site: 'https://tshc.example/' });
    const a = await runCourt(d, 'APHC', { phase: 'evening' }, ist('2026-10-19', '18:00'));
    expect(a).toMatchObject({ status: 'captcha', date: '2026-10-19' });
    expect(s.runs.map((x) => x.status)).toEqual(['captcha', 'captcha']);
    expect(s.items).toEqual([]);
  });

  it('the morning refresh of a list read last evening is a change, not a new listing', async () => {
    const { s, store } = memory({ matters: [matter({})] });
    const tshc = fakeProvider('TSHC', { dates: ['2026-10-20'], lists: { 3: [item({})] } });
    const d = deps(store, { TSHC: tshc });
    await runCourt(d, 'TSHC', { phase: 'evening' }, ist('2026-10-19', '17:00'));
    (tshc as any).fetchHall = async (date: string) => ({ items: [item({ date, itemNo: '7' })], sha256: 'sha2', fetchedAt: '2026-10-20T01:30:00.000Z' });
    pushes = [];
    await runCourt(d, 'TSHC', { phase: 'morning' }, ist('2026-10-20', '07:00'));
    expect(pushes.map((p) => p.ref)).toEqual(['changed:TSHC:2026-10-20']);
    expect(s.hearings).toHaveLength(1);
    expect(s.hearings[0].item_no).toBe('7');
  });

  it('the clock reads each court once per window and a restart does not read a found list again', async () => {
    const { s, store } = memory({ matters: [matter({})] });
    const tshc = fakeProvider('TSHC', { dates: ['2026-10-20'], lists: { 3: [item({})] } });
    const aphc = fakeProvider('APHC', { dates: [] });
    const d = deps(store, { TSHC: tshc, APHC: aphc });
    await Promise.all(dueCauselist(ist('2026-10-19', '17:01'), d));
    expect(s.runs.map((r) => `${r.court_code}:${r.status}`)).toEqual(['TSHC:ok']);
    expect(dueCauselist(ist('2026-10-19', '17:40'), d)).toHaveLength(1); // APHC only: TSHC found tonight's list
    resetCauselistClock();
    const before = tshc.calls.length;
    await Promise.all(dueCauselist(ist('2026-10-19', '18:00'), d));
    expect(tshc.calls.length).toBe(before);
    expect(s.runs).toHaveLength(1);
    expect(dueCauselist(ist('2026-10-19', '12:00'), d)).toHaveLength(0);
  });

  it('an evening read with halls missing is kept but not final: the clock reads again, and stops once complete', async () => {
    const { s, store } = memory({ matters: [matter({})] });
    let fail = true;
    const tshc = fakeProvider('TSHC', { dates: ['2026-10-20'], halls: [{ code: '3', name: 'COURT NO. 3' }, { code: '22', name: 'COURT NO. 22' }], lists: { 3: [item({})] } });
    const fetchHall = tshc.fetchHall.bind(tshc);
    tshc.fetchHall = async (date, hall) => { if (hall.code === '22' && fail) { tshc.calls.push('hall:22'); throw new Error('timed out'); } return fetchHall(date, hall); };
    const d = deps(store, { TSHC: tshc, APHC: fakeProvider('APHC', { dates: [] }) });
    await Promise.all(dueCauselist(ist('2026-10-19', '17:01'), d));
    expect(s.runs[0]).toMatchObject({ court_code: 'TSHC', status: 'ok', halls_failed: 1 });
    expect(tshc.calls.filter((c) => c === 'hall:22')).toHaveLength(2); // one more try before giving up on the hall
    expect(s.items).toHaveLength(1); // what was read is stored
    // A restart does not take the partial read as the night's list.
    resetCauselistClock();
    fail = false;
    await Promise.all(dueCauselist(ist('2026-10-19', '17:35'), d));
    expect(s.runs.map((r) => r.halls_failed)).toEqual([1, 0]);
    expect(dueCauselist(ist('2026-10-19', '18:10'), d).length).toBe(1); // APHC only now
  });

  describe('a hall that keeps failing', () => {
    const halls: CourtHall[] = [{ code: '3', name: 'COURT NO. 3' }, { code: '5', name: 'COURT NO. 5' }, { code: '22', name: 'COURT NO. 22' }];
    function setup(failing: () => boolean, matters: MatterLite[] = [matter({})]) {
      const mem = memory({ matters });
      const lists = { 3: [item({})], 5: [], 22: [item({ courtHall: 'COURT NO. 22', itemNo: '4', caseNumber: 'WP/2222/2026' })] };
      const tshc = fakeProvider('TSHC', { dates: ['2026-10-20'], halls, lists });
      const read = tshc.fetchHall.bind(tshc);
      tshc.fetchHall = async (date, hall) => { if (hall.code === '22' && failing()) { tshc.calls.push('hall:22'); throw new Error('timed out'); } return read(date, hall); };
      const d = deps(mem.store, { TSHC: tshc, APHC: fakeProvider('APHC', { dates: [] }) });
      return { ...mem, tshc, d };
    }
    const hallCalls = (calls: string[]) => ({ ok: calls.filter((c) => c === 'hall:3' || c === 'hall:5').length, bad: calls.filter((c) => c === 'hall:22').length });

    it('later passes read only the failed halls and keep the others\' results', async () => {
      let fail = true;
      const { s, tshc, d } = setup(() => fail, [matter({}), matter({ id: 'm2', case_numbers: ['WP/2222/2026'] })]);
      await Promise.all(dueCauselist(ist('2026-10-19', '17:01'), d));
      expect(hallCalls(tshc.calls)).toEqual({ ok: 2, bad: 2 });
      fail = false;
      await Promise.all(dueCauselist(ist('2026-10-19', '17:31'), d));
      expect(hallCalls(tshc.calls)).toEqual({ ok: 2, bad: 3 }); // halls 3 and 5 not asked for again
      expect(s.runs.map((r) => [r.halls_failed, r.items])).toEqual([[1, 1], [0, 2]]); // the second run counts the kept items too
      expect(s.items.map((r) => r.case_number).sort()).toEqual(['WP/1234/2026', 'WP/2222/2026']);
      expect(s.items.every((r) => !isRemoved(r))).toBe(true);
      expect(dueCauselist(ist('2026-10-19', '18:01'), d)).toHaveLength(1); // APHC only: the night's list is in
    });

    it('retries a hall at most 3 times, then the night\'s look ends', async () => {
      const { s, tshc, d } = setup(() => true);
      for (const t of ['17:01', '17:31', '18:01', '18:31']) await Promise.all(dueCauselist(ist('2026-10-19', t), d));
      expect(hallCalls(tshc.calls)).toEqual({ ok: 2, bad: 8 }); // the first read and 3 retries, 2 tries each
      expect(s.runs).toHaveLength(4);
      expect(s.runs.every((r) => r.halls_failed === 1)).toBe(true);
      // Nothing left to try: no fifth pass tonight, for TSHC.
      expect(dueCauselist(ist('2026-10-19', '19:01'), d)).toHaveLength(1);
      await Promise.all(dueCauselist(ist('2026-10-19', '19:31'), d));
      expect(hallCalls(tshc.calls)).toEqual({ ok: 2, bad: 8 });
      expect(s.items.map((r) => r.court_hall)).toEqual(['COURT NO. 3']); // what was read stays
    });

    it('a listing first found in a hall that failed before is "listed", not "changed"', async () => {
      let fail = true;
      const { tshc, d } = setup(() => fail, [matter({ team: ['u1'] }), matter({ id: 'm2', team: ['u2'], case_numbers: ['WP/2222/2026'] })]);
      await Promise.all(dueCauselist(ist('2026-10-19', '17:01'), d));
      expect(pushes.map((p) => [p.users[0], p.ref])).toEqual([['u1', 'listed:TSHC:2026-10-20']]);
      fail = false;
      await Promise.all(dueCauselist(ist('2026-10-19', '17:31'), d));
      expect(pushes.map((p) => [p.users[0], p.ref])).toEqual([['u1', 'listed:TSHC:2026-10-20'], ['u2', 'listed:TSHC:2026-10-20']]);
      expect(pushes[1]).toMatchObject({ title: 'Your matters are listed tomorrow', body: '1 of your matters is listed tomorrow' });
      expect(pushes.some((p) => p.ref.startsWith('changed:'))).toBe(false);
      expect(tshc.calls.filter((c) => c === 'dates')).toHaveLength(2);
    });

    it('a manual refresh reads every hall again', async () => {
      const { tshc, d } = setup(() => false);
      await Promise.all(dueCauselist(ist('2026-10-19', '17:01'), d));
      await refreshCauselists({}, ist('2026-10-19', '17:10'), d);
      expect(hallCalls(tshc.calls)).toEqual({ ok: 4, bad: 2 });
    });
  });

  it('a manual refresh reads both courts and says when a list is not out yet', async () => {
    const { store } = memory({ matters: [matter({})] });
    const d = deps(store, { TSHC: fakeProvider('TSHC', { dates: ['2026-10-20'], lists: { 3: [item({})] } }), APHC: fakeProvider('APHC', { dates: ['2026-10-17'] }) });
    const runs = await refreshCauselists({}, ist('2026-10-19', '19:00'), d);
    expect(runs).toEqual([
      expect.objectContaining({ court_code: 'TSHC', date: '2026-10-20', status: 'ok' }),
      expect.objectContaining({ court_code: 'APHC', status: 'not_published', site: 'https://aphc.example/' }),
    ]);
  });
});
