import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fakePb } from './helpers/fake-pb';

// Nyaya Setu calls the client (India pilot WS3): scope, calling hours, retries,
// rescheduling, the write-back to the matter, and the honest persona.
// Plivo is a stubbed fetch; the database is in memory. No call is placed.
const state = vi.hoisted(() => ({ pb: null as any, audits: [] as any[], me: null as any, meter: [] as any[] }));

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
vi.mock('@/lib/os/platform-usage', () => ({ meterUsage: async (...a: any[]) => { state.meter.push(a); } }));

import { POST as CREATE } from '@/app/api/os/client-calls/route';
import { POST as ACT } from '@/app/api/os/client-calls/[id]/route';
import { PATCH as PATCH_CLIENT } from '@/app/api/os/clients/[id]/route';
import { answerClientCall, clientCallEnded, clientCallHangup, clientCallStart, runClientCallTool, saveClientCallAudio } from '@/lib/os/phone/client-calls';
import { startVerification, sweep } from '@/lib/os/phone/server';
import { advocateTitle, callSummary, CLIENT_CALL_MAX_TRIES } from '@/lib/os/phone/client-call-logic';
import { inCallingHours, nextCallingTime, parseLocalTime } from '@/lib/os/phone/calling-hours';
import { formatPhone, phoneForCountry } from '@/lib/os/phone/plivo';
import { CLIENT_CALL_TOOLS, clientCallGreeting, clientCallInstruction, notHumanLine, type ClientCallContext } from '@/lib/os/client-call-voice';

const FIRM = 'firm00000000001';
const ADV = 'user00000000001';
const OUTSIDER = 'user00000000002';
const CLIENT = 'clnt00000000001';
const OTHER_CLIENT = 'clnt00000000002';
const M1 = 'mttr00000000001';
const M2 = 'mttr00000000002';
const CONV = 'conv00000000001';
const IST = (hhmm: string, day = '2026-10-20') => new Date(`${day}T${hhmm}:00+05:30`);

const advocate = { id: ADV, firm: FIRM, name: 'Ravi Kumar Reddy', role: 'associate', timezone: 'Asia/Kolkata', email: 'ravi@firm.in' };
const outsider = { id: OUTSIDER, firm: FIRM, name: 'Anil Rao', role: 'associate', timezone: 'Asia/Kolkata', email: 'anil@firm.in' };

let plivo: { method: string; url: string; body: any }[] = [];

function seed() {
  state.pb = fakePb({
    firms: [{ id: FIRM, name: 'Reddy and Associates', status: 'active', settings: { model_policy: { voice_agent: true } } }],
    users: [advocate, outsider],
    clients: [
      { id: CLIENT, firm: FIRM, name: 'Lakshmi Devi', phone: '+919848012345', language: 'te', email: '' },
      { id: OTHER_CLIENT, firm: FIRM, name: 'Other Client', phone: '+919111111111', language: '', email: '' },
    ],
    contacts: [
      { id: 'cont00000000001', firm: FIRM, name: 'Suresh', phone: '+919000000001', role: 'client', matters: [M1] },
      { id: 'cont00000000002', firm: FIRM, name: 'Opposing Counsel', phone: '+919000000002', role: 'opposing_counsel', matters: [M1] },
      { id: 'cont00000000003', firm: FIRM, name: 'A Neighbour', phone: '+919000000003', role: 'other', matters: [M1] },
      { id: 'cont00000000004', firm: FIRM, name: 'No Role', phone: '+919000000004', role: '', matters: [M1] },
    ],
    matters: [
      { id: M1, firm: FIRM, client: CLIENT, name: 'Devi v. State of Telangana', matter_type: 'writ', practice: 'litigation', status: 'active', team: [ADV], walled_users: [], region: 'IN', cnr: '' },
      { id: M2, firm: FIRM, client: OTHER_CLIENT, name: 'Secret Other Matter', status: 'active', team: [ADV, OUTSIDER], walled_users: [], region: 'IN' },
    ],
    conversations: [{
      id: CONV, firm: FIRM, matter: M1, started_by: ADV, mode: 'listening', extraction: {},
      gaps: [
        { id: 'g1', field: 'order_date', question: 'Date of the order challenged', question_client: 'On what date did the officer give the order?', why: 'The writ must be filed within time from that date.', answered: false },
        { id: 'g2', field: 'fir_number', question: 'FIR number', question_client: 'What is the FIR number on the police paper?', why: 'To cite it in the petition.', answered: false },
        { id: 'g3', field: 'cnr', question: 'CNR', question_client: 'What is the 16 letter case code on the court paper?', why: 'To track the case.', answered: false },
        { id: 'g4', field: 'case_numbers', question: 'Case number', question_client: 'What is the case number on the court paper?', why: 'For the cause list.', answered: false },
        { id: 'g5', field: 'court', question: 'Which court', question_client: 'Which court is the case in?', why: 'Jurisdiction.', answered: false },
      ],
    }, {
      id: 'conv00000000002', firm: FIRM, matter: M2, started_by: ADV, mode: 'listening', extraction: {},
      gaps: [{ id: 'g1', field: 'order_date', question: 'Other matter question', question_client: 'Other?', why: '', answered: false }],
    }],
    phone_bindings: [{ id: 'bind00000000001', user: ADV, firm: FIRM, phone: '+919876543210', enabled: true, verified_at: '2026-10-01 10:00:00.000Z' }],
    phone_calls: [], phone_callbacks: [], phone_verifications: [], client_calls: [], events: [], sources: [],
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(IST('10:30'));
  Object.assign(process.env, { COUNTRY_CODE: 'IN', PLIVO_AUTH_ID: 'MAAAAAAAAAAAAAAAAAAA', PLIVO_AUTH_TOKEN: 'token', PLIVO_NUMBER: '+918065523333', APP_URL: 'https://app.in.councilgpt.com' });
  state.audits = [];
  state.meter = [];
  state.me = advocate;
  plivo = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const method = init.method || 'GET';
    plivo.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : null });
    if (method === 'POST') return new Response(JSON.stringify({ request_uuid: `req-${plivo.length}` }), { status: 201 });
    if (method === 'GET') return new Response(JSON.stringify({ total_amount: '0.02' }), { status: 200 });
    return new Response(null, { status: 204 });
  }));
  seed();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete process.env.COUNTRY_CODE; });

