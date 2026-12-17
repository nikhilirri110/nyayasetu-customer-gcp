import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb';

// Closing a case (round 2, WS2): the result, the certified copy, confirming
// Nyaya Setu's dates, the client's instruction behind an acknowledgement, the
// follow-ups, and the journey events each step writes. In-memory database.
const state = vi.hoisted(() => ({ pb: null as any, audits: [] as any[], me: null as any }));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const teamMatter = async (user: any, id: string) => {
    const m = state.pb.data.matters.find((x: any) => x.id === id);
    if (!m || m.firm !== user.firm || m.status === 'deleted' || !m.team.includes(user.id)) throw new real.HttpError(404, 'Matter not found');
    return { ...m };
  };
  return {
    ...real,
    adminPb: async () => state.pb,
    audit: async (e: any) => { state.audits.push(e); return {}; },
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    teamMatter,
    requireMatter: async (_req: Request, id: string) => {
      const m = state.pb.data.matters.find((x: any) => x.id === id);
      if (!m || m.firm !== state.me.firm) throw new real.HttpError(404, 'Matter not found');
      if (!m.team.includes(state.me.id)) throw new real.HttpError(403, 'You are not on this matter team');
      return { user: state.me, userPb: null, pb: state.pb, matter: { ...m } };
    },
  };
});

import { GET as OUTCOME_GET, POST as OUTCOME } from '@/app/api/os/matters/[id]/outcome/route';
import { POST as COPY } from '@/app/api/os/matters/[id]/certified-copy/route';
import { POST as CONFIRM } from '@/app/api/os/matters/[id]/deadlines/[did]/route';
import { POST as INSTRUCT } from '@/app/api/os/matters/[id]/client-instruction/route';
import { POST as FOLLOW } from '@/app/api/os/matters/[id]/followups/route';
import { POST as ACKS } from '@/app/api/os/acks/route';
import { ACK_TEXT, ackPayloadHash, requireAck } from '@/lib/os/acks';
import { resetMatterEvents } from '@/lib/os/closing';

const FIRM = 'firm00000000001';
const ADV = 'user00000000001';
const OUT = 'user00000000002';
const M1 = 'mttr00000000001';
const M2 = 'mttr00000000002';
const advocate = { id: ADV, firm: FIRM, name: 'Ravi Kumar', role: 'associate', timezone: 'Asia/Kolkata' };
const outsider = { id: OUT, firm: FIRM, name: 'Anil Rao', role: 'associate', timezone: 'Asia/Kolkata' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-20T10:00:00+05:30'));
  resetMatterEvents();
  state.audits = [];
  state.me = advocate;
  state.pb = fakePb({
    matters: [
      { id: M1, firm: FIRM, name: 'Devi v. State of Telangana', status: 'active', team: [ADV], walled_users: [], court_code: 'TSHC', case_numbers: ['WP/1234/2026'], matter_type: 'writ' },
      { id: M2, firm: FIRM, name: 'Other matter', status: 'active', team: [ADV, OUT], walled_users: [], court_code: 'other', case_numbers: ['OS/5/2024'] },
    ],
    sources: [{ id: 'srce00000000001', matter: M1, title: 'Order' }, { id: 'srce00000000002', matter: M2, title: 'Other order' }],
    deadlines: [], acknowledgements: [], matter_events: [], browser_tasks: [],
  });
});
afterEach(() => { vi.useRealTimers(); });

