import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb';

// Court portals (spec section 10): the registry as data, which portals a
// matter gets and in what order, the e-filing document rules, the goal Nyaya Setu is
// given per portal and action, and POST /api/os/matters/:id/portal creating a
// matter-scoped browser task.
const state = vi.hoisted(() => ({ pb: null as any, audits: [] as any[], me: null as any, quick: [] as any[], browserOn: true }));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  return {
    ...real,
    adminPb: async () => state.pb,
    audit: async (e: any) => { state.audits.push(e); return {}; },
    requireMatter: async (_req: Request, id: string) => {
      const m = state.pb.data.matters.find((x: any) => x.id === id);
      if (!m || m.firm !== state.me.firm) throw new real.HttpError(404, 'Matter not found');
      if (!m.team.includes(state.me.id)) throw new real.HttpError(403, 'You are not on this matter team');
      return { user: state.me, userPb: null, pb: state.pb, matter: { ...m } };
    },
  };
});
vi.mock('@/lib/os/engine', () => ({ quick: async (op: string, _u: any, body: any) => { state.quick.push([op, body]); return { ok: true }; } }));
vi.mock('@/lib/os/browser-server', async () => {
  const { HttpError } = await import('@/lib/os/server');
  return { assertBrowser: async () => { if (!state.browserOn) throw new HttpError(404, "Nyaya Setu's browser is not available on this site."); } };
});

import { GET, POST } from '@/app/api/os/matters/[id]/portal/route';
import { documentProblems, EFILING_DOCUMENT_RULES, PORTALS, portalById, portalGoal, portalsFor } from '@/lib/os/portals';

const FIRM = 'firm00000000001';
const ADV = 'user00000000001';
const M1 = 'mttr00000000001';
const M2 = 'mttr00000000002';
const M3 = 'mttr00000000003';
const me = { id: ADV, firm: FIRM, name: 'Ravi Kumar', advocate_ids: [{ kind: 'enrolment', value: 'TS/1234/2015' }, { kind: 'tshc_code', value: '12345' }], courts: [{ code: 'TSHC', primary: true }] };

beforeEach(() => {
  state.audits = [];
  state.quick = [];
  state.me = me;
  state.browserOn = true;
  state.pb = fakePb({
    matters: [
      { id: M1, firm: FIRM, name: 'Devi v. State', number: 'M-1', status: 'active', team: [ADV], court_code: 'TSHC', case_numbers: ['WP/1234/2026'], client: 'clnt00000000001' },
      { id: M2, firm: FIRM, name: 'No number yet', status: 'active', team: [ADV], court_code: 'APHC', case_numbers: [] },
      { id: M3, firm: FIRM, name: 'Not mine', status: 'active', team: ['someone'], court_code: 'TSHC', case_numbers: ['WP/9/2026'] },
    ],
    clients: [{ id: 'clnt00000000001', firm: FIRM, name: 'Lakshmi Devi' }],
    sources: [
      { id: 'srce00000000001', matter: M1, file: 'writ_abc.pdf', filename: 'Writ petition.pdf', size: 2_000_000 },
      { id: 'srce00000000002', matter: M1, file: 'big_abc.pdf', filename: 'Annexures.pdf', size: 25 * 1024 * 1024 },
      { id: 'srce00000000003', matter: M1, file: 'notes.docx', filename: 'A very long file name for the affidavit in support.docx', size: 1000 },
      { id: 'srce00000000004', matter: M2, file: 'other.pdf', filename: 'Other.pdf', size: 1000 },
    ],
    browser_tasks: [],
  });
});
afterEach(() => { vi.restoreAllMocks(); });

const post = async (b: Record<string, unknown>, id = M1) => {
  const res = await POST(new Request(`http://localhost/api/os/matters/${id}/portal`, { method: 'POST', body: JSON.stringify(b) }), { params: Promise.resolve({ id }) });
  return { status: res.status, json: await res.json() as any };
};

