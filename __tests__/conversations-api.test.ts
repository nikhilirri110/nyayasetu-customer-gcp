import { beforeEach, describe, expect, it, vi } from 'vitest';

// /api/os/conversations: start, add recorded pieces (kept, transcribed with
// speakers, a retry not added twice), Stop (202, the job queued), relabel,
// answer a gap, file to an existing or a new matter (transcript and audio kept
// as matter sources), discard (data kept), and nobody else's conversation.
const state = vi.hoisted(() => ({
  me: { id: 'u1', firm: 'f1', name: 'Asha Rao', role: 'partner' } as any,
  rows: {} as Record<string, any[]>,
  audits: [] as any[],
  jobs: [] as any[],
  seq: 0,
  diarized: [] as any[],
  /** The next N transcriptions fail ("Transcription took too long"). */
  failNext: 0,
  transcribeCalls: [] as any[],
  quick: [] as any[],
  quickReply: null as any,
}));

function col(name: string) {
  const rows = (state.rows[name] ||= []);
  const find = (id: string) => rows.find((r) => r.id === id);
  const apply = (r: any, data: any) => {
    if (data instanceof FormData) {
      for (const [k, v] of data.entries()) {
        if (k === 'files+') r.files = [...(r.files || []), `${(v as File).name.replace(/\.[^.]+$/, '')}_x${++state.seq}${(v as File).name.match(/\.[^.]+$/)?.[0] || ''}`];
        else if (k === 'file') r.file = (v as File).name;
        else r[k] = v;
      }
    } else Object.assign(r, JSON.parse(JSON.stringify(data)));
    return r;
  };
  const where = (o: any) => {
    const p = o?.filter ? JSON.parse(o.filter) : {};
    return rows.filter((r) => (!p.f || r.firm === p.f));
  };
  return {
    getOne: async (id: string) => { const r = find(id); if (!r) throw Object.assign(new Error('missing'), { status: 404 }); return { ...r, collectionName: name }; },
    getFullList: async (o?: any) => where(o).map((r) => ({ ...r })),
    getList: async (_p: number, _n: number, o?: any) => ({ items: where(o).map((r) => ({ ...r })), totalItems: where(o).length }),
    getFirstListItem: async () => { throw new Error('missing'); },
    create: async (data: any) => { const r = apply({ id: `new${name.slice(0, 2)}${++state.seq}` }, data); rows.push(r); return { ...r }; },
    update: async (id: string, data: any) => { const r = find(id); if (!r) throw new Error('missing'); apply(r, data); return { ...r }; },
  };
}

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  return {
    ...real,
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    adminPb: async () => ({ collection: col, filter: (_s: string, p: any) => JSON.stringify(p), files: { getToken: async () => 't', getURL: (_r: any, f: string) => `http://pb.test/${f}` } }),
    audit: async (e: any) => { state.audits.push(e); return {}; },
    assertFirmRecords: async () => {},
    teamMatter: async (user: any, id: string) => {
      const m = (state.rows.matters || []).find((x) => x.id === id);
      if (!m || m.firm !== user.firm || !(m.team || []).includes(user.id) || (m.walled_users || []).includes(user.id)) throw new real.HttpError(404, 'Matter not found');
      return { ...m };
    },
  };
});
vi.mock('@/lib/os/jobs', () => ({ queueJob: async (user: any, kind: string, o: any) => { state.jobs.push({ user: user.id, kind, ...o }); return { id: 'j1' }; } }));
vi.mock('@/lib/os/platform-usage', () => ({ meterUsage: async () => {} }));
vi.mock('@/app/api/os/intake/_shared', () => ({ intakeContext: async () => ({ clients: [], input: { today: '2026-10-19', options: { clients: [], people: [], playbooks: [], practices: [], matter_types: [] } } }) }));
vi.mock('@/lib/os/transcribe', () => ({
  TranscribeUnavailable: class extends Error {},
  transcribeWhere: () => 'on this machine',
  joinAudio: async () => Buffer.from('joined'),
  transcribeDiarized: async (_a: Blob, _n: string, o: { offset?: number; piece?: boolean }) => {
    state.transcribeCalls.push(o);
    if (state.failNext > 0) { state.failNext--; throw new Error('Transcription took too long. Try a shorter recording.'); }
    const segments = state.diarized.map((s) => ({ ...s, start: s.start + (o.offset || 0), end: s.end + (o.offset || 0) }));
    return { text: '', segments, languages: [...new Set(segments.map((s) => s.lang))], duration: 15 };
  },
}));