const create = async (b: Record<string, unknown>) => {
  const res = await CREATE(new Request('http://localhost/api/os/client-calls', { method: 'POST', body: JSON.stringify(b) }));
  return { status: res.status, json: await res.json() as any };
};
const act = async (id: string, action: string) => {
  const res = await ACT(new Request(`http://localhost/api/os/client-calls/${id}`, { method: 'POST', body: JSON.stringify({ action }) }), { params: Promise.resolve({ id }) });
  return { status: res.status, json: await res.json() as any };
};
const row = (id: string) => state.pb.data.client_calls.find((r: any) => r.id === id);
const dials = () => plivo.filter((p) => p.method === 'POST' && p.url.endsWith('/Call/'));
const ask = (o: Record<string, unknown> = {}) => create({ matter: M1, gaps: ['g1', 'g2'], conversation: CONV, ...o });

describe('who Nyaya Setu may call', () => {
  it("calls the matter's client on the India number, and the tap is recorded as the approval", async () => {
    const r = await ask();
    expect(r.status).toBe(200);
    expect(r.json.message).toBe('Nyaya Setu is calling now.');
    const c = row(r.json.id);
    expect(c).toMatchObject({ firm: FIRM, matter: M1, client: CLIENT, phone: '+919848012345', language: 'te', requested_by: ADV, status: 'queued', attempts: 0, notify_advocate: 'push' });
    expect(c.gaps.map((g: any) => [g.id, g.question, g.conversation])).toEqual([
      ['g1', 'On what date did the officer give the order?', CONV],
      ['g2', 'What is the FIR number on the police paper?', CONV],
    ]);
    const a = state.audits.find((e) => e.type === 'client_call.requested');
    expect(a).toMatchObject({ matter: M1, actor: advocate, resourceId: r.json.id, detail: { approval: 'Call client', gaps: ['g1', 'g2'], number_ends: '2345' } });
    expect(JSON.stringify(a)).not.toContain('9848012345');
  });

  it('cannot call a number that is not on a client or contact of the matter', async () => {
    expect((await ask({ phone: '+91 91111 11111' })).status).toBe(400); // another matter's client
    expect((await ask({ contact: 'cont00000000002' })).status).toBe(400); // opposing counsel
    expect((await ask({ phone: '+919000000002' })).json.error).toMatch(/only call a number saved/);
    expect((await ask({ phone: '+1 206 555 0100' })).json.error).toMatch(/Indian numbers \(\+91\)/);
    // Only the client's own people: never "other" or a contact with no role.
    expect((await ask({ contact: 'cont00000000003' })).status).toBe(400);
    expect((await ask({ phone: '+919000000004' })).status).toBe(400);
    expect((await ask({ client: OTHER_CLIENT })).status).toBe(400);
    expect(state.pb.data.client_calls).toHaveLength(0);
  });

  it('cannot call for a matter the advocate is not on', async () => {
    state.me = outsider;
    const r = await ask();
    expect(r.status).toBe(404);
    expect(state.pb.data.client_calls).toHaveLength(0);
  });

  it("can call the client's own contact on the matter, typed as a local number", async () => {
    const r = await ask({ phone: '090000 00001' });
    expect(r.status).toBe(200);
    expect(row(r.json.id)).toMatchObject({ phone: '+919000000001', contact: 'cont00000000001' });
  });

  it('asks only questions from this matter, one call per matter at a time', async () => {
    expect((await ask({ gaps: ['nope'] })).status).toBe(400);
    expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(409);
  });

  it('a result by phone needs a verified number of the advocate', async () => {
    state.pb.data.phone_bindings = [];
    expect((await ask({ notify: 'call' })).json.error).toMatch(/Verify your own number/);
  });

  it('India only: the US site refuses to call a client', async () => {
    process.env.COUNTRY_CODE = 'US';
    const r = await ask();
    expect(r.status).toBe(403);
    expect(r.json.error).toBe('Nyaya Setu calls clients on the India site only.');
    expect(state.pb.data.client_calls).toHaveLength(0);
  });

  it("the questions' conversation must be on this matter", async () => {
    // Another matter's conversation, even with gap objects sent in full.
    const r = await ask({ conversation: 'conv00000000002', gaps: [{ id: 'g1', question: 'Other matter question' }] });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/not on this matter/);
    expect((await ask({ conversation: 'conv00000000099' })).status).toBe(400);
    expect(state.pb.data.client_calls).toHaveLength(0);
  });

  it('refuses when Nyaya Setu voice is off for the firm', async () => {
    state.pb.data.firms[0].settings = {};
    expect((await ask()).status).toBe(409);
  });
});

