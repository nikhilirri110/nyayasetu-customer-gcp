import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Cause lists in the app: the normaliser and name matcher agree with the
// engine's, and the three routes (profile names, matter case numbers, refresh)
// validate, scope and audit.
const state = vi.hoisted(() => ({
  me: { id: 'u1', firm: 'f1', name: 'Ada Advocate' } as any,
  users: {} as Record<string, any>,
  matters: {} as Record<string, any>,
  firms: {} as Record<string, any>,
  audits: [] as any[],
  quick: [] as any[],
}));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const table = (name: string): Record<string, any> => (state as any)[name] || {};
  const col = (name: string) => ({
    getOne: async (id: string) => { const r = table(name)[id]; if (!r) throw Object.assign(new Error('missing'), { status: 404 }); return { ...r }; },
    update: async (id: string, v: any) => { table(name)[id] = { ...table(name)[id], ...v }; return table(name)[id]; },
    getList: async (_p: number, _n: number, o: { filter: string }) => ({ items: name === 'causelist_runs' && JSON.parse(o.filter).c === 'TSHC' ? [{ court_code: 'TSHC', date: '2026-10-20 00:00:00.000Z', status: 'captcha', items: 0, error: 'captcha', fetched_at: '2026-10-19 12:00:00.000Z' }] : [] }),
  });
  return {
    ...real,
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    adminPb: async () => ({ collection: col, filter: (_s: string, p: any) => JSON.stringify(p) }),
    audit: async (e: any) => { state.audits.push(e); return {}; },
    teamMatter: async (user: any, id: string) => {
      const m = state.matters[id];
      if (!m || m.firm !== user.firm || !m.team.includes(user.id)) throw new real.HttpError(404, 'Matter not found');
      return m;
    },
  };
});
vi.mock('@/lib/os/engine', () => ({
  quick: async (op: string, _u: any, payload: any) => { state.quick.push({ op, payload }); return { runs: [{ court_code: 'TSHC', date: '2026-10-20', status: 'ok', items: 412, error: '', site: 'https://causelist.tshc.gov.in/', matched: 2 }] }; },
}));

import * as app from '@/lib/os/causelist';
import * as engine from '../engine/src/causelist/normalise';
import { dateUnconfirmed, hallAndItem } from '@/lib/os/calendar';
import { POST as FIRM_NAMES } from '@/app/api/os/firm/causelist/route';
import { POST as PROFILE } from '@/app/api/os/profile/causelist/route';
import { POST as CASES } from '@/app/api/os/matters/[id]/case-numbers/route';
import { GET as RUNS, POST as REFRESH } from '@/app/api/os/causelist/refresh/route';

const call = async (fn: any, body: unknown, id?: string) => {
  const res = await fn(new Request('http://localhost/api/os/x', { method: 'POST', body: JSON.stringify(body) }), id ? { params: Promise.resolve({ id }) } : undefined);
  return { status: res.status as number, json: await res.json() as any };
};

const country = process.env.COUNTRY_CODE;
beforeEach(() => {
  state.me = { id: 'u1', firm: 'f1', name: 'Ada Advocate' };
  state.users = { u1: { id: 'u1', firm: 'f1' } };
  state.matters = { m1: { id: 'm1', firm: 'f1', team: ['u1'] }, m2: { id: 'm2', firm: 'f1', team: ['u9'] } };
  state.firms = { f1: { id: 'f1', settings: {} } };
  state.audits = [];
  state.quick = [];
  process.env.COUNTRY_CODE = 'IN';
});
afterEach(() => { if (country === undefined) delete process.env.COUNTRY_CODE; else process.env.COUNTRY_CODE = country; });