const call = async (fn: any, url: string, body: unknown, params: Record<string, string>) => {
  const res = await fn(new Request(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, json: await res.json() as any };
};
const outcome = (b: Record<string, unknown>, id = M1) => call(OUTCOME, `/api/os/matters/${id}/outcome`, b, { id });
const copy = (b: Record<string, unknown>, id = M1) => call(COPY, `/api/os/matters/${id}/certified-copy`, b, { id });
const confirm = (did: string, b: Record<string, unknown> = { action: 'confirm' }, id = M1) => call(CONFIRM, `/api/os/matters/${id}/deadlines/${did}`, b, { id, did });
const instruct = (b: Record<string, unknown>, id = M1) => call(INSTRUCT, `/api/os/matters/${id}/client-instruction`, b, { id });
const follow = (b: Record<string, unknown>, id = M1) => call(FOLLOW, `/api/os/matters/${id}/followups`, b, { id });
const acks = async (b: Record<string, unknown>) => { const res = await ACKS(new Request('http://localhost/api/os/acks', { method: 'POST', body: JSON.stringify(b), headers: { 'user-agent': 'test-phone' } })); return { status: res.status, json: await res.json() as any }; };
const lost = () => outcome({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05', court: 'Telangana High Court', bench: 'Justice A' });
const deadlines = () => state.pb.data.deadlines;
const events = () => state.pb.data.matter_events;
const matter = (id = M1) => state.pb.data.matters.find((m: any) => m.id === id);

describe('recording the result', () => {
  it('a loss lists the remedies, creates unconfirmed deadlines and writes the journey', async () => {
    const r = await lost();
    expect(r.status).toBe(200);
    expect(r.json.remedies.map((x: any) => x.rule).sort()).toEqual(['review', 'writ_appeal']);
    expect(r.json.remedies[0].label).toBe("Nyaya Setu's calculation, check before relying on it");
    expect(deadlines()).toHaveLength(2);
    for (const d of deadlines()) {
      expect(d).toMatchObject({ matter: M1, origin: 'closing', confirmed: false, status: 'open', kind: 'filing', created_by_lisa: true });
      expect(d.due).toBe('2026-11-04T12:00:00.000Z');
      expect(d.due_text).toMatch(/^Safe date 4 Nov 2026; outer date: add/);
    }
    expect(matter().outcome).toMatchObject({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05', recorded_by: ADV });
    expect(events().find((e: any) => e.kind === 'judgment')).toMatchObject({ status: 'confirmed', source: 'lawyer', title: 'Dismissed: lost', actor: ADV });
    expect(events().filter((e: any) => e.kind === 'deadline_set' && e.status === 'suggested')).toHaveLength(2);
    expect(state.audits.some((a) => a.type === 'matter.outcome')).toBe(true);
  });

  it('a win offers follow-ups and no remedies', async () => {
    const r = await outcome({ disposal: 'allowed', result: 'won', decided_on: '2026-10-05' });
    expect(r.json.remedies).toEqual([]);
    expect(r.json.followups.map((f: any) => f.kind).sort()).toEqual(['caveat', 'compliance', 'contempt', 'originals']);
    expect(deadlines()).toHaveLength(0);
  });

  it('changing the result waives unconfirmed remedy deadlines but keeps confirmed ones', async () => {
    await lost();
    const wa = deadlines().find((d: any) => d.rule === 'writ_appeal');
    await confirm(wa.id);
    await outcome({ disposal: 'allowed', result: 'won', decided_on: '2026-10-05' });
    expect(deadlines().find((d: any) => d.rule === 'review').status).toBe('waived');
    expect(deadlines().find((d: any) => d.rule === 'writ_appeal').status).toBe('open');
  });

  it('refuses a future date, a judgment from another matter, and people off the team', async () => {
    expect((await outcome({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-25' })).status).toBe(400);
    expect((await outcome({ disposal: 'dismissed', result: 'lost', decided_on: 'soon' })).status).toBe(400);
    expect((await outcome({ disposal: 'struck_off', result: 'lost', decided_on: '2026-10-05' })).status).toBe(400);
    expect((await outcome({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05', judgment_source: 'srce00000000002' })).status).toBe(400);
    expect((await outcome({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05', judgment_source: 'srce00000000001' })).status).toBe(200);
    state.me = outsider;
    expect((await outcome({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05' })).status).toBe(403);
  });

  it('still records the result when the journey collection is not there yet', async () => {
    const real = state.pb.collection;
    state.pb.collection = (n: string) => n === 'matter_events' ? { getList: async () => { throw Object.assign(new Error("Missing collection context."), { status: 404 }); }, create: async () => { throw Object.assign(new Error('missing'), { status: 404 }); } } : real(n);
    const r = await lost();
    expect(r.status).toBe(200);
    expect(deadlines()).toHaveLength(2);
  });

  it('GET returns the stored state and fresh remedies', async () => {
    await lost();
    const res = await OUTCOME_GET(new Request(`http://localhost/api/os/matters/${M1}/outcome`), { params: Promise.resolve({ id: M1 }) });
    const j = await res.json() as any;
    expect(j.outcome.disposal).toBe('dismissed');
    expect(j.remedies).toHaveLength(2);
    expect(j.deadlines).toHaveLength(2);
    expect(j.rules_version).toBeTruthy();
  });
});

describe('certified copy', () => {
  it('recomputes the outer date from the copy time', async () => {
    await lost();
    const r = await copy({ applied_on: '2026-10-06', ready_on: '2026-10-20' });
    expect(r.status).toBe(200);
    expect(r.json.remedies.find((x: any) => x.rule === 'writ_appeal').outer_date).toBe('2026-11-18');
    expect(deadlines().find((d: any) => d.rule === 'writ_appeal').due_text).toBe('Safe date 4 Nov 2026; outer date 18 Nov 2026 (14 days of copy time excluded)');
    expect(deadlines().find((d: any) => d.rule === 'writ_appeal').due).toBe('2026-11-04T12:00:00.000Z');
    expect(events().filter((e: any) => e.data?.certified_copy)).toHaveLength(2);
  });

  it('refuses dates out of order', async () => {
    await lost();
    expect((await copy({ applied_on: '2026-10-10', ready_on: '2026-10-08' })).status).toBe(400);
    expect((await copy({ applied_on: '2026-10-01' })).status).toBe(400);
    expect((await copy({ applied_on: 'x' })).status).toBe(400);
  });
});

describe("confirming Nyaya Setu's dates", () => {
  it('marks the deadline confirmed and the journey event confirmed', async () => {
    await lost();
    const d = deadlines()[0];
    const r = await confirm(d.id);
    expect(r.status).toBe(200);
    expect(deadlines()[0]).toMatchObject({ confirmed: true, verified_by: ADV });
    expect(deadlines()[0].verified_at).toBeTruthy();
    const ev = events().find((e: any) => e.dedupe === `deadline:${d.id}`);
    expect(ev.status).toBe('confirmed');
    expect(events().filter((e: any) => e.dedupe === `deadline:${d.id}`)).toHaveLength(1);
  });

  it('takes the advocate\'s own date, and refuses a deadline of another matter', async () => {
    await lost();
    const d = deadlines()[0];
    await confirm(d.id, { action: 'confirm', due: '2026-11-03' });
    expect(deadlines()[0].due).toBe('2026-11-03T12:00:00.000Z');
    expect((await confirm(d.id, { action: 'confirm' }, M2)).status).toBe(404);
    expect((await confirm(d.id, { action: 'edit' })).status).toBe(400);
  });
});

describe("the client's instruction", () => {
  const giveNoAppeal = async (payload: any) => acks({ kind: 'no_appeal', matter: M1, payload, agree: true, text: ACK_TEXT });

  it('do not appeal: 428 with the sheet, then an acknowledgement, then the reminders stop', async () => {
    await lost();
    const first = await instruct({ decision: 'no_appeal' });
    expect(first.status).toBe(428);
    expect(first.json.ack.text).toBe(ACK_TEXT);
    expect(first.json.ack.kind).toBe('no_appeal');
    expect(first.json.ack.payload.fields[0]).toEqual({ label: 'Client instruction', value: 'Do not appeal' });
    expect(deadlines().every((d: any) => d.status === 'open')).toBe(true);
    const given = await giveNoAppeal(first.json.ack.payload);
    expect(given.status).toBe(200);
    expect(given.json.payload_hash).toBe(first.json.ack.payload_hash);
    const ok = await instruct({ decision: 'no_appeal', ack: given.json.id, note: 'Client said no by phone' });
    expect(ok.status).toBe(200);
    expect(matter().client_instruction).toMatchObject({ decision: 'no_appeal', ack: given.json.id, on: '2026-10-20', by: ADV });
    expect(deadlines().every((d: any) => d.status === 'waived')).toBe(true);
    expect(state.pb.data.acknowledgements[0]).toMatchObject({ status: 'used', user: ADV, device: 'test-phone', text: ACK_TEXT });
    expect(state.pb.data.acknowledgements[0].used_at).toBeTruthy();
    // single use
    expect((await instruct({ decision: 'no_appeal', ack: given.json.id })).status).toBe(409);
    // changing back reopens the reminders
    await instruct({ decision: 'appeal' });
    expect(deadlines().every((d: any) => d.status === 'open')).toBe(true);
  });

  it('refuses an acknowledgement over a payload that changed since, and voids it', async () => {
    await lost();
    const first = await instruct({ decision: 'no_appeal' });
    const given = await giveNoAppeal(first.json.ack.payload);
    await copy({ applied_on: '2026-10-06', ready_on: '2026-10-20' });
    const r = await instruct({ decision: 'no_appeal', ack: given.json.id });
    expect(r.status).toBe(409);
    expect(r.json.error).toMatch(/changed/);
    expect(state.pb.data.acknowledgements[0].status).toBe('void');
    expect(deadlines().every((d: any) => d.status === 'open')).toBe(true);
  });

  it('needs the result first; appeal and undecided need no acknowledgement', async () => {
    expect((await instruct({ decision: 'appeal' })).status).toBe(409);
    await lost();
    expect((await instruct({ decision: 'undecided' })).status).toBe(200);
    expect((await instruct({ decision: 'no_appeal', ack: 'nosuchack0000001' })).status).toBe(428);
  });
});

describe('acknowledgements', () => {
  const payload = { site: 'Nyaya Setu', action: 'Stop the reminders', fields: [{ label: 'a', value: 'b' }], documents: [], fee: null };

  it('without agree and the exact text nothing is stored, only the text to show', async () => {
    const r = await acks({ kind: 'no_appeal', matter: M1, payload });
    expect(r.json).toMatchObject({ text: ACK_TEXT, status: 'not_given' });
    expect((await acks({ kind: 'no_appeal', matter: M1, payload, agree: true, text: 'I agree' })).json.status).toBe('not_given');
    expect(state.pb.data.acknowledgements).toHaveLength(0);
  });

  it('court site kinds are acknowledged only on the request Nyaya Setu made', async () => {
    expect((await acks({ kind: 'portal_submit', matter: M1, payload, agree: true, text: ACK_TEXT })).status).toBe(400);
  });

  it('gives a pending request when the sheet showed the same payload, and refuses one that changed', async () => {
    const hash = ackPayloadHash(payload as any);
    state.pb.data.acknowledgements.push({ id: 'ackn00000000001', firm: FIRM, matter: M1, user: ADV, kind: 'portal_submit', payload, payload_hash: hash, status: 'pending' });
    const changed = await acks({ id: 'ackn00000000001', payload: { ...payload, fields: [{ label: 'a', value: 'c' }] }, agree: true, text: ACK_TEXT });
    expect(changed.status).toBe(409);
    const show = await acks({ id: 'ackn00000000001' });
    expect(show.json).toMatchObject({ status: 'pending', text: ACK_TEXT, payload_hash: hash });
    const ok = await acks({ id: 'ackn00000000001', payload, agree: true, text: ACK_TEXT });
    expect(ok.json.status).toBe('given');
    await expect(requireAck('ackn00000000001', 'portal_upload', hash, { firm: FIRM, matter: M1 })).rejects.toMatchObject({ status: 409 });
    const used = await requireAck('ackn00000000001', 'portal_submit', hash, { firm: FIRM, matter: M1 });
    expect(used.status).toBe('used');
    await expect(requireAck('ackn00000000001', 'portal_submit', hash, { firm: FIRM, matter: M1 })).rejects.toMatchObject({ status: 409 });
  });

  it('cancel voids a request; outsiders cannot see or give it', async () => {
    state.pb.data.acknowledgements.push({ id: 'ackn00000000002', firm: FIRM, matter: M1, user: ADV, kind: 'portal_pay', payload, payload_hash: ackPayloadHash(payload as any), status: 'pending' });
    state.me = outsider;
    expect((await acks({ id: 'ackn00000000002', payload, agree: true, text: ACK_TEXT })).status).toBe(404);
    state.me = advocate;
    expect((await acks({ id: 'ackn00000000002', action: 'cancel' })).json.status).toBe('void');
    expect(state.pb.data.acknowledgements[0].status).toBe('void');
    expect((await acks({ id: 'ackn00000000002', payload, agree: true, text: ACK_TEXT })).status).toBe(409);
  });
});

describe('follow-ups', () => {
  beforeEach(async () => { await outcome({ disposal: 'allowed', result: 'won', decided_on: '2026-10-05' }); });

  it("open on Nyaya Setu's date (unconfirmed), or on the advocate's own date (confirmed)", async () => {
    const a = await follow({ kind: 'compliance', action: 'open' });
    expect(a.status).toBe(200);
    expect(a.json.deadline).toMatchObject({ origin: 'closing', rule: 'followup:compliance', confirmed: false, due: '2026-12-05T12:00:00.000Z', status: 'open' });
    const b = await follow({ kind: 'caveat', action: 'open', deadline: '2026-12-01' });
    expect(b.json.deadline).toMatchObject({ rule: 'followup:caveat', confirmed: true, due: '2026-12-01T12:00:00.000Z', verified_by: ADV });
    expect(matter().followups.map((f: any) => [f.kind, f.status])).toEqual([['compliance', 'open'], ['caveat', 'open']]);
    expect(b.json.followups.find((f: any) => f.kind === 'caveat').status).toBe('open');
  });

  it('done marks the deadline met, drop waives it; follow-up deadlines survive a changed result', async () => {
    await follow({ kind: 'compliance', action: 'open' });
    await follow({ kind: 'contempt', action: 'open' });
    await follow({ kind: 'compliance', action: 'done' });
    await follow({ kind: 'contempt', action: 'drop' });
    expect(deadlines().find((d: any) => d.rule === 'followup:compliance').status).toBe('met');
    expect(deadlines().find((d: any) => d.rule === 'followup:contempt').status).toBe('waived');
    await follow({ kind: 'execution', action: 'open', deadline: '2027-01-10' });
    await outcome({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-05' });
    expect(deadlines().find((d: any) => d.rule === 'followup:execution').status).toBe('open');
  });

  it('refuses one not set up, an unknown kind, and a missing date', async () => {
    expect((await follow({ kind: 'execution', action: 'done' })).status).toBe(404);
    expect((await follow({ kind: 'party', action: 'open' })).status).toBe(400);
    expect((await follow({ kind: 'bail_appeal', action: 'open', deadline: 'x' })).status).toBe(400);
  });
});