describe('calling hours (09:00 to 20:00 IST)', () => {
  it('knows the window in India', () => {
    const tz = 'Asia/Kolkata';
    expect(inCallingHours(IST('08:59'), tz)).toBe(false);
    expect(inCallingHours(IST('09:00'), tz)).toBe(true);
    expect(inCallingHours(IST('19:59'), tz)).toBe(true);
    expect(inCallingHours(IST('20:00'), tz)).toBe(false);
    expect(nextCallingTime(IST('21:15'), tz).toISOString()).toBe(IST('09:00', '2026-10-21').toISOString());
    expect(nextCallingTime(IST('06:40'), tz).toISOString()).toBe(IST('09:00').toISOString());
    expect(nextCallingTime(IST('12:00'), tz).toISOString()).toBe(IST('12:00').toISOString());
    expect(parseLocalTime('2026-10-20 18:30', tz)!.toISOString()).toBe(IST('18:30').toISOString());
  });

  it('a call asked for in the evening waits for 09:00, and the sweep does not dial it early', async () => {
    vi.setSystemTime(IST('21:30'));
    const r = await ask();
    expect(r.json.message).toMatch(/Outside calling hours. Nyaya Setu will call at 9:00 am on Wednesday 21 October/);
    // Even if it is somehow due, the sweep moves it to the morning instead of ringing.
    row(r.json.id).scheduled_for = '2026-10-20 15:00:00.000Z';
    await sweep();
    expect(dials()).toHaveLength(0);
    expect(row(r.json.id).scheduled_for).toBe('2026-10-21 03:30:00.000Z');
    vi.setSystemTime(IST('09:00', '2026-10-21'));
    await sweep();
    expect(dials()).toHaveLength(1);
  });
});

describe('dialling, no answer and retries', () => {
  it('dials from the India line with voicemail detection, then tries twice more and tells the advocate', async () => {
    const id = (await ask({ notify: 'call' })).json.id;
    await sweep();
    expect(dials()).toHaveLength(1);
    expect(dials()[0].body).toMatchObject({ from: '918065523333', to: '919848012345', answer_url: `https://app.in.councilgpt.com/api/phone/client/${id}`, hangup_url: `https://app.in.councilgpt.com/api/phone/client/${id}/hangup`, machine_detection: 'hangup' });
    expect(row(id)).toMatchObject({ status: 'calling', attempts: 1 });

    await clientCallHangup(id, { CallUUID: 'try-1', HangupCause: 'NO_ANSWER', Duration: '0' });
    expect(row(id)).toMatchObject({ status: 'queued', scheduled_for: '2026-10-20 07:00:00.000Z' });
    expect(row(id).summary).toBe('No answer on try 1 of 3. Nyaya Setu will try again at 12:30 pm on Tuesday 20 October.');
    await sweep();
    expect(dials()).toHaveLength(1); // not before the retry time

    vi.setSystemTime(IST('12:31'));
    await sweep();
    expect(row(id)).toMatchObject({ status: 'calling', attempts: 2 });
    await clientCallHangup(id, { CallUUID: 'try-2', HangupCause: 'MACHINE_DETECTED' });
    vi.setSystemTime(IST('14:31'));
    await sweep();
    expect(row(id).attempts).toBe(CLIENT_CALL_MAX_TRIES);
    await clientCallHangup(id, { CallUUID: 'try-3', HangupCause: 'NO_ANSWER' });

    expect(dials()).toHaveLength(3);
    expect(row(id)).toMatchObject({ status: 'no_answer', summary: 'Nyaya Setu could not reach Lakshmi Devi after 3 tries.' });
    expect(state.audits.map((e) => e.type)).toContain('client_call.no_answer');
    // The advocate asked for the result by phone: the existing call-back path rings their verified number.
    expect(state.pb.data.phone_callbacks).toMatchObject([{ user: ADV, phone: '+919876543210', payload: 'Nyaya Setu could not reach Lakshmi Devi after 3 tries.', status: 'scheduled' }]);
    // Unanswered legs are kept for the carrier's charge.
    expect(state.pb.data.phone_calls.filter((c: any) => c.decision === 'unanswered').map((c: any) => c.callback)).toEqual([`client:${id}`, `client:${id}`, `client:${id}`]);
  });

  it('re-checks scope before every dial: a number removed from the client is not rung', async () => {
    const id = (await ask()).json.id;
    state.pb.data.clients[0].phone = '';
    await sweep();
    expect(dials()).toHaveLength(0);
    expect(row(id).status).toBe('failed');
    expect(row(id).summary).toMatch(/number is no longer saved/);
  });

  it('cancel stops a waiting call; retry starts a fresh round for the open questions', async () => {
    const id = (await ask()).json.id;
    state.me = outsider;
    expect((await act(id, 'cancel')).status).toBe(404);
    state.me = advocate;
    expect((await act(id, 'cancel')).json).toMatchObject({ status: 'cancelled', summary: 'Cancelled by Ravi Kumar Reddy.' });
    expect((await act(id, 'cancel')).status).toBe(409);
    await sweep();
    expect(dials()).toHaveLength(0);
    const r = await act(id, 'retry');
    expect(r.status).toBe(200);
    expect(row(id)).toMatchObject({ status: 'queued', attempts: 0, summary: '' });
    expect(state.audits.map((e) => e.type)).toEqual(expect.arrayContaining(['client_call.cancelled', 'client_call.retry']));
  });
});