describe('one normaliser and name matcher for the app and the engine', () => {
  const numbers = ['W.P.No.1234 of 2026', 'WP 1234/2026', 'WP(PIL)/3/2026', 'Crl.P. No. 17266 of 2026', 'WP 1234/26', 'IA 1/2026(Stay)', '1234/2026', 'W.A.No.4 OF 2026', 'WP-01234-2026', ''];
  it.each(numbers)('case number %s', (n) => expect(app.normaliseCaseNumber(n)).toBe(engine.normaliseCaseNumber(n)));
  const pairs: [string, string][] = [['K. Rama Rao', 'K RAMA RAO'], ['K. Rama Rao', 'KOTA RAMA RAO'], ['K. Rama Rao', 'P RAMA RAO'], ['M. Krishna Rao', 'KRISHNA RAO M'], ['Sri KV Rao', 'K.V. RAO'], ['Rama Rao', 'RAMA RAO K']];
  it.each(pairs)('%s vs %s', (a, b) => expect(app.sameAdvocate(a, b)).toBe(engine.sameAdvocate(a, b)));
  it('the removed-item marker is the engine\'s', async () => {
    const wf = await import('../engine/src/workflow/causelist');
    expect(app.REMOVED_PREFIX).toBe(wf.REMOVED_PREFIX);
  });
});

describe('display helpers', () => {
  it('cause-list hearings are confirmed; found dates are not', () => {
    expect(dateUnconfirmed({ origin: 'causelist' })).toBe(false);
    expect(dateUnconfirmed({ origin: 'extracted' })).toBe(true);
    expect(dateUnconfirmed({ origin: 'extracted', verified_by: 'u1' })).toBe(false);
    expect(hallAndItem({ court_hall: 'COURT NO. 3', item_no: '12' })).toBe('Court 3, item 12');
    expect(app.benchLabel(['THE HONOURABLE SRI JUSTICE J SREENIVAS RAO', 'THE HONOURABLE SMT JUSTICE KIRANMAYEE MANDAVA'])).toBe('Justice J Sreenivas Rao and Justice Kiranmayee Mandava');
    expect(app.dayLabel('2026-10-20 00:00:00.000Z', '2026-10-19')).toBe('Tomorrow');
  });
});

describe('POST /api/os/profile/causelist', () => {
  it('saves the spellings once each and the enrolment number in capitals', async () => {
    const r = await call(PROFILE, { names: ['K. Rama Rao', ' k. rama rao ', 'Kota Rama Rao', ''], enrolment_no: 'ts/1234/2015' });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ names: ['K. Rama Rao', 'Kota Rama Rao'], enrolment_no: 'TS/1234/2015' });
    expect(state.users.u1).toMatchObject({ causelist_names: ['K. Rama Rao', 'Kota Rama Rao'], enrolment_no: 'TS/1234/2015' });
    expect(state.audits[0]).toMatchObject({ type: 'user.causelist_names', firm: 'f1' });
  });

  it('refuses something that is not a name, or a bad enrolment number', async () => {
    expect((await call(PROFILE, { names: ['K R'] })).status).toBe(400);
    expect((await call(PROFILE, { names: ['<script>'] })).status).toBe(400);
    expect((await call(PROFILE, { names: [], enrolment_no: '!!' })).status).toBe(400);
    expect((await call(PROFILE, { names: [], extra: 1 })).status).toBe(400);
    expect(state.users.u1.causelist_names).toBeUndefined();
  });
});

describe('POST /api/os/firm/causelist', () => {
  it('lets an administrator save the firm names, once each, and audits it', async () => {
    state.me = { id: 'a1', firm: 'f1', name: 'Admin', role: 'admin' };
    state.firms.f1 = { id: 'f1' };
    const r = await call(FIRM_NAMES, { names: ['S. Ganesh Rao', ' s. ganesh rao ', 'Kota Rama Rao', ''] });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ names: ['S. Ganesh Rao', 'Kota Rama Rao'] });
    expect(state.firms.f1.causelist_names).toEqual(['S. Ganesh Rao', 'Kota Rama Rao']);
    expect(state.audits.at(-1)).toMatchObject({ type: 'firm.causelist_names', firm: 'f1', resourceType: 'firm' });
  });

  it('refuses partners, associates, bad names and unknown fields', async () => {
    state.firms.f1 = { id: 'f1' };
    for (const role of ['partner', 'associate']) {
      state.me = { id: 'p1', firm: 'f1', name: 'P', role };
      expect((await call(FIRM_NAMES, { names: ['S. Ganesh Rao'] })).status).toBe(403);
    }
    state.me = { id: 'a1', firm: 'f1', name: 'Admin', role: 'admin' };
    expect((await call(FIRM_NAMES, { names: ['<script>'] })).status).toBe(400);
    expect((await call(FIRM_NAMES, { names: [], extra: 1 })).status).toBe(400);
    expect(state.firms.f1.causelist_names).toBeUndefined();
  });
});