vi.mock('@/lib/os/engine', () => ({
  quick: async (op: string, user: any, payload: any, opts: any) => {
    state.quick.push({ op, user: user.id, payload, opts });
    if (state.quickReply instanceof Error) throw state.quickReply;
    return state.quickReply;
  },
}));

import { POST as START } from '@/app/api/os/conversations/route';
import { POST as AUDIO } from '@/app/api/os/conversations/[id]/audio/route';
import { POST as PROCESS } from '@/app/api/os/conversations/[id]/process/route';
import { POST as ACT } from '@/app/api/os/conversations/[id]/route';
import { POST as SUGGEST } from '@/app/api/os/conversations/[id]/suggest/route';

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() as any });
const start = async (b: unknown) => json(await START(new Request('http://x/api/os/conversations', { method: 'POST', body: JSON.stringify(b) })));
const piece = async (id: string, seq: number, extra: Record<string, string> = {}) => {
  const fd = new FormData();
  fd.append('audio', new File([new Uint8Array([1, 2, 3])], `piece-${seq}.m4a`, { type: 'audio/mp4' }));
  fd.append('seq', String(seq));
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return json(await AUDIO(new Request(`http://x/api/os/conversations/${id}/audio`, { method: 'POST', body: fd }), params(id)));
};
const act = async (id: string, b: unknown) => json(await ACT(new Request(`http://x/api/os/conversations/${id}`, { method: 'POST', body: JSON.stringify(b) }), params(id)));
const conv = (id: string) => state.rows.conversations.find((c) => c.id === id);

beforeEach(() => {
  // Listening mode is the India pilot: Indian numbers.
  process.env.COUNTRY_CODE = 'IN';
  state.me = { id: 'u1', firm: 'f1', name: 'Asha Rao', role: 'partner' };
  state.rows = {
    matters: [
      { id: 'm1', firm: 'f1', name: 'Ravi Kumar v. Revenue Department', number: 'LIT-24', client: 'cl1', team: ['u1'], walled_users: [], status: 'active', case_numbers: [], court_code: '' },
      { id: 'm2', firm: 'f1', name: 'No AI matter', number: 'X', client: 'cl2', team: ['u1'], walled_users: [], status: 'active', client_ai_policy: { ai_permitted: 'no' } },
    ],
    clients: [{ id: 'cl1', firm: 'f1', name: 'Ravi Kumar', phone: '', language: '' }, { id: 'cl2', firm: 'f1', name: 'Other client' }],
    users: [{ id: 'u1', firm: 'f1', name: 'Asha Rao' }, { id: 'u2', firm: 'f1', name: 'Vikram Shah' }],
    conversations: [], sources: [],
  };
  state.audits = [];
  state.jobs = [];
  state.seq = 0;
  state.failNext = 0;
  state.transcribeCalls = [];
  state.quick = [];
  state.quickReply = null;
  state.diarized = [{ speaker: 'A', start: 0, end: 5, text: 'Sir, naa case gurinchi.', lang: 'mixed' }, { speaker: 'B', start: 5, end: 9, text: 'Notice eppudu vachindi?', lang: 'mixed' }];
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([9, 9]), { status: 200 })));
});

/** A conversation Nyaya Setu has finished with (what the engine job leaves behind). */
function ready(o: Record<string, unknown> = {}) {
  const c = {
    id: 'cv9', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'ready', matter: '', created: '2026-10-19 09:30:00.000Z',
    segments: [{ i: 0, speaker: 'A', role: 'client', start: 0, end: 5, text: 'Sir, my land.', lang: 'en' }, { i: 1, speaker: 'B', role: 'advocate', start: 5, end: 9, text: 'When did you get the notice?', lang: 'en' }],
    speakers: [{ label: 'A', role: 'client', confidence: 0.9 }, { label: 'B', role: 'advocate', confidence: 0.9 }],
    summary: 'Ravi Kumar got a notice.', languages: ['en'],
    extraction: { client_phone: '+919849012345', client_language: 'te', court_code: 'TSHC', case_numbers: ['WP/1234/2026'], fields: [] },
    match: { matter: 'm1', score: 0.86, reasons: ['Client Ravi Kumar'] },
    gaps: [{ id: 'order_date', field: 'order_date', question: 'What is the date of the order?', question_client: 'ఆర్డర్ ఏ తేదీన వచ్చింది?', why: 'Limitation', answered: false, answer: '', quote: '', source: '' },
      { id: 'client_phone', field: 'client_phone', question: "What is the client's phone number?", question_client: '', why: '', answered: false, answer: '', quote: '', source: '' }],
    audio: [{ seq: 0, file: 'piece-0_x1.m4a', seconds: 15 }, { seq: 1, file: 'piece-1_x2.m4a', seconds: 15 }],
    files: ['piece-0_x1.m4a', 'piece-1_x2.m4a'],
    ...o,
  };
  state.rows.conversations.push(c);
  return c;
}