/** Dial, have the client pick up, and return the live phone_calls row. */
async function pickUp(id: string, uuid = 'call-uuid-1') {
  await sweep();
  const res = await answerClientCall(id, { CallUUID: uuid, To: '919848012345' });
  return { xml: await res.text(), call: state.pb.data.phone_calls.find((c: any) => c.call_uuid === uuid) };
}

describe('the call itself', () => {
  it('streams an answered call to the gateway as a client call, with only what the call needs', async () => {
    const id = (await ask()).json.id;
    const { xml, call } = await pickUp(id);
    expect(xml).toContain('<Stream');
    expect(call).toMatchObject({ decision: 'admitted', direction: 'outbound', user: ADV, callback: `client:${id}` });
    expect(row(id).plivo_call).toBe('call-uuid-1');

    const start = await clientCallStart(call, advocate as any);
    expect(start).toMatchObject({ kind: 'client', country: 'IN', name: '', memory: '', client: { client: 'Lakshmi Devi', advocate: 'Advocate Reddy', firm: 'Reddy and Associates', language: 'te', record: true, zone: 'Asia/Kolkata' } });
    expect(start.client.gaps.map((g) => g.id)).toEqual(['g1', 'g2']);
    expect(start.maxMs).toBeLessThanOrEqual(10 * 60_000);
    // Nothing about other matters or other people reaches the voice model.
    expect(JSON.stringify(start)).not.toMatch(/Secret Other Matter|Opposing Counsel|9000000002|g3/);
  });

  it('refuses a pick up for a call that is not being dialled or a different number', async () => {
    const id = (await ask()).json.id;
    const res = await answerClientCall(id, { CallUUID: 'x', To: '919848012345' });
    expect(await res.text()).toContain('<Hangup/>');
    await sweep();
    const wrong = await answerClientCall(id, { CallUUID: 'y', To: '919000000001' });
    expect(await wrong.text()).toContain('<Hangup/>');
  });

  it('records answers, writes them back to the matter and the conversation, and keeps the audio', async () => {
    const id = (await ask()).json.id;
    const { call } = await pickUp(id);
    const run = (name: string, args: Record<string, unknown>) => runClientCallTool(call, advocate as any, name, args);
    expect((await run('record_answer', { gap_id: 'g3', answer: 'x', quote: 'x' })).status).toBe('error'); // not asked on this call
    const first = await run('record_answer', { gap_id: 'g1', answer: '12 September 2026', quote: 'సెప్టెంబర్ 12న ఆర్డర్ ఇచ్చారు' });
    expect(first).toEqual({ status: 'ok', message: 'Saved. Next question [g2]: What is the FIR number on the police paper?' });
    const last = await run('record_answer', { gap_id: 'g2', answer: 'The client does not have the FIR copy.', quote: 'నా దగ్గర లేదు', unknown: true });
    expect(last.message).toMatch(/last question/);

    // The gateway uploads the recording before it reports the end; a second recording is appended, never replacing.
    const wav = new Uint8Array(1000);
    expect((await saveClientCallAudio('call-uuid-1', wav)).file).toBe('client-call-2026-10-20-try1.wav');
    const turns = [
      { role: 'model', text: "Namaste, this is Nyaya Setu from Advocate Reddy's office." },
      { role: 'user', text: 'Avunu, cheppandi.' },
      { role: 'model', text: 'On what date did the officer give the order?' },
      { role: 'user', text: 'సెప్టెంబర్ 12న ఆర్డర్ ఇచ్చారు' },
    ];
    await clientCallEnded(call, advocate as any, { modelUsd: 0.01, reason: 'goodbye', turns });

    const c = row(id);
    expect(c.status).toBe('completed');
    expect(c.transcript).toEqual([
      { speaker: 'lisa', text: "Namaste, this is Nyaya Setu from Advocate Reddy's office." },
      { speaker: 'client', text: 'Avunu, cheppandi.' },
      { speaker: 'lisa', text: 'On what date did the officer give the order?' },
      { speaker: 'client', text: 'సెప్టెంబర్ 12న ఆర్డర్ ఇచ్చారు' },
    ]);
    expect(c.summary).toBe('Lakshmi answered 1 of 2: order date: 12 September 2026. Did not know: fir number. Next: review the answers on the matter and decide how to get the rest.');
    expect(c.audio).toEqual(['client-call-2026-10-20-try1.wav']);

    const src = state.pb.data.sources[0];
    expect(src).toMatchObject({ matter: M1, origin: 'client_call', kind: 'correspondence', status: 'queued', uploaded_by: ADV, title: 'Client call with Lakshmi Devi, 2026-10-20' });
    expect(JSON.parse(src.meta)).toEqual({ client_call: id, phone_call: 'call-uuid-1', audio: 'client-call-2026-10-20-try1.wav' });
    const md = await state.pb.blobs[`sources/${src.id}`][0].text();
    expect(md).toContain('Answer: 12 September 2026');
    expect(md).toContain('> సెప్టెంబర్ 12న ఆర్డర్ ఇచ్చారు');
    expect(md).toContain('**Lakshmi Devi:** Avunu, cheppandi.');
    expect(md).not.toContain('9848012345');
    expect(md).not.toMatch(/\u2014/);

    const gaps = state.pb.data.conversations[0].gaps;
    expect(gaps[0]).toMatchObject({ id: 'g1', answered: true, answer: '12 September 2026', quote: 'సెప్టెంబర్ 12న ఆర్డర్ ఇచ్చారు', source: `client_call:${id}` });
    expect(gaps[1].answered).toBe(false);
    expect(state.audits.find((e) => e.type === 'client_call.completed')).toMatchObject({ matter: M1, detail: { answered: 1, asked: 2, source: src.id, audio: true } });
    // Push only (the engine tells the advocate); no call back was asked for.
    expect(state.pb.data.phone_callbacks).toHaveLength(0);

    // A repeated report changes nothing.
    await clientCallEnded(call, advocate as any, { modelUsd: 0.01, reason: 'goodbye', turns });
    expect(state.pb.data.sources).toHaveLength(1);

    // The carrier's hang up, then the sweep charges the firm once, against this matter.
    await clientCallHangup(id, { CallUUID: 'call-uuid-1', Duration: '95', HangupCause: 'NORMAL_CLEARING' });
    vi.setSystemTime(new Date(Date.now() + 20_000));
    await sweep();
    const charge = state.audits.find((e) => e.type === 'model.call');
    expect(charge).toMatchObject({ matter: M1, resourceType: 'phone_call', costUsd: 0.03, detail: { client_call: id } });
    expect(row(id).cost_usd).toBe(0.03);
    expect(state.meter).toEqual([[FIRM, 'phone_seconds', 95, 0.03]]);
  });

  it('writes a CNR the client gave to the matter itself', async () => {
    const id = (await create({ matter: M1, gaps: ['g3'], conversation: CONV })).json.id;
    const { call } = await pickUp(id);
    await runClientCallTool(call, advocate as any, 'record_answer', { gap_id: 'g3', answer: 'TSHC01-234567-2026', quote: 'T S H C zero one...' });
    await clientCallEnded(call, advocate as any, { modelUsd: 0, reason: 'goodbye', turns: [{ role: 'user', text: 'T S H C zero one' }] });
    expect(state.pb.data.matters[0].cnr).toBe('TSHC012345672026');
  });

  it('"call me later": books the time the client chose, which may be after hours, and dials then', async () => {
    const id = (await ask()).json.id;
    const { call } = await pickUp(id);
    const run = (args: Record<string, unknown>) => runClientCallTool(call, advocate as any, 'reschedule_call', args);
    expect((await run({ at: '2026-10-19 18:00' })).status).toBe('error'); // past
    expect((await run({ at: '2026-11-20 18:00' })).status).toBe('error'); // beyond a week
    expect(await run({ at: '2026-10-20 20:30' })).toEqual({ status: 'ok', message: 'Booked for 8:30 pm on Tuesday 20 October. Say that time back to them, then a short goodbye, and use end_call.' });
    await clientCallEnded(call, advocate as any, { modelUsd: 0, reason: 'goodbye', turns: [{ role: 'user', text: 'Ippudu kudaradu, raatri ennimidinnara ki cheyyandi.' }] });
    expect(row(id)).toMatchObject({ status: 'rescheduled', attempts: 0, scheduled_for: '2026-10-20 15:00:00.000Z' });
    expect(row(id).summary).toMatch(/^Lakshmi asked to be called again at 8:30 pm on Tuesday 20 October\./);
    expect(state.audits.map((e) => e.type)).toContain('client_call.rescheduled');
    expect(state.pb.data.sources).toHaveLength(1); // what was said is kept

    vi.setSystemTime(IST('20:31'));
    await sweep();
    expect(dials()).toHaveLength(2);
    expect(row(id)).toMatchObject({ status: 'calling', attempts: 1 });
  });

  it('a pick up where nobody speaks counts as no answer', async () => {
    const id = (await ask()).json.id;
    const { call } = await pickUp(id);
    await clientCallEnded(call, advocate as any, { modelUsd: 0, reason: 'caller_hung_up', turns: [{ role: 'model', text: 'Namaste?' }] });
    expect(row(id)).toMatchObject({ status: 'queued' });
    expect(state.pb.data.sources).toHaveLength(0);
  });
});

