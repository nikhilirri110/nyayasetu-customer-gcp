import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb';

// Round 2 spec 3 and 4: the advocate's identity, and the answers to "Is this
// you?" and "Is this your case?" on cause-list entries.
const state = vi.hoisted(() => ({ pb: null as any, audits: [] as any[], me: null as any }));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  return {
    ...real,
    adminPb: async () => state.pb,
    audit: async (e: any) => { state.audits.push(e); return {}; },
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    teamMatter: async (user: any, id: string) => {
      const m = state.pb.data.matters.find((x: any) => x.id === id);
      if (!m || m.firm !== user.firm || m.status === 'deleted' || !m.team.includes(user.id) || (m.walled_users || []).includes(user.id)) throw new real.HttpError(404, 'Matter not found');
      return { ...m };
    },
  };
});

import { GET as IDENTITY_GET, POST as IDENTITY } from '@/app/api/os/profile/identity/route';
import { GET as PENDING, POST as CONFIRM } from '@/app/api/os/causelist/confirm/route';
import { causelistNameSuggestions, normaliseIdentity, orderCourts, parseEnrolment } from '@/lib/os/identity';
import { localDate } from '@/lib/os/schedule-time';

const F = 'firm00000000001';
const U1 = 'user00000000001';
const U2 = 'user00000000002';
const U3 = 'user00000000003';
const M1 = 'mttr00000000001';
const M2 = 'mttr00000000002';
const today = localDate(new Date(), 'Asia/Kolkata');
const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);