describe('the registry', () => {
  it('is data with a source and a verified flag on every entry, and no em dash', () => {
    for (const p of PORTALS) {
      expect(p.source, p.id).toBeTruthy();
      expect(['verified', 'unverified'], p.id).toContain(p.verified);
      expect(p.courts.length, p.id).toBeGreaterThan(0);
      for (const u of Object.values(p.urls)) expect(u, p.id).toMatch(/^https:\/\//);
    }
    expect(JSON.stringify(PORTALS)).not.toContain(String.fromCharCode(0x2014));
    expect(new Set(PORTALS.map((p) => p.id)).size).toBe(PORTALS.length);
  });

  it('files every court through eFiling 3.0, with its human steps and irreversible buttons', () => {
    const e = portalById('efiling3')!;
    expect(e.urls.efiling).toBe('https://filing.ecourts.gov.in/pdedev/');
    expect(e.courts).toEqual(['TSHC', 'APHC', 'district_TS', 'district_AP']);
    expect(e.needs).toEqual(expect.arrayContaining(['captcha', 'otp', 'esign', 'payment']));
    expect(e.irreversible!.join(' ')).toMatch(/e-File Case/);
    expect(PORTALS.filter((p) => p.urls.efiling).map((p) => p.id)).toEqual(['efiling3']);
    expect(portalById('aphc_status')!.verified).toBe('unverified');
  });

  it("gives a matter its court's portals, case status first, the advocate's primary court first", () => {
    expect(portalsFor({ court_code: 'TSHC' }).map((p) => p.id)).toEqual(['hcservices', 'tshc_csis', 'efiling3', 'tshc_causelist']);
    expect(portalsFor({ court_code: 'APHC' }).map((p) => p.id)).toEqual(['aphc_status', 'hcservices', 'efiling3', 'aphc_causelist', 'aphc_epay']);
    expect(portalsFor({ court_code: 'other' }).map((p) => p.id)).toEqual(['ecourts_services', 'efiling3', 'ecourts_pay']);
    // Primary TSHC: TSHC's own sites lead the shared ones.
    expect(portalsFor({ court_code: 'TSHC' }, [{ code: 'TSHC', primary: true }]).map((p) => p.id)).toEqual(['hcservices', 'tshc_csis', 'efiling3', 'tshc_causelist']);
    expect(portalsFor({ court_code: 'other' }, [{ code: 'TSHC', primary: true }, { code: 'district' }])[0].id).toBe('ecourts_services');
  });

  it('checks documents against the e-filing rules and says what to fix', () => {
    const e = portalById('efiling3')!;
    expect(documentProblems(e, [{ id: 'a', filename: 'Writ petition.pdf', size: 1000 }])).toEqual([]);
    const p = documentProblems(e, [
      { id: 'b', filename: 'Annexures.pdf', size: 25 * 1024 * 1024 },
      { id: 'c', filename: 'notes.docx', size: 10 },
      { id: 'd', filename: `${'x'.repeat(46)}.pdf`, size: 10 },
      { id: 'e', filename: 'a#b.pdf', size: 10 },
      { id: 'f', filename: '_x.pdf', size: 10 },
    ]);
    expect(p.join('\n')).toMatch(/25 MB is over the 20 MB limit/);
    expect(p.join('\n')).toMatch(/PDF files only/);
    expect(p.join('\n')).toMatch(/50 characters; eFiling 3.0 allows 45/);
    expect(p.join('\n')).toMatch(/characters eFiling 3.0 does not accept \(#\)/);
    expect(p.join('\n')).toMatch(/start with a dot or underscore/);
    expect(EFILING_DOCUMENT_RULES.max_mb).toBe(20);
    expect(documentProblems(portalById('tshc_csis')!, [{ id: 'x', filename: 'whatever.docx' }])).toEqual([]);
  });
});

describe('the goal per portal', () => {
  const m = { name: 'Devi v. State', case_numbers: ['WP/1234/2026'], court_code: 'TSHC', client: 'Lakshmi Devi' };
  it('status: read only, case number filled, CAPTCHA to the lawyer, result recorded as a suggestion', () => {
    for (const p of PORTALS.filter((x) => x.urls.status)) {
      const g = portalGoal(p, 'status', m);
      expect(g, p.id).toContain(p.urls.status!);
      expect(g).toContain('WP/1234/2026');
      expect(g).toMatch(/Read only/);
      expect(g).toMatch(/never try to read or solve it/);
      expect(g).toMatch(/record_case_status/);
      expect(g).not.toContain(String.fromCharCode(0x2014));
    }
  });
  it('file: the picked documents only, the lawyer for every human step, acknowledgements, the filing number', () => {
    const g = portalGoal(portalById('efiling3')!, 'file', m, { advocate: { name: 'Ravi', enrolment: 'TS/1234/2015' }, documents: [{ id: 'srce00000000001', name: 'Writ petition.pdf' }] });
    expect(g).toContain('https://filing.ecourts.gov.in/pdedev/');
    expect(g).toContain('- srce00000000001: Writ petition.pdf');
    expect(g).toMatch(/acknowledges exactly what will be sent/);
    expect(g).toMatch(/record_filing_number/);
    expect(g).toMatch(/originals within 7 working days/);
    expect(g).toContain('enrolment TS/1234/2015');
    expect(portalGoal(portalById('efiling3')!, 'file', m)).toMatch(/do not attach any/);
  });
});

describe('POST /api/os/matters/:id/portal', () => {
  it('starts a read-only status check in the matter browser', async () => {
    const r = await post({ portal: 'tshc_csis', action: 'status' });
    expect(r.status).toBe(200);
    const t = state.pb.data.browser_tasks[0];
    expect(r.json.browser_task).toBe(t.id);
    expect(t).toMatchObject({ firm: FIRM, user: ADV, matter: M1, status: 'queued', start_url: 'https://csis.tshc.gov.in/', portal: { id: 'tshc_csis', action: 'status', documents: [] } });
    expect(t.goal).toContain('WP/1234/2026');
    expect(state.quick).toEqual([['browse', { task: t.id }]]);
    expect(state.audits[0]).toMatchObject({ type: 'browser.task_started', matter: M1 });
  });

  it('starts e-filing with the picked documents', async () => {
    const r = await post({ portal: 'efiling3', action: 'file', documents: ['srce00000000001'] });
    expect(r.status).toBe(200);
    const t = state.pb.data.browser_tasks[0];
    expect(t.start_url).toBe('https://filing.ecourts.gov.in/pdedev/');
    expect(t.portal).toEqual({ id: 'efiling3', action: 'file', documents: ['srce00000000001'] });
    expect(t.goal).toContain('Lakshmi Devi');
    expect(t.goal).toContain('TS/1234/2015');
  });

  it('tells the advocate what is wrong with the documents before anything starts', async () => {
    const r = await post({ portal: 'efiling3', action: 'file', documents: ['srce00000000002', 'srce00000000003'] });
    expect(r.status).toBe(422);
    expect(r.json.problems.length).toBeGreaterThanOrEqual(3);
    expect(state.pb.data.browser_tasks).toHaveLength(0);
    expect((await post({ portal: 'efiling3', action: 'file', documents: ['srce00000000004'] })).status).toBe(400);
  });

  it('refuses a portal of another court, an action the portal lacks, a status check without a case number, a busy browser', async () => {
    expect((await post({ portal: 'aphc_status', action: 'status' })).status).toBe(400);
    expect((await post({ portal: 'tshc_csis', action: 'file' })).status).toBe(400);
    expect((await post({ portal: 'efiling3', action: 'status' })).status).toBe(400);
    expect((await post({ portal: 'aphc_status', action: 'status' }, M2)).status).toBe(400);
    expect((await post({ portal: 'nope', action: 'status' })).status).toBe(400);
    await post({ portal: 'tshc_csis', action: 'status' });
    expect((await post({ portal: 'hcservices', action: 'status' })).status).toBe(409);
  });

  it('needs the matter team and Nyaya Setu\'s browser on this site', async () => {
    expect((await post({ portal: 'tshc_csis', action: 'status' }, M3)).status).toBe(403);
    state.browserOn = false;
    expect((await post({ portal: 'tshc_csis', action: 'status' })).status).toBe(404);
  });

  it('GET lists the portals for the matter', async () => {
    const res = await GET(new Request(`http://localhost/api/os/matters/${M2}/portal`), { params: Promise.resolve({ id: M2 }) });
    const j = await res.json() as any;
    expect(j.portals.map((p: any) => p.id)).toContain('aphc_epay');
  });
});