describe('after the review: answers, late reports and a busy line', () => {
  it("answers fill the matter's case number and court through the same mapping as a typed answer, only where empty", async () => {
    state.pb.data.matters[0].court_code = 'APHC';
    const id = (await create({ matter: M1, gaps: ['g4', 'g5'], conversation: CONV })).json.id;
    const { call } = await pickUp(id);
    await runClientCallTool(call, advocate as any, 'record_answer', { gap_id: 'g4', answer: 'W.P. No. 1234 of 26', quote: 'W P one two three four of twenty six' });
    await runClientCallTool(call, advocate as any, 'record_answer', { gap_id: 'g5', answer: 'Telangana High Court', quote: 'తెలంగాణ హైకోర్టు' });
    await clientCallEnded(call, advocate as any, { modelUsd: 0, reason: 'goodbye', turns: [{ role: 'user', text: 'W P one two three four' }] });
    const m = state.pb.data.matters[0];
    expect(m.case_numbers).toEqual(['WP/1234/2026']);
    expect(m.court_code).toBe('APHC'); // the office's own value is never overwritten by a call
    const conv = state.pb.data.conversations[0];
    expect(conv.gaps.find((g: any) => g.id === 'g4')).toMatchObject({ answered: true, answer: 'W.P. No. 1234 of 26', quote: 'W P one two three four of twenty six' });
    expect(conv.extraction.case_numbers).toEqual(['WP/1234/2026']);
    expect(conv.extraction.court).toBe('Telangana High Court');
  });

  it('a gateway report that arrives after the call was settled writes back once and never rings the client again', async () => {
    const id = (await ask()).json.id;
    const { call } = await pickUp(id);
    await runClientCallTool(call, advocate as any, 'record_answer', { gap_id: 'g1', answer: '12 September 2026', quote: 'September 12' });
    await clientCallHangup(id, { CallUUID: 'call-uuid-1', Duration: '60', HangupCause: 'NORMAL_CLEARING' });
    // The report is late: the sweep waits for it (a client call gets longer), then settles without it.
    vi.setSystemTime(new Date(Date.now() + 3 * 60_000));
    await sweep();
    expect(state.pb.data.phone_calls.find((c: any) => c.call_uuid === 'call-uuid-1').settled_at).toBeFalsy();
    vi.setSystemTime(new Date(Date.now() + 15 * 60_000));
    await sweep();
    expect(state.pb.data.phone_calls.find((c: any) => c.call_uuid === 'call-uuid-1').settled_at).toBeTruthy();
    // Now the report arrives, through the gateway route's lookup for a settled client call.
    const { liveCall } = await import('@/lib/os/phone/server');
    const late = await liveCall('call-uuid-1', { settledClientCall: true });
    await clientCallEnded(late.call as any, advocate as any, { modelUsd: 0.01, reason: 'goodbye', turns: [{ role: 'user', text: 'September 12' }] });
    expect(row(id).status).toBe('completed');
    await clientCallEnded(late.call as any, advocate as any, { modelUsd: 0.01, reason: 'goodbye', turns: [{ role: 'user', text: 'September 12' }] });
    expect(state.pb.data.sources).toHaveLength(1);
    vi.setSystemTime(new Date(Date.now() + 3 * 3_600_000));
    await sweep();
    expect(dials()).toHaveLength(1);
    // A lawyer's own settled call is not reachable this way.
    await expect(liveCall('call-uuid-1')).rejects.toThrow(/No such call/);
  });

  it('an answered call whose report never comes is closed with what was saved, not dialled again', async () => {
    const id = (await ask()).json.id;
    const { call } = await pickUp(id);
    await runClientCallTool(call, advocate as any, 'record_answer', { gap_id: 'g1', answer: '12 September 2026', quote: 'September 12' });
    vi.setSystemTime(new Date(Date.now() + 40 * 60_000));
    // The fake store does not move `updated` with the clock: age the row by hand.
    row(id).updated = '2026-10-20 04:00:00.000Z';
    await sweep();
    expect(row(id).status).toBe('completed');
    expect(row(id).summary).toMatch(/answered 1 of 2/);
    expect(state.pb.data.conversations[0].gaps[0]).toMatchObject({ answered: true, answer: '12 September 2026' });
    vi.setSystemTime(new Date(Date.now() + 3 * 3_600_000));
    await sweep();
    expect(dials()).toHaveLength(1);
  });

  it("a hang up for an earlier try's dial does not end this try", async () => {
    const id = (await ask()).json.id;
    await sweep();
    expect(row(id).plivo_call).toBe('req:req-1');
    await clientCallHangup(id, { CallUUID: 'old', RequestUUID: 'req-0', HangupCause: 'NO_ANSWER' });
    expect(row(id)).toMatchObject({ status: 'calling', attempts: 1 });
    await clientCallHangup(id, { CallUUID: 'this', RequestUUID: 'req-1', HangupCause: 'NO_ANSWER' });
    expect(row(id)).toMatchObject({ status: 'queued' });
  });

  it('a busy line puts the dial back five minutes at most six times, and never past calling hours', async () => {
    process.env.PHONE_MAX_CALLS = '1';
    state.pb.data.phone_calls.push({ id: 'busy0000000001', call_uuid: 'busy', user: OUTSIDER, firm: FIRM, decision: 'admitted', ended_at: '', created: '2026-10-20 05:00:00.000Z' });
    try {
      const id = (await ask()).json.id;
      for (let i = 1; i <= 6; i++) {
        await sweep();
        expect(row(id)).toMatchObject({ status: 'queued', deferrals: i });
        vi.setSystemTime(new Date(Date.now() + 5 * 60_000 + 1000));
      }
      await sweep();
      expect(row(id).status).toBe('failed');
      expect(row(id).summary).toMatch(/line stayed busy/);
      expect(dials()).toHaveLength(0);

      // Near 20:00 a deferral that would land after hours fails instead.
      vi.setSystemTime(IST('19:57'));
      state.pb.data.phone_calls[0].created = '2026-10-20 14:20:00.000Z';
      const late = (await act(id, 'retry')).json.id;
      await sweep();
      expect(row(late).status).toBe('failed');
    } finally { delete process.env.PHONE_MAX_CALLS; }
  });
});

