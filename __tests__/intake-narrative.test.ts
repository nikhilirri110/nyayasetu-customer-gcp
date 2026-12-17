import { beforeEach, describe, expect, it, vi } from 'vitest';

// "Tell Nyaya Setu about it": the advocate's own account prefills the new-matter form
// in one go and says whether it is a matter they already have. And the
// new-matter route takes the India fields (court, case numbers, client phone
// and language) the prefilled form sends.
const state = vi.hoisted(() => ({
  me: { id: 'u1', firm: 'f1', name: 'Asha Rao', role: 'partner', timezone: 'Asia/Kolkata' } as any,
  quick: [] as any[],
  rows: {} as Record<string, any[]>,
  audits: [] as any[],
}));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const col = (name: string) => {
    const rows = (state.rows[name] ||= []);
    return {
      getFullList: async () => rows.map((r) => ({ ...r })),
      getOne: async (id: string) => ({ ...(rows.find((r) => r.id === id) || { id, name: 'Hale & Rao' }) }),
      create: async (v: any) => { const r = { id: `${name}-${rows.length + 1}`, ...v }; rows.push(r); return r; },
      update: async (id: string, v: any) => Object.assign(rows.find((r) => r.id === id), v),
    };
  };
  const pb = { collection: col, filter: (_s: string, p: any) => JSON.stringify(p) };
  return {
    ...real,
    requireUser: async () => ({ user: state.me, userPb: pb, token: null }),
    adminPb: async () => pb,
    audit: async (e: any) => { state.audits.push(e); return {}; },
    assertFirmRecords: async () => {},
    teamMatter: async (_u: any, id: string) => { if (id !== 'm1') throw new real.HttpError(404, 'Matter not found'); return { id: 'm1' }; },
  };
});
vi.mock('@/lib/os/engine', () => ({
  quick: async (op: string, _user: any, payload: any) => {
    state.quick.push({ op, payload });
    return { fields: [{ field: 'client_name', value: 'Ravi Kumar', quote: 'Ravi Kumar came in' }], court_code: 'TSHC', case_numbers: ['WP/1234/2026'], client_phone: '+919849012345', match: { matter: 'm1', score: 0.91, reasons: ['Same case number WP/1234/2026'] }, candidates: [] };
  },
}));

import { POST as NARRATIVE } from '@/app/api/os/intake/narrative/route';
import { POST as OPEN } from '@/app/api/os/matters/route';

const narrative = async (b: unknown) => {
  const res = await NARRATIVE(new Request('http://x/api/os/intake/narrative', { method: 'POST', body: JSON.stringify(b) }));
  return { status: res.status, body: await res.json() as any };
};

beforeEach(() => {
  // The India site: Indian numbers (one phone rule per site, lib/os/phone/numbers.ts).
  process.env.COUNTRY_CODE = 'IN';
  state.me = { id: 'u1', firm: 'f1', name: 'Asha Rao', role: 'partner', timezone: 'Asia/Kolkata' };
  state.quick = [];
  state.audits = [];
  state.rows = { clients: [{ id: 'cl1', firm: 'f1', name: 'Ravi Kumar', ai_policy: {} }], users: [{ id: 'u1', firm: 'f1', name: 'Asha Rao', role: 'partner' }], playbooks: [], matters: [] };
});

describe('POST /api/os/intake/narrative', () => {
  it('sends the account with the firm options and returns the prefill and the match', async () => {
    const r = await narrative({ text: 'Ravi Kumar came in about W.P. No. 1234 of 2026 against the Revenue Department in the Telangana High Court.' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ court_code: 'TSHC', case_numbers: ['WP/1234/2026'], match: { matter: 'm1', score: 0.91 } });
    expect(state.quick[0].op).toBe('narrative');
    expect(state.quick[0].payload).toMatchObject({ text: expect.stringMatching(/^Ravi Kumar/), firm_name: 'Hale & Rao', options: { clients: ['Ravi Kumar'], people: [{ name: 'Asha Rao', role: 'partner' }] } });
    expect(state.quick[0].payload.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(state.audits[0]).toMatchObject({ type: 'intake.narrative', detail: { match: 'm1', score: 0.91 } });
  });

  it('refuses too little text, a matter the lawyer is not on, and paralegals', async () => {
    expect((await narrative({ text: 'hi' })).status).toBe(400);
    expect((await narrative({ text: 'A long enough account of the matter.', matter: 'm9' })).status).toBe(404);
    state.me = { ...state.me, role: 'paralegal' };
    expect((await narrative({ text: 'A long enough account of the matter.' })).status).toBe(403);
    expect(state.quick).toHaveLength(0);
  });
});

describe('POST /api/os/matters with the India fields', () => {
  it('stores the court and normalised case numbers on the matter, the phone and language on the new client', async () => {
    const res = await OPEN(new Request('http://x/api/os/matters', { method: 'POST', body: JSON.stringify({
      client_name: 'Lakshmi Devi', name: 'Lakshmi Devi v. GHMC', number: 'LIT-30', practice: 'Litigation',
      court_code: 'APHC', case_numbers: ['W.P. No. 77 of 2026', 'nonsense'], client_phone: '98490 11111', client_language: 'te',
    }) }));
    expect(res.status).toBe(200);
    const m = state.rows.matters[0];
    expect(m).toMatchObject({ court_code: 'APHC', case_numbers: ['WP/77/2026'], status: 'active' });
    expect(state.rows.clients[1]).toMatchObject({ name: 'Lakshmi Devi', phone: '+919849011111', language: 'te' });
  });

  it('fills an existing client\'s missing phone, and refuses a bad number', async () => {
    const ok = await OPEN(new Request('http://x', { method: 'POST', body: JSON.stringify({ client_id: 'cl1', name: 'Ravi Kumar v. State', number: 'L-1', client_phone: '+91 98480 22222' }) }));
    expect(ok.status).toBe(200);
    expect(state.rows.clients[0].phone).toBe('+919848022222');
    expect(state.rows.matters[0].court_code).toBeUndefined();
    const bad = await OPEN(new Request('http://x', { method: 'POST', body: JSON.stringify({ client_id: 'cl1', name: 'Ravi Kumar v. State', number: 'L-2', client_phone: '12' }) }));
    expect(bad.status).toBe(400);
    // A US number is not a client number on the India site.
    const us = await OPEN(new Request('http://x', { method: 'POST', body: JSON.stringify({ client_id: 'cl1', name: 'Ravi Kumar v. State', number: 'L-3', client_phone: '+1 206 555 0100' }) }));
    expect(us.status).toBe(400);
  });

  it('on the US site a ten digit US number is a phone number', async () => {
    process.env.COUNTRY_CODE = 'US';
    try {
      const ok = await OPEN(new Request('http://x', { method: 'POST', body: JSON.stringify({ client_id: 'cl1', name: 'Ravi Kumar v. State', number: 'L-4', client_phone: '(206) 555-0100' }) }));
      expect(ok.status).toBe(200);
      expect(state.rows.clients[0].phone).toBe('+12065550100');
    } finally { process.env.COUNTRY_CODE = 'IN'; }
  });
});