const post = async (fn: any, body: unknown) => {
  const res = await fn(new Request('http://localhost/api/os/x', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status as number, json: await res.json() as any };
};
const get = async (fn: any) => { const res = await fn(new Request('http://localhost/api/os/x')); return { status: res.status as number, json: await res.json() as any }; };

const item = (id: string, o: Record<string, unknown> = {}) => ({
  id, firm: F, date: `${tomorrow} 00:00:00.000Z`, court_code: 'TSHC', court_hall: 'COURT NO. 3', item_no: '7', case_number: 'WP/1234/2026', bench: ['THE HONOURABLE SRI JUSTICE A'],
  heading: 'DAILY LIST', section: 'FOR ADMISSION', petitioner: 'RAVI KUMAR', respondent: 'THE STATE OF TELANGANA', pet_advocates: ['KOTA RAMA RAO'], res_advocates: ['GP FOR REVENUE'],
  hearing: '', matter: '', users: [], suggest: [{ user: U1, printed: 'KOTA RAMA RAO', score: 0.95 }], confirm_state: {}, fetched_at: '2026-10-19 12:00:00.000Z', removed_at: '', ...o,
});

const country = process.env.COUNTRY_CODE;
beforeEach(() => {
  process.env.COUNTRY_CODE = 'IN';
  state.audits = [];
  state.me = { id: U1, firm: F, name: 'K. Rama Rao', role: 'associate' };
  state.pb = fakePb({
    users: [
      { id: U1, firm: F, name: 'K. Rama Rao', causelist_names: ['K. Rama Rao'], causelist_confirmed: [], causelist_rejected: [] },
      { id: U2, firm: F, name: 'P Sita' },
      { id: U3, firm: 'firm00000000002', name: 'Other' },
    ],
    matters: [
      { id: M1, firm: F, team: [U1], walled_users: [], status: 'active', case_numbers: ['WP/9/2026'], court_code: '' },
      { id: M2, firm: F, team: [U2], walled_users: [], status: 'active', case_numbers: [] },
    ],
    causelist_items: [
      item('item00000000001'),
      item('item00000000002', { case_number: 'WP/55/2026', item_no: '9' }),
      item('item00000000003', { suggest: [{ user: U1, printed: 'K V RAMA RAO', score: 0.75 }], case_number: 'WP/77/2026' }),
      item('item00000000004', { firm: 'firm00000000002' }),
    ],
    deadlines: [],
  });
});

afterEach(() => { if (country === undefined) delete process.env.COUNTRY_CODE; else process.env.COUNTRY_CODE = country; });

describe('identity helpers', () => {
  it('one identity number however it is typed; leading zeros kept', () => {
    expect(normaliseIdentity('ts 1234 2015')).toBe('TS/1234/2015');
    expect(normaliseIdentity('TS-1234-2015')).toBe('TS/1234/2015');
    expect(normaliseIdentity('TS/1234/2015')).toBe('TS/1234/2015');
    expect(normaliseIdentity('ts1234/2015')).toBe('TS/1234/2015');
    expect(normaliseIdentity('AP/01845/2011')).toBe('AP/01845/2011');
    expect(normaliseIdentity('12345')).toBe('12345');
    expect(parseEnrolment('tg 542 2018')).toEqual({ state: 'TG', number: '542', year: '2018' });
    expect(parseEnrolment('542/2018')).toEqual({ state: '', number: '542', year: '2018' });
  });

  it('suggests printed spellings from the profile name', () => {
    expect(causelistNameSuggestions('T Hemanth Kumar')).toEqual(['T Hemanth Kumar', 'Hemanth Kumar T', 'T. Hemanth Kumar', 'T.H. Kumar']);
    expect(causelistNameSuggestions('Hemanth Kumar Tadepalli')).toEqual(['Hemanth Kumar Tadepalli', 'T. Hemanth Kumar', 'Hemanth Kumar T', 'H.K. Tadepalli']);
    expect(causelistNameSuggestions('')).toEqual([]);
  });

  it('orders courts primary first, with one primary', () => {
    const c = orderCourts([{ code: 'APHC', name: 'AP High Court', primary: false }, { code: 'TSHC', name: 'Telangana High Court', primary: true }, { code: 'district', district: 'Guntur', name: 'x', primary: true }]);
    expect(c.map((x) => [x.code, x.primary])).toEqual([['TSHC', true], ['APHC', false], ['district', false]]);
    expect(orderCourts([{ code: 'APHC', name: 'AP', primary: false }])[0].primary).toBe(true);
  });
});

describe('POST /api/os/profile/identity', () => {
  it('saves names, numbers with their normalised form, courts primary first and the portal mobile', async () => {
    const r = await post(IDENTITY, {
      names: ['K. Rama Rao', ' k. rama rao ', 'Kota Rama Rao'],
      advocate_ids: [{ kind: 'enrolment', value: 'ts 1234 2015' }, { kind: 'enrolment', value: 'TS-1234-2015' }, { kind: 'tshc_code', value: '04567' }, { kind: 'other', label: 'Certificate of Practice', value: 'COP/77' }],
      courts: [{ code: 'APHC' }, { code: 'TSHC', primary: true }, { code: 'district', district: 'Guntur' }],
      portal_mobile: '98765 43210',
    });
    expect(r).toEqual({ status: 200, json: { ok: true } });
    const u = state.pb.data.users.find((x: any) => x.id === U1);
    expect(u.causelist_names).toEqual(['K. Rama Rao', 'Kota Rama Rao']);
    expect(u.advocate_ids).toEqual([
      { kind: 'enrolment', value: 'ts 1234 2015', norm: 'TS/1234/2015' },
      { kind: 'tshc_code', value: '04567', norm: '04567' },
      { kind: 'other', label: 'Certificate of Practice', value: 'COP/77', norm: 'COP/77' },
    ]);
    expect(u.courts).toEqual([
      { code: 'TSHC', name: 'Telangana High Court', primary: true },
      { code: 'APHC', name: 'AP High Court', primary: false },
      { code: 'district', district: 'Guntur', name: 'District Court, Guntur', primary: false },
    ]);
    expect(u.portal_mobile).toBe('+919876543210');
    expect(u.enrolment_no).toBe('TS 1234 2015');
    expect(u.identity_prompted_at).toBeTruthy();
    expect(state.audits[0]).toMatchObject({ type: 'user.identity', resourceId: U1 });

    const g = await get(IDENTITY_GET);
    expect(g.json).toMatchObject({ names: ['K. Rama Rao', 'Kota Rama Rao'], portal_mobile: '+919876543210', suggestions: expect.arrayContaining(['K. Rama Rao', 'Rama Rao K']) });
  });

  it('"Later" only records that the advocate was asked', async () => {
    expect(await post(IDENTITY, { action: 'later' })).toEqual({ status: 200, json: { ok: true } });
    const u = state.pb.data.users.find((x: any) => x.id === U1);
    expect(u.identity_prompted_at).toBeTruthy();
    expect(u.causelist_names).toEqual(['K. Rama Rao']);
    expect((await post(IDENTITY, { action: 'never' })).status).toBe(400);
  });

  it('refuses a bad name, number, court, mobile or unknown field', async () => {
    expect((await post(IDENTITY, { names: ['<script>'] })).status).toBe(400);
    expect((await post(IDENTITY, { names: [], advocate_ids: [{ kind: 'enrolment', value: '!!' }] })).status).toBe(400);
    expect((await post(IDENTITY, { names: [], advocate_ids: [{ kind: 'other', value: '12' }] })).status).toBe(400);
    expect((await post(IDENTITY, { names: [], advocate_ids: [{ kind: 'pan', value: '12' }] })).status).toBe(400);
    expect((await post(IDENTITY, { names: [], courts: [{ code: 'district' }] })).status).toBe(400);
    expect((await post(IDENTITY, { names: [], portal_mobile: '12' })).status).toBe(400);
    expect((await post(IDENTITY, { names: [], extra: 1 })).status).toBe(400);
    expect(state.pb.data.users.find((x: any) => x.id === U1).identity_prompted_at).toBeUndefined();
  });
});

describe('cause-list confirmation', () => {
  const items = () => Object.fromEntries(state.pb.data.causelist_items.map((r: any) => [r.id, r]));
  const me = () => state.pb.data.users.find((x: any) => x.id === U1);

  it('lists my pending suggestions only', async () => {
    const r = await get(PENDING);
    expect(r.json.items.map((x: any) => x.id).sort()).toEqual(['item00000000001', 'item00000000002', 'item00000000003']);
    expect(r.json.items[0]).toMatchObject({ printed: expect.any(String), score: expect.any(Number), court_code: 'TSHC', case_number: expect.any(String) });
  });

  it('"Yes, this is me": the printed name is confirmed and every pending entry with it is mine', async () => {
    const r = await post(CONFIRM, { item: 'item00000000001', answer: 'me' });
    expect(r.json).toEqual({ ok: true, items: 2 });
    expect(me().causelist_confirmed).toEqual(['KOTA RAMA RAO']);
    for (const id of ['item00000000001', 'item00000000002']) expect(items()[id]).toMatchObject({ users: [U1], suggest: [], confirm_state: { [U1]: 'me' } });
    // A different printed name is still asked.
    expect(items().item00000000003.suggest).toHaveLength(1);
    expect(state.audits[0]).toMatchObject({ type: 'causelist.confirm', detail: { answer: 'me', printed: 'KOTA RAMA RAO', also: 1 } });
  });

  it('"Not me": saved as rejected and never asked again, for this and every pending entry with it', async () => {
    const r = await post(CONFIRM, { item: 'item00000000002', answer: 'not_me' });
    expect(r.json).toEqual({ ok: true, items: 2 });
    expect(me().causelist_rejected).toEqual(['KOTA RAMA RAO']);
    for (const id of ['item00000000001', 'item00000000002']) expect(items()[id]).toMatchObject({ users: [], suggest: [], confirm_state: { [U1]: 'not_me' } });
    // Nothing left to ask about that name; asking again is refused.
    expect((await get(PENDING)).json.items.map((x: any) => x.id)).toEqual(['item00000000003']);
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'me' })).status).toBe(404);
  });

  it('"This is my case": confirms me and returns what the new-matter form needs', async () => {
    const r = await post(CONFIRM, { item: 'item00000000001', answer: 'my_case' });
    expect(r.json.prefill).toEqual({ name: 'RAVI KUMAR v. THE STATE OF TELANGANA', court_code: 'TSHC', case_numbers: ['WP/1234/2026'], petitioner: 'RAVI KUMAR', respondent: 'THE STATE OF TELANGANA', court_hall: 'COURT NO. 3', item_no: '7', date: tomorrow });
    expect(items().item00000000001.confirm_state).toEqual({ [U1]: 'my_case' });
  });

  it('"Add to a matter": the case number joins the matter, the items link and the hearing is on the matter', async () => {
    const r = await post(CONFIRM, { item: 'item00000000001', answer: 'add_to', matter: M1 });
    expect(r.json).toMatchObject({ ok: true, matter: M1 });
    const m = state.pb.data.matters.find((x: any) => x.id === M1);
    expect(m).toMatchObject({ case_numbers: ['WP/9/2026', 'WP/1234/2026'], court_code: 'TSHC' });
    expect(items().item00000000001).toMatchObject({ matter: M1, users: [U1], confirm_state: { [U1]: 'added' } });
    expect(state.pb.data.deadlines).toHaveLength(1);
    expect(state.pb.data.deadlines[0]).toMatchObject({ matter: M1, kind: 'hearing', status: 'open', origin: 'causelist', due: `${tomorrow} 12:00:00.000Z`, court_hall: 'COURT NO. 3', item_no: '7' });
    // Answering again does not add a second hearing.
    await post(CONFIRM, { item: 'item00000000002', answer: 'me' });
    expect(state.pb.data.deadlines).toHaveLength(1);
  });

  it('refuses entries that are not mine, other firms, a matter I am not on, and bad answers', async () => {
    expect((await post(CONFIRM, { item: 'item00000000004', answer: 'me' })).status).toBe(404);
    expect((await post(CONFIRM, { item: 'nope', answer: 'me' })).status).toBe(404);
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'add_to', matter: M2 })).status).toBe(404);
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'add_to' })).status).toBe(400);
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'maybe' })).status).toBe(400);
    state.me = { id: U2, firm: F, name: 'P Sita', role: 'associate' };
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'not_me' })).status).toBe(404);
    expect(state.audits).toHaveLength(0);
  });

  it('an entry already on a matter cannot be made a new case, and a walled advocate cannot see it', async () => {
    state.pb.data.causelist_items[0].matter = M2;
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'my_case' })).status).toBe(409);
    state.pb.data.matters.find((x: any) => x.id === M2).walled_users = [U1];
    expect((await post(CONFIRM, { item: 'item00000000001', answer: 'me' })).status).toBe(404);
  });
});