describe('recording', () => {
  it('starts, keeps every piece, transcribes it with speakers on the conversation clock, and does not add a retry twice', async () => {
    const s = await start({ mode: 'listening' });
    expect(s.status).toBe(200);
    const id = s.body.id;
    expect(conv(id)).toMatchObject({ firm: 'f1', started_by: 'u1', mode: 'listening', status: 'recording', matter: '' });

    const a = await piece(id, 0);
    expect(a.body.segments_added).toBe(2);
    const b = await piece(id, 1, { final: '1' });
    expect(b.body.segments.map((x: any) => x.start)).toEqual([15, 20]);
    const again = await piece(id, 1);
    expect(again.body).toMatchObject({ segments_added: 0, duplicate: true });

    const c = conv(id);
    expect(c.files).toHaveLength(2);
    expect(c.audio.map((x: any) => x.seq)).toEqual([0, 1]);
    expect(c.segments.map((x: any) => x.i)).toEqual([0, 1, 2, 3]);
    expect(c.languages).toEqual(['mixed']);
  });

  it('refuses a matter whose client does not permit AI, and a piece from someone else', async () => {
    expect((await start({ mode: 'listening', matter: 'm2' })).status).toBe(403);
    const { body } = await start({ mode: 'listening', matter: 'm1' });
    state.me = { id: 'u2', firm: 'f1', name: 'Vikram', role: 'associate' };
    expect((await piece(body.id, 0)).status).toBe(404);
  });

  it('stop: 202, the whole recording transcribed once more, then the engine job', async () => {
    const { body } = await start({ mode: 'listening' });
    await piece(body.id, 0);
    await piece(body.id, 1);
    const res = await PROCESS(new Request('http://x', { method: 'POST' }), params(body.id));
    expect(res.status).toBe(202);
    expect(conv(body.id).status).toBe('processing');
    await vi.waitFor(() => expect(state.jobs).toHaveLength(1));
    expect(state.jobs[0]).toMatchObject({ kind: 'conversation_process', ref: body.id });
    expect(state.jobs[0].input.options).toBeTruthy();
    // The final pass replaced the live turns with one consistent set.
    expect(conv(body.id).segments).toHaveLength(2);
  });

  it('stuck: processing cut off by a restart is started again (final pass and job) after 10 minutes, not before', async () => {
    const c = ready({ status: 'processing', updated: new Date(Date.now() - 4 * 60_000).toISOString().replace('T', ' ') });
    let res = await PROCESS(new Request('http://x', { method: 'POST' }), params(c.id));
    expect(res.status).toBe(202);
    expect(state.jobs).toHaveLength(0);
    conv(c.id).updated = new Date(Date.now() - 11 * 60_000).toISOString().replace('T', ' ');
    res = await PROCESS(new Request('http://x', { method: 'POST' }), params(c.id));
    expect(res.status).toBe(202);
    await vi.waitFor(() => expect(state.jobs).toHaveLength(1));
  });
});

describe('when a conversation looks stuck', () => {
  it('recording with no piece for 3 minutes, or processing for 10, offers Stop and process', async () => {
    const { stuckState, STUCK_TEXT } = await import('@/lib/os/conversation-stuck');
    const now = Date.parse('2026-10-20T12:00:00Z');
    expect(stuckState({ status: 'recording', updated: '2026-10-20 11:58:30.000Z' }, now)).toBeNull();
    expect(stuckState({ status: 'recording', updated: '2026-10-20 11:56:00.000Z' }, now)).toBe('recording_stalled');
    expect(stuckState({ status: 'processing', updated: '2026-10-20 11:55:00.000Z' }, now)).toBeNull();
    expect(stuckState({ status: 'processing', updated: '2026-10-20 11:49:00.000Z' }, now)).toBe('processing_stale');
    expect(stuckState({ status: 'ready', updated: '2026-10-01 00:00:00.000Z' }, now)).toBeNull();
    expect(STUCK_TEXT.recording_stalled.body).toMatch(/kept/);
  });
});