describe('POST /api/os/matters/:id/case-numbers', () => {
  it('stores normalised numbers for a matter on the caller\'s team', async () => {
    const r = await call(CASES, { court_code: 'TSHC', case_numbers: ['W.P.No.1234 of 2026', 'WP/1234/2026', 'CRL.P 77 of 2026'] }, 'm1');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ court_code: 'TSHC', case_numbers: ['WP/1234/2026', 'CRLP/77/2026'] });
    expect(state.matters.m1).toMatchObject({ court_code: 'TSHC', case_numbers: ['WP/1234/2026', 'CRLP/77/2026'] });
    expect(state.audits[0]).toMatchObject({ type: 'matter.case_numbers', matter: 'm1' });
  });

  it('refuses an unreadable number and a matter the caller is not on', async () => {
    const bad = await call(CASES, { court_code: 'TSHC', case_numbers: ['the writ'] }, 'm1');
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatch(/not a case number/);
    expect((await call(CASES, { court_code: 'APHC', case_numbers: [] }, 'm2')).status).toBe(404);
    expect((await call(CASES, { court_code: 'XX', case_numbers: [] }, 'm1')).status).toBe(400);
  });
});

describe('/api/os/causelist/refresh', () => {
  it('reads the lists through the engine and does not repeat a read within two minutes', async () => {
    const a = await call(REFRESH, { date: new Date(Date.now() + 86400_000).toISOString().slice(0, 10) });
    expect(a.status).toBe(200);
    expect(a.json.runs[0]).toMatchObject({ court_code: 'TSHC', status: 'ok', matched: 2 });
    expect(state.quick).toHaveLength(1);
    expect(state.quick[0].op).toBe('causelist_refresh');
    expect(state.audits[0]).toMatchObject({ type: 'causelist.refresh' });
    const b = await call(REFRESH, { date: new Date(Date.now() + 86400_000).toISOString().slice(0, 10) });
    expect(b.json.repeated).toBe(true);
    expect(state.quick).toHaveLength(1);
    expect((await call(REFRESH, { date: '2020-01-01' })).status).toBe(400);
  });

  it('one read per firm every ten minutes, whatever date is asked', async () => {
    state.me = { id: 'u9', firm: 'f9', name: 'Other Firm Advocate' };
    const before = state.quick.length;
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 60 * 60_000);
      expect((await call(REFRESH, {})).status).toBe(200);
      expect(state.quick.length).toBe(before + 1);
      const again = await call(REFRESH, { date: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10) });
      expect(again.json).toMatchObject({ repeated: true, next_at: expect.any(String) });
      expect(state.quick.length).toBe(before + 1);
      vi.setSystemTime(Date.now() + 11 * 60_000);
      await call(REFRESH, {});
      expect(state.quick.length).toBe(before + 2);
    } finally { vi.useRealTimers(); }
  });

  it('shows the latest run per court, with the court pages for a captcha', async () => {
    const res = await RUNS(new Request('http://localhost/api/os/causelist/refresh'));
    const j = await res.json();
    expect(j.runs).toEqual([expect.objectContaining({ court_code: 'TSHC', status: 'captcha', date: '2026-10-20' })]);
    expect(j.courts.map((c: any) => c.site)).toEqual(['https://causelist.tshc.gov.in/', 'https://aphc.gov.in/Hcdbs/search.action']);
  });

  it('is off on the US site unless the firm turned cause lists on', async () => {
    process.env.COUNTRY_CODE = 'US';
    expect((await RUNS(new Request('http://localhost/x'))).status).toBe(404);
    state.firms.f1.settings = { causelist: true };
    expect((await RUNS(new Request('http://localhost/x'))).status).toBe(200);
  });
});