describe("the client's details", () => {
  const patch = async (id: string, b: Record<string, unknown>) => {
    const res = await PATCH_CLIENT(new Request(`http://localhost/api/os/clients/${id}`, { method: 'PATCH', body: JSON.stringify(b) }), { params: Promise.resolve({ id }) });
    return { status: res.status, json: await res.json() as any };
  };

  it('saves an Indian number in E.164, the language and email; audit names fields, not values', async () => {
    const r = await patch(CLIENT, { phone: '98480 55555', language: 'hi', email: 'Lakshmi@Example.com' });
    expect(r.json).toEqual({ id: CLIENT, phone: '+919848055555', language: 'hi', email: 'lakshmi@example.com' });
    const a = state.audits.find((e) => e.type === 'client.updated');
    expect(a.detail).toEqual({ fields: ['phone', 'language', 'email'] });
    expect(JSON.stringify(a)).not.toContain('98480');
    expect((await patch(CLIENT, { phone: '+1 206 555 0100' })).status).toBe(400);
  });

  it('only for people on one of the client\'s matters (or partners and admins), same firm', async () => {
    state.me = outsider; // on M2 only
    expect((await patch(CLIENT, { language: 'en' })).status).toBe(403);
    state.me = { ...outsider, role: 'partner' };
    expect((await patch(CLIENT, { language: 'en' })).status).toBe(200);
    state.me = { ...advocate, firm: 'firm00000000009' };
    expect((await patch(CLIENT, { language: 'en' })).status).toBe(404);
  });
});