describe('after Nyaya Setu has listened', () => {
  it('swaps a speaker\'s role', async () => {
    ready();
    const r = await act('cv9', { action: 'relabel', speaker: 'a', role: 'other' });
    expect(r.status).toBe(200);
    expect(conv('cv9').speakers[0]).toEqual({ label: 'A', role: 'other', confidence: 1, edited: true });
    expect(conv('cv9').segments[0].role).toBe('other');
  });

  it('answers a gap: marked answered with the advocate\'s words, the value kept', async () => {
    ready();
    const r = await act('cv9', { action: 'answer', gap: 'order_date', answer: 'The order is dated 12 September 2026' });
    expect(r.body.gap).toMatchObject({ answered: true, answer: 'The order is dated 12 September 2026', quote: 'The order is dated 12 September 2026', source: 'advocate' });
    expect(conv('cv9').extraction.fields).toContainEqual(expect.objectContaining({ field: 'order_date', value: 'The order is dated 12 September 2026' }));
    expect((await act('cv9', { action: 'answer', gap: 'client_phone', answer: '12' })).status).toBe(400);
  });

  it('files to an existing matter: transcript and audio become matter sources, the matter and client gain what was heard', async () => {
    ready();
    const r = await act('cv9', { action: 'file', target: 'existing', matter: 'm1' });
    expect(r.body).toEqual({ matter: 'm1' });
    const c = conv('cv9');
    expect(c).toMatchObject({ status: 'filed', matter: 'm1' });
    const sources = state.rows.sources;
    expect(sources).toHaveLength(2);
    expect(sources.every((s) => s.origin === 'listening' && s.matter === 'm1')).toBe(true);
    expect(sources[0]).toMatchObject({ status: 'queued', filename: expect.stringMatching(/\.txt$/) });
    expect(c.source).toBe(sources[0].id);
    expect(c.audio.every((a: any) => a.source === sources[1].id)).toBe(true);
    expect(state.rows.matters[0]).toMatchObject({ case_numbers: ['WP/1234/2026'], court_code: 'TSHC' });
    expect(state.rows.clients[0]).toMatchObject({ phone: '+919849012345', language: 'te' });
    expect(state.audits.map((a) => a.type)).toContain('conversation.filed');
    // Filed once only.
    expect((await act('cv9', { action: 'file', target: 'existing', matter: 'm1' })).status).toBe(409);
  });

  it('a gap answered after filing writes to the matter\'s client', async () => {
    ready({ status: 'filed', matter: 'm1' });
    await act('cv9', { action: 'answer', gap: 'client_phone', answer: '98480 22222' });
    expect(state.rows.clients[0].phone).toBe('+919848022222');
  });

  it('files as a new matter from flat intake fields, with court, case numbers, phone and language', async () => {
    ready({ match: null });
    const r = await act('cv9', { action: 'file', target: 'new', fields: {
      client_name: 'Lakshmi Devi', matter_name: 'Lakshmi Devi v. GHMC', matter_number: 'LIT-30', matter_type: 'Writ petition',
      responsible_partner: 'Vikram Shah', team: 'Vikram Shah', court_code: 'TSHC', case_numbers: ['W.P. No. 77 of 2026'], client_phone: '9849011111', client_language: 'hi',
    } });
    expect(r.status).toBe(200);
    const m = state.rows.matters.find((x) => x.id === r.body.matter);
    expect(m).toMatchObject({ name: 'Lakshmi Devi v. GHMC', number: 'LIT-30', practice: 'Litigation', court_code: 'TSHC', case_numbers: ['WP/77/2026'], responsible_partner: 'u2' });
    expect(m.team.sort()).toEqual(['u1', 'u2']);
    const client = state.rows.clients.find((c) => c.id === m.client);
    expect(client).toMatchObject({ name: 'Lakshmi Devi', phone: '+919849011111', language: 'hi' });
    expect(conv('cv9')).toMatchObject({ status: 'filed', matter: m.id });
  });

  it('a new matter needs a client and a name, in plain words; the number is optional', async () => {
    ready({ extraction: {} });
    const r = await act('cv9', { action: 'file', target: 'new', fields: { client_name: 'X' } });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Add the matter name.');
  });

  it('with no matter number the firm\'s next one is given; questions the form answered stop asking', async () => {
    ready({ match: null });
    state.rows.matters.push({ id: 'm7', firm: 'f1', name: 'Old', number: `${String(new Date().getUTCFullYear() % 100).padStart(2, '0')}-0006`, client: 'cl1', team: ['u1'], status: 'active' });
    const r = await act('cv9', { action: 'file', target: 'new', fields: { client_name: 'Ravi Kumar', matter_name: 'Ravi Kumar v. Tahsildar', client_phone: '98480 12345' } });
    expect(r.status).toBe(200);
    const m = state.rows.matters.find((x) => x.id === r.body.matter);
    expect(m.number).toMatch(/^\d{2}-0007$/);
    // The phone was typed on the form, so the gap asking for it is answered from the matter.
    const gaps = conv('cv9').gaps;
    expect(gaps.find((g: any) => g.field === 'client_phone')).toMatchObject({ answered: true, answer: '+919848012345', source: 'matter' });
    expect(gaps.find((g: any) => g.field === 'order_date').answered).toBe(false);
  });

  it('two taps on Open matter open one matter', async () => {
    ready({ match: null });
    const fields = { client_name: 'Ravi Kumar', matter_name: 'Ravi Kumar v. Tahsildar' };
    const [a, b] = await Promise.all([act('cv9', { action: 'file', target: 'new', fields }), act('cv9', { action: 'file', target: 'new', fields })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(state.rows.matters.filter((m) => m.name === 'Ravi Kumar v. Tahsildar')).toHaveLength(1);
  });

  it('a conversation recorded in a matter cannot open another one', async () => {
    ready({ matter: 'm1' });
    expect((await act('cv9', { action: 'file', target: 'new', fields: { client_name: 'X', matter_name: 'Another one' } })).status).toBe(400);
  });

  it('discard keeps everything and marks it', async () => {
    ready();
    expect((await act('cv9', { action: 'discard' })).status).toBe(200);
    expect(conv('cv9')).toMatchObject({ status: 'discarded', segments: expect.any(Array), files: ['piece-0_x1.m4a', 'piece-1_x2.m4a'] });
  });

  it('someone else cannot see or act on an unfiled conversation', async () => {
    ready();
    state.me = { id: 'u2', firm: 'f1', name: 'Vikram', role: 'associate' };
    expect((await act('cv9', { action: 'discard' })).status).toBe(404);
  });
});

// ── Pilot feedback round 1 (2026-10-19) ──────────────────────────────────────

describe('discard and restore (Recently discarded, 24 hours)', () => {
  it('discard: to Recently discarded with when, who and the status before; restorable until 24 hours later', async () => {
    ready();
    const before = Date.now();
    const r = await act('cv9', { action: 'discard' });
    expect(r.status).toBe(200);
    const c = conv('cv9');
    expect(c).toMatchObject({ status: 'discarded', discarded_by: 'u1', prev_status: 'ready' });
    const at = Date.parse(c.discarded_at);
    expect(at).toBeGreaterThanOrEqual(before);
    expect(r.body).toEqual({ ok: true, restore_until: new Date(at + 86_400_000).toISOString() });
    expect(state.audits.at(-1)).toMatchObject({ type: 'conversation.discarded', resourceId: 'cv9', detail: { prev_status: 'ready' } });
    // Twice: the first time stands.
    const again = await act('cv9', { action: 'discard' });
    expect(again.body.restore_until).toBe(r.body.restore_until);
    expect(conv('cv9').prev_status).toBe('ready');
  });

  it('only from recording, ready or failed: not while Nyaya Setu is working, not once filed', async () => {
    ready({ status: 'failed' });
    expect((await act('cv9', { action: 'discard' })).status).toBe(200);
    expect(conv('cv9').prev_status).toBe('failed');
    state.rows.conversations = [];
    ready({ status: 'processing', updated: new Date().toISOString() });
    const p = await act('cv9', { action: 'discard' });
    expect(p.status).toBe(409);
    expect(conv('cv9').status).toBe('processing');
    state.rows.conversations = [];
    ready({ status: 'filed', matter: 'm1' });
    expect((await act('cv9', { action: 'discard' })).status).toBe(409);
  });

  it('a recording discarded and restored comes back as recording, so it can be sent', async () => {
    const { body } = await start({ mode: 'listening' });
    await piece(body.id, 0);
    expect((await act(body.id, { action: 'discard' })).status).toBe(200);
    expect(conv(body.id)).toMatchObject({ status: 'discarded', prev_status: 'recording' });
    // A piece arriving after Discard is refused, not added.
    expect((await piece(body.id, 1)).status).toBe(409);
    const r = await act(body.id, { action: 'restore' });
    expect(r).toEqual({ status: 200, body: { ok: true, status: 'recording' } });
    expect(conv(body.id)).toMatchObject({ status: 'recording', discarded_at: '', discarded_by: '', prev_status: '' });
    expect(state.audits.at(-1)).toMatchObject({ type: 'conversation.restored', detail: { status: 'recording' } });
    // Back to recording: Send to Nyaya Setu works.
    expect((await PROCESS(new Request('http://x', { method: 'POST' }), params(body.id))).status).toBe(202);
  });

  it('410 after 24 hours, with the reason; the data stays', async () => {
    ready({ status: 'discarded', prev_status: 'ready', discarded_by: 'u1', discarded_at: new Date(Date.now() - 24 * 3_600_000 - 60_000).toISOString() });
    const r = await act('cv9', { action: 'restore' });
    expect(r).toEqual({ status: 410, body: { error: 'This recording was discarded more than 24 hours ago' } });
    expect(conv('cv9')).toMatchObject({ status: 'discarded', segments: expect.any(Array), files: expect.any(Array) });
  });

  it('just inside 24 hours still restores; restoring what is not discarded is refused', async () => {
    ready({ status: 'discarded', prev_status: 'failed', discarded_at: new Date(Date.now() - 23.9 * 3_600_000).toISOString() });
    expect((await act('cv9', { action: 'restore' })).body).toEqual({ ok: true, status: 'failed' });
    expect((await act('cv9', { action: 'restore' })).status).toBe(409);
  });

  it('a conversation discarded before this change (no prev_status) comes back ready if Nyaya Setu had read it', async () => {
    ready({ status: 'discarded', updated: new Date(Date.now() - 3_600_000).toISOString() });
    expect((await act('cv9', { action: 'restore' })).body).toEqual({ ok: true, status: 'ready' });
  });

  it('nobody else can restore it', async () => {
    ready({ status: 'discarded', prev_status: 'ready', discarded_at: new Date().toISOString() });
    state.me = { id: 'u2', firm: 'f1', name: 'Vikram', role: 'associate' };
    expect((await act('cv9', { action: 'restore' })).status).toBe(404);
  });
});

describe('relabel with a name', () => {
  it('sets the name, marks the speaker edited, and keeps the role', async () => {
    ready();
    const r = await act('cv9', { action: 'relabel', speaker: 'b', name: 'Hemanth' });
    expect(r.status).toBe(200);
    expect(r.body.speakers[1]).toEqual({ label: 'B', role: 'advocate', confidence: 0.9, name: 'Hemanth', name_confidence: 1, edited: true });
    expect(conv('cv9').speakers[1]).toEqual(r.body.speakers[1]);
    expect(state.audits.at(-1)).toMatchObject({ type: 'conversation.relabelled', summary: 'Asha Rao marked speaker B named Hemanth' });
  });

  it('role and name together; an empty name clears it; over 80 characters is refused', async () => {
    ready();
    await act('cv9', { action: 'relabel', speaker: 'A', role: 'client', name: 'Devi Priya' });
    expect(conv('cv9').speakers[0]).toEqual({ label: 'A', role: 'client', confidence: 1, name: 'Devi Priya', name_confidence: 1, edited: true });
    await act('cv9', { action: 'relabel', speaker: 'A', name: '' });
    expect(conv('cv9').speakers[0]).toEqual({ label: 'A', role: 'client', confidence: 1, edited: true });
    expect((await act('cv9', { action: 'relabel', speaker: 'A', name: 'x'.repeat(81) })).status).toBe(400);
    expect((await act('cv9', { action: 'relabel', speaker: 'A' })).status).toBe(400);
  });

  it('while recording, a voice can be named before Nyaya Setu knows its role', async () => {
    const { body } = await start({ mode: 'listening' });
    await piece(body.id, 0);
    const r = await act(body.id, { action: 'relabel', speaker: 'A', name: 'Devi Priya' });
    expect(r.body.speakers).toEqual([{ label: 'A', confidence: 0, name: 'Devi Priya', name_confidence: 1, edited: true }]);
  });
});

describe('What did I miss? (/suggest)', () => {
  const suggest = async (id: string, b: unknown = {}) => json(await SUGGEST(new Request(`http://x/api/os/conversations/${id}/suggest`, { method: 'POST', body: JSON.stringify(b) }), params(id)));
  const Q = [
    { question: 'What is the FIR number and police station?', why: 'To find the case file.' },
    { question: 'When is the next hearing?', why: 'So nothing is missed.' },
    { question: 'Do you have the payment receipt?', why: 'Proof of the money paid.' },
  ];

  it('asks Nyaya Setu (through the engine, at most 25 s) and keeps the questions as open suggestions', async () => {
    ready({ status: 'recording', speakers: [] });
    state.quickReply = { questions: Q };
    const r = await suggest('cv9');
    expect(r.status).toBe(200);
    expect(r.body.questions.map((q: any) => q.question)).toEqual(Q.map((q) => q.question));
    expect(r.body.questions.every((q: any) => /^q[0-9a-f]{10}$/.test(q.id) && q.why)).toBe(true);
    expect(state.quick).toEqual([{ op: 'conversation_suggest', user: 'u1', payload: { conversation: 'cv9', asked: [] }, opts: { timeoutMs: 25_000 } }]);
    expect(conv('cv9').suggestions.every((s: any) => s.state === 'open')).toBe(true);
    expect(conv('cv9').suggestions_at).toBeTruthy();
  });

  it('at most one model call per 20 s: in between, the stored open questions', async () => {
    ready({ status: 'recording' });
    state.quickReply = { questions: Q };
    await suggest('cv9');
    const again = await suggest('cv9');
    expect(state.quick).toHaveLength(1);
    expect(again.body.questions).toHaveLength(3);
    conv('cv9').suggestions_at = new Date(Date.now() - 21_000).toISOString();
    state.quickReply = { questions: [] };
    await suggest('cv9');
    expect(state.quick).toHaveLength(2);
  });

  it('dismissed and asked questions are never offered again, even in other words; mark can reopen one', async () => {
    ready({ status: 'ready' });
    state.quickReply = { questions: Q };
    const first = await suggest('cv9');
    const [fir, hearing] = first.body.questions;
    expect(await suggest('cv9', { action: 'mark', id: fir.id, state: 'dismissed' })).toEqual({ status: 200, body: { ok: true } });
    await suggest('cv9', { action: 'mark', id: hearing.id, state: 'asked' });
    conv('cv9').suggestions_at = new Date(Date.now() - 21_000).toISOString();
    state.quickReply = { questions: [{ question: 'What is the FIR number and the police station name?', why: 'x' }, { question: 'When is the next hearing date?', why: 'x' }, { question: 'Has the car been returned?', why: 'Relief.' }] };
    const second = await suggest('cv9');
    // What Nyaya Setu was told is already asked or set aside.
    expect(state.quick[1].payload.asked).toEqual([
      { question: Q[0].question, state: 'dismissed' }, { question: Q[1].question, state: 'asked' }, { question: Q[2].question, state: 'open' },
    ]);
    expect(second.body.questions.map((q: any) => q.question)).toEqual(['Do you have the payment receipt?', 'Has the car been returned?']);
    expect(conv('cv9').suggestions.map((s: any) => s.state)).toEqual(['dismissed', 'asked', 'open', 'open']);
    await suggest('cv9', { action: 'mark', id: fir.id, state: 'open' });
    expect((await suggest('cv9')).body.questions.map((q: any) => q.id)).toContain(fir.id);
    expect((await suggest('cv9', { action: 'mark', id: 'nope', state: 'asked' })).status).toBe(400);
    expect((await suggest('cv9', { action: 'mark', id: fir.id, state: 'later' })).status).toBe(400);
  });

  it('only while recording or ready; nothing heard yet means no model call', async () => {
    ready({ status: 'filed', matter: 'm1' });
    expect((await suggest('cv9')).status).toBe(409);
    state.rows.conversations = [];
    ready({ status: 'recording', segments: [] });
    expect((await suggest('cv9')).body).toEqual({ questions: [] });
    expect(state.quick).toHaveLength(0);
  });

  it('when Nyaya Setu is unavailable: 502, and the next tap asks again', async () => {
    ready({ status: 'recording' });
    state.quickReply = new Error('Nyaya Setu is unavailable (500)');
    const r = await suggest('cv9');
    expect(r.status).toBe(502);
    expect(conv('cv9').suggestions_at).toBe('');
    state.quickReply = { questions: Q };
    expect((await suggest('cv9')).body.questions).toHaveLength(3);
  });

  it('someone else gets a 404', async () => {
    ready({ status: 'recording' });
    state.me = { id: 'u2', firm: 'f1', name: 'Vikram', role: 'associate' };
    expect((await suggest('cv9')).status).toBe(404);
  });
});

describe('progress after Send to Nyaya Setu', () => {
  it('Send writes "transcribing" with the time left from the audio length', async () => {
    const { body } = await start({ mode: 'listening' });
    await piece(body.id, 0, { seconds: '15' });
    await piece(body.id, 1, { seconds: '15' });
    await PROCESS(new Request('http://x', { method: 'POST' }), params(body.id));
    // 30 s of audio: 20 + 0.12 x 30 = 24 s to transcribe (rounded), then about 60 s for the engine.
    expect(conv(body.id).progress).toMatchObject({ stage: 'transcribing', pct: 10, eta_seconds: 84 });
    expect(Date.parse(conv(body.id).progress.updated)).toBeGreaterThan(0);
    await vi.waitFor(() => expect(state.jobs).toHaveLength(1));
  });

  it('nothing heard: failed, and the bar says so', async () => {
    const { body } = await start({ mode: 'listening' });
    state.diarized = [];
    await piece(body.id, 0);
    await PROCESS(new Request('http://x', { method: 'POST' }), params(body.id));
    await vi.waitFor(() => expect(conv(body.id).status).toBe('failed'));
    expect(conv(body.id).progress).toMatchObject({ stage: 'failed', eta_seconds: null });
  });
});

describe('a live piece that fails', () => {
  it('is answered at once with the error, tried once more in the background, and merged when that works', async () => {
    const { body } = await start({ mode: 'listening' });
    await piece(body.id, 0);
    state.failNext = 1;
    const r = await piece(body.id, 1);
    expect(r.body).toMatchObject({ segments_added: 0, error: 'Transcription took too long. Try a shorter recording.', retrying: true });
    await vi.waitFor(() => expect(conv(body.id).audio[1].error).toBeUndefined());
    expect(conv(body.id).segments.map((s: any) => s.start)).toEqual([0, 5, 15, 20]);
    // Live pieces ask for the quick, capped transcription with the piece budget.
    expect(state.transcribeCalls.every((o) => o.piece === true && o.timeoutMs === 90_000)).toBe(true);
    expect(state.transcribeCalls).toHaveLength(3);
  });

  it('a retry that also fails leaves the error for the final pass', async () => {
    const { body } = await start({ mode: 'listening' });
    state.failNext = 2;
    await piece(body.id, 0);
    await vi.waitFor(() => expect(state.transcribeCalls).toHaveLength(2));
    expect(conv(body.id).audio[0].error).toBeTruthy();
    expect(conv(body.id).segments).toEqual([]);
  });

  it('when Stop came before the retry finished, the retry adds nothing (the final pass reads everything)', async () => {
    const { retryPiece } = await import('@/lib/os/conversation-server');
    ready({ status: 'processing', segments: [], audio: [{ seq: 0, file: 'piece-0_x1.m4a', seconds: 15, error: 'Transcription took too long. Try a shorter recording.' }] });
    const merged = await retryPiece(state.me, 'cv9', new Blob([new Uint8Array([1])]), 'piece-0.m4a', 0, { prompt: '', offset: 0, context: [] });
    expect(merged).toBe(false);
    expect(conv('cv9').segments).toEqual([]);
    expect(conv('cv9').audio[0].error).toBeTruthy();
  });

  it('after a final pass that worked, no piece keeps an error', async () => {
    ready({ status: 'recording', audio: [{ seq: 0, file: 'piece-0_x1.m4a', seconds: 15 }, { seq: 1, file: 'piece-1_x2.m4a', seconds: 15, error: 'Transcription took too long. Try a shorter recording.' }] });
    await PROCESS(new Request('http://x', { method: 'POST' }), params('cv9'));
    await vi.waitFor(() => expect(state.jobs).toHaveLength(1));
    expect(conv('cv9').audio).toEqual([{ seq: 0, file: 'piece-0_x1.m4a', seconds: 15 }, { seq: 1, file: 'piece-1_x2.m4a', seconds: 15 }]);
  });

  it('if the final pass fails, the failed pieces are transcribed again and their errors cleared', async () => {
    ready({ status: 'recording', segments: [{ i: 0, speaker: 'A', role: '', start: 0, end: 5, text: 'Sir, my land.', lang: 'en' }], audio: [{ seq: 0, file: 'piece-0_x1.m4a', seconds: 15 }, { seq: 1, file: 'piece-1_x2.m4a', seconds: 15, error: 'Transcription took too long. Try a shorter recording.' }] });
    state.failNext = 1;
    await PROCESS(new Request('http://x', { method: 'POST' }), params('cv9'));
    await vi.waitFor(() => expect(state.jobs).toHaveLength(1));
    expect(conv('cv9').audio[1].error).toBeUndefined();
    expect(conv('cv9').segments.map((s: any) => s.start)).toEqual([0, 15, 20]);
  });
});