describe('phone verification on the India site', () => {
  it('accepts +91 numbers as people type them and refuses US numbers', async () => {
    const r = await startVerification(advocate as any, '98765 43210');
    expect(r.phone).toBe('+919876543210');
    expect(dials()[0].body).toMatchObject({ to: '919876543210', from: '918065523333' });
    await expect(startVerification(outsider as any, '+1 (206) 555-0100')).rejects.toThrow(/Indian mobile number/);
  });

  it('the US site keeps US numbers only', async () => {
    process.env.COUNTRY_CODE = 'US';
    process.env.PLIVO_NUMBER = '+14352666669';
    await expect(startVerification(advocate as any, '+91 98765 43210')).rejects.toThrow(/US mobile number/);
    expect((await startVerification(outsider as any, '(206) 555-0100')).phone).toBe('+12065550100');
  });

  it('reads numbers for each country', () => {
    expect(phoneForCountry('098480 12345', 'IN')).toBe('+919848012345');
    expect(phoneForCountry('+91-98480-12345', 'IN')).toBe('+919848012345');
    expect(phoneForCountry('919848012345', 'IN')).toBe('+919848012345');
    expect(phoneForCountry('12345', 'IN')).toBe('');
    expect(phoneForCountry('+12065550100', 'IN')).toBe('');
    expect(phoneForCountry('2065550100', 'US')).toBe('+12065550100');
    expect(formatPhone('+919848012345')).toBe('+91 98480 12345');
  });
});

describe('the client-call persona', () => {
  const ctx: ClientCallContext = {
    client: 'Lakshmi Devi', advocate: advocateTitle('Adv. Ravi Kumar Reddy'), firm: 'Reddy and Associates', matter: 'Devi v. State (a writ matter)', language: 'te',
    gaps: [{ id: 'g1', question: 'On what date did the officer give the order?', why: 'Limitation.' }], now: '2026-10-20 10:30', zone: 'Asia/Kolkata', record: true,
  };
  const text = clientCallInstruction(ctx);

  it("introduces itself honestly as Nyaya Setu from the advocate's office and never claims to be human", () => {
    expect(ctx.advocate).toBe('Advocate Reddy');
    expect(text).toContain("Namaste, this is Nyaya Setu, the automated assistant from Advocate Reddy's office.\" Then ask \"Am I speaking with Lakshmi Devi?\"");
    // No recording notice in the opening: the call is recorded and kept, and the lawyer handles consent.
    expect(text + clientCallGreeting(ctx)).not.toMatch(/This call is recorded/);
    expect(text).toContain('Never claim to be a person');
    expect(text).toContain(notHumanLine('Advocate Reddy'));
    expect(notHumanLine('Advocate Reddy')).toBe("I am not a person. I am the office's automated assistant, working for Advocate Reddy.");
    expect(text).not.toMatch(/I am (a|the) (person|human|lawyer|advocate)\b/i);
    expect(clientCallGreeting(ctx)).toContain("Namaste, this is Nyaya Setu, the automated assistant from Advocate Reddy's office.\"");
    expect(clientCallGreeting(ctx)).toMatch(/in Telugu/);
  });

  it('confirms who is on the line before naming the matter', () => {
    const intro = text.indexOf('Namaste, this is Nyaya Setu');
    const who = text.indexOf('Am I speaking with Lakshmi Devi?');
    const matterWords = text.indexOf('your land case');
    expect(intro).toBeGreaterThanOrEqual(0);
    expect(who).toBeGreaterThan(intro);
    expect(matterWords).toBeGreaterThan(who);
    expect(text).toMatch(/Do not mention the matter, the case, the court or any question until Lakshmi Devi has said it is them/);
    // The greeting itself says nothing about the matter.
    const greeting = clientCallGreeting(ctx);
    expect(greeting).not.toMatch(/Devi v\. State|writ|case/i);
    expect(greeting).toMatch(/Do not mention the matter until they confirm/);
  });

  it('asks only the listed questions, one at a time, confirms back, and gives no legal advice', () => {
    expect(text).toContain('Ask only these questions');
    expect(text).toContain('one at a time');
    expect(text).toContain('[g1] On what date did the officer give the order?');
    expect(text).toMatch(/confirm it back/);
    expect(text).toMatch(/Never give legal advice/);
    expect(text).toMatch(/Never discuss any other matter/);
    expect(text).toMatch(/Say nothing about the matter, the questions or the office's work to anyone else/);
    expect(text).toMatch(/speak Telugu from the start/);
    expect(clientCallInstruction({ ...ctx, language: '' })).toMatch(/Follow the language the client answers in: Telugu, Hindi or English/);
  });

  it('has no long dash and every tool is handled', () => {
    expect(text + JSON.stringify(CLIENT_CALL_TOOLS) + clientCallGreeting(ctx)).not.toMatch(/\u2014/);
    const runner = readFileSync('lib/os/phone/client-calls.ts', 'utf8');
    for (const t of CLIENT_CALL_TOOLS) expect(runner.includes(`name === '${t.name}'`), t.name).toBe(true);
    expect(CLIENT_CALL_TOOLS.map((t) => t.name)).toEqual(['record_answer', 'reschedule_call', 'end_call']);
  });

  it('a client call never reaches the lawyer tools on the gateway route', () => {
    const route = readFileSync('app/api/os/phone/gateway/route.ts', 'utf8');
    expect(route.indexOf('if (clientCallIdOf(call))')).toBeGreaterThan(0);
    expect(route.indexOf('if (clientCallIdOf(call))')).toBeLessThan(route.indexOf('runPhoneTool(call'));
  });

  it('summaries say what happened in a sentence or two', () => {
    const gaps = [{ id: 'a', field: 'order_date', question: 'q', why: '', conversation: '' }];
    expect(callSummary({ client: 'Lakshmi Devi', gaps, answers: [{ gap_id: 'a', answer: '12 Sept 2026', quote: 'x', at: '' }], outcome: 'completed' }))
      .toBe('Lakshmi answered 1 of 1: order date: 12 Sept 2026. Next: review the answers on the matter and carry on with the work.');
  });
});
