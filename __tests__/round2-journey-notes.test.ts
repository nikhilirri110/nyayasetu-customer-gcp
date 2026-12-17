import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb';

// Round 2 spec 5 to 7: journey events (manual, confirm, dismiss, edit with
// history), rich notes (attachments, Markdown references, pin to the journey,
// soft delete) and the evening hearing update (what it writes), all through
// the matter boundary (team, wall, deleted matter).
const state = vi.hoisted(() => ({ pb: null as any, audits: [] as any[], me: null as any, jobs: [] as any[], jobFails: false }));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  const requireMatter = async (_req: Request, id: string) => {
    const m = state.pb.data.matters.find((x: any) => x.id === id);
    if (!m || m.firm !== state.me.firm || m.status === 'deleted') throw new real.HttpError(404, 'Matter not found');
    if ((m.walled_users || []).includes(state.me.id)) throw new real.HttpError(403, 'You are screened from this matter by an ethical wall');
    if (!m.team.includes(state.me.id)) throw new real.HttpError(403, 'You are not on this matter team');
    return { user: state.me, userPb: null, pb: state.pb, matter: { ...m } };
  };
  return {
    ...real,
    adminPb: async () => state.pb,
    audit: async (e: any) => { state.audits.push(e); return {}; },
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    requireMatter,
  };
});
vi.mock('@/lib/os/jobs', () => ({
  queueJob: async (_u: any, kind: string, o: any) => { if (state.jobFails) throw new Error('busy'); state.jobs.push({ kind, ...o }); return { id: `job${state.jobs.length}` }; },
}));

import { POST as ADD_EVENT } from '@/app/api/os/matters/[id]/events/route';
import { POST as EVENT } from '@/app/api/os/matters/[id]/events/[eid]/route';
import { POST as ADD_NOTE } from '@/app/api/os/matters/[id]/notes/route';
import { POST as NOTE } from '@/app/api/os/matters/[id]/notes/[nid]/route';
import { POST as HEARING_UPDATE } from '@/app/api/os/matters/[id]/hearing-update/route';
import { attachmentRefs, plainText, rewriteAttachmentRefs, storedNames } from '@/lib/os/notes';
import { nextDateLine, outcomesText } from '@/lib/os/journey';

const F = 'firm00000000001';
const U1 = 'user00000000001';
const U2 = 'user00000000002';
const U3 = 'user00000000003';
const M1 = 'mttr00000000001';
const M2 = 'mttr00000000002';

const json = async (fn: any, body: unknown, params: Record<string, string>) => {
  const res = await fn(new Request('http://localhost/api/os/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status as number, json: await res.json() as any };
};
const multipart = async (fn: any, fields: Record<string, string | string[] | File | File[]>, params: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) { if (typeof x === 'string') form.append(k, x); else form.append(k, x, x.name); }
  const res = await fn(new Request('http://localhost/api/os/x', { method: 'POST', body: form }), { params: Promise.resolve(params) });
  return { status: res.status as number, json: await res.json() as any };
};
const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);

beforeEach(() => {
  state.audits = [];
  state.jobs = [];
  state.jobFails = false;
  state.me = { id: U1, firm: F, name: 'Ravi', role: 'associate' };
  state.pb = fakePb({
    firms: [{ id: F, settings: { model_policy: { hearing_capture: true } } }],
    matters: [
      { id: M1, firm: F, team: [U1, U2, U3], walled_users: [U3], status: 'active' },
      { id: M2, firm: F, team: [U2], walled_users: [], status: 'active' },
    ],
    deadlines: [
      { id: 'dl0000000000001', matter: M1, kind: 'hearing', title: 'Listed for hearing', due: '2026-10-20 12:00:00.000Z', all_day: true, status: 'open', origin: 'causelist', court: 'Telangana High Court, COURT NO. 21', court_hall: 'COURT NO. 21', item_no: '14' },
      { id: 'dl0000000000002', matter: M1, kind: 'hearing', title: 'Listed for hearing', due: '2026-10-24 12:00:00.000Z', all_day: true, status: 'open', origin: 'causelist', court_hall: 'COURT NO. 21', item_no: '', verified_at: '2026-10-23 12:00:00.000Z' },
      { id: 'dl0000000000003', matter: M2, kind: 'hearing', title: 'Other', due: '2026-10-20 12:00:00.000Z', status: 'open' },
    ],
    matter_events: [
      { id: 'ev0000000000001', firm: F, matter: M1, date: '2026-10-20 12:00:00.000Z', kind: 'adjourned_suggested', title: "Not in today's final list: possibly adjourned. Confirm?", detail: '', status: 'suggested', source: 'causelist', refs: {}, data: {}, history: [], dedupe: 'adjourned:2026-10-20' },
      { id: 'ev0000000000002', firm: F, matter: M2, date: '2026-10-20 12:00:00.000Z', kind: 'other', title: 'M2 event', status: 'confirmed', dedupe: 'x', history: [] },
    ],
    matter_notes: [],
    hearing_notes: [],
  });
});

const events = () => state.pb.data.matter_events.filter((e: any) => e.matter === M1);
const notes = () => state.pb.data.matter_notes;

describe('journey events API', () => {
  it('adds a manual event, confirmed, by the advocate', async () => {
    const r = await json(ADD_EVENT, { date: '2026-10-22', kind: 'filing', title: 'Counter filed by hand', detail: 'Filed at the registry' }, { id: M1 });
    expect(r.status).toBe(200);
    const ev = state.pb.data.matter_events.find((e: any) => e.id === r.json.id);
    expect(ev).toMatchObject({ firm: F, matter: M1, kind: 'filing', title: 'Counter filed by hand', source: 'lawyer', status: 'confirmed', actor: U1, date: '2026-10-22 12:00:00.000Z' });
    expect(ev.dedupe).toMatch(/^manual:[0-9a-f]{16}$/);
    expect(state.audits[0]).toMatchObject({ type: 'journey.event_added', matter: M1 });
  });

  it('confirms, dismisses and edits, keeping the earlier version', async () => {
    expect((await json(EVENT, { action: 'confirm' }, { id: M1, eid: 'ev0000000000001' })).json.event.status).toBe('confirmed');
    const r = await json(EVENT, { action: 'edit', title: 'Adjourned by the court', date: '2026-10-21', data: { note: 'x' } }, { id: M1, eid: 'ev0000000000001' });
    expect(r.json.event).toMatchObject({ title: 'Adjourned by the court', date: '2026-10-21 12:00:00.000Z', data: { note: 'x' } });
    expect(r.json.event.history).toHaveLength(2);
    expect(r.json.event.history[0].before).toMatchObject({ status: 'suggested' });
    expect(r.json.event.history[1].before).toMatchObject({ title: "Not in today's final list: possibly adjourned. Confirm?", status: 'confirmed' });
    expect((await json(EVENT, { action: 'dismiss' }, { id: M1, eid: 'ev0000000000001' })).json.event.status).toBe('dismissed');
    expect(state.audits.map((a) => a.type)).toEqual(['journey.event_confirmed', 'journey.event_edited', 'journey.event_dismissed']);
  });

  it('an edited suggestion counts as confirmed', async () => {
    const r = await json(EVENT, { action: 'edit', detail: 'Court did not sit' }, { id: M1, eid: 'ev0000000000001' });
    expect(r.json.event.status).toBe('confirmed');
  });

  it('refuses suggestions typed by hand, other matters\' events, walls and outsiders', async () => {
    expect((await json(ADD_EVENT, { date: '2026-10-22', kind: 'adjourned_suggested', title: 'x' }, { id: M1 })).status).toBe(400);
    expect((await json(ADD_EVENT, { date: '22/10/2026', kind: 'other', title: 'x' }, { id: M1 })).status).toBe(400);
    expect((await json(EVENT, { action: 'edit' }, { id: M1, eid: 'ev0000000000001' })).status).toBe(400);
    expect((await json(EVENT, { action: 'confirm' }, { id: M1, eid: 'ev0000000000002' })).status).toBe(404);
    expect((await json(ADD_EVENT, { date: '2026-10-22', kind: 'other', title: 'x' }, { id: M2 })).status).toBe(403);
    state.me = { id: U3, firm: F, name: 'Walled', role: 'partner' };
    expect((await json(EVENT, { action: 'confirm' }, { id: M1, eid: 'ev0000000000001' })).status).toBe(403);
    state.pb.data.matters[0].status = 'deleted';
    state.me = { id: U1, firm: F, name: 'Ravi', role: 'associate' };
    expect((await json(ADD_EVENT, { date: '2026-10-22', kind: 'other', title: 'x' }, { id: M1 })).status).toBe(404);
  });
});

describe('notes helpers', () => {
  it('finds and rewrites attachment references, typed or URL-encoded', () => {
    const md = '![Order](attachment:order.jpg) and [the map](attachment:survey%20map.pdf) and attachment:missing.png';
    expect(attachmentRefs(md)).toEqual(['order.jpg', 'survey map.pdf', 'missing.png']);
    const out = rewriteAttachmentRefs(md, new Map([['order.jpg', 'order_k3j9x0aa1b.jpg'], ['survey map.pdf', 'survey_map_2b9c0d1e2f.pdf']]));
    expect(out).toBe('![Order](attachment:order_k3j9x0aa1b.jpg) and [the map](attachment:survey_map_2b9c0d1e2f.pdf) and attachment:missing.png');
  });

  it('matches uploads to the names PocketBase stored them under', () => {
    expect(storedNames(['a_1111111111.pdf'], ['a_1111111111.pdf', 'order_k3j9x0aa1b.jpg', 'survey_map_2b9c0d1e2f.pdf'], ['order.jpg', 'survey map.pdf'])).toEqual([
      { name: 'order.jpg', stored: 'order_k3j9x0aa1b.jpg' }, { name: 'survey map.pdf', stored: 'survey_map_2b9c0d1e2f.pdf' },
    ]);
  });

  it('plain text for a one-line detail', () => {
    expect(plainText('## Heard\n**Judge** asked for [the map](attachment:m.pdf)\n- [ ] file counter')).toBe('Heard Judge asked for [the map] file counter');
  });
});

describe('notes API', () => {
  it('creates a note with attachments, Markdown kept, references pointing at the stored files', async () => {
    const r = await multipart(ADD_NOTE, { kind: 'note', body: '# Site visit\n![Gate](attachment:gate.jpg)', files: [file('gate.jpg'), file('deed.pdf')] }, { id: M1 });
    expect(r.status).toBe(200);
    expect(r.json.files).toEqual([{ name: 'gate.jpg', stored: 'gate.jpg' }, { name: 'deed.pdf', stored: 'deed.pdf' }]);
    expect(notes()[0]).toMatchObject({ firm: F, matter: M1, author: U1, kind: 'note', title: 'Site visit', body: '# Site visit\n![Gate](attachment:gate.jpg)', files: ['gate.jpg', 'deed.pdf'], pinned: 'false' });
    expect(state.audits[0]).toMatchObject({ type: 'note.added', summary: 'Ravi added a note with 2 files' });
  });

  it('refuses an empty note, a bad kind, a file the matter does not take, or one over 50 MB', async () => {
    expect((await multipart(ADD_NOTE, { body: '  ' }, { id: M1 })).status).toBe(400);
    expect((await multipart(ADD_NOTE, { kind: 'diary', body: 'x' }, { id: M1 })).status).toBe(400);
    expect((await multipart(ADD_NOTE, { body: 'x', files: [file('run.exe')] }, { id: M1 })).status).toBe(400);
    const big = file('big.pdf', 51 * 1024 * 1024);
    expect((await multipart(ADD_NOTE, { body: 'x', files: [big] }, { id: M1 })).status).toBe(400);
    expect(notes()).toHaveLength(0);
  });

  it('updates text and files: adds new ones, removes named ones', async () => {
    const { json: made } = await multipart(ADD_NOTE, { body: 'v1', files: [file('a.pdf'), file('b.pdf')] }, { id: M1 });
    const r = await multipart(NOTE, { action: 'update', body: 'v2 ![c](attachment:c.png)', files: [file('c.png')], remove: 'a.pdf' }, { id: M1, nid: made.id });
    expect(r.json).toEqual({ ok: true, files: [{ name: 'c.png', stored: 'c.png' }] });
    expect(notes()[0]).toMatchObject({ body: 'v2 ![c](attachment:c.png)', files: ['b.pdf', 'c.png'], updated_by: U1 });
    // JSON works for a change without files.
    expect((await json(NOTE, { action: 'update', title: 'Renamed' }, { id: M1, nid: made.id })).status).toBe(200);
    expect(notes()[0].title).toBe('Renamed');
    expect((await json(NOTE, { action: 'update' }, { id: M1, nid: made.id })).status).toBe(400);
  });

  it('pinning puts the note on the journey; unpinning dismisses it, kept with history', async () => {
    const { json: made } = await multipart(ADD_NOTE, { kind: 'idea', title: 'Use Section 5', body: 'Condonation of delay' }, { id: M1 });
    await json(NOTE, { action: 'pin' }, { id: M1, nid: made.id });
    const ev = () => events().find((e: any) => e.dedupe === `note:${made.id}`);
    expect(ev()).toMatchObject({ kind: 'note', title: 'Use Section 5', detail: 'Condonation of delay', status: 'confirmed', refs: { note: made.id }, actor: U1 });
    await json(NOTE, { action: 'unpin' }, { id: M1, nid: made.id });
    expect(ev()).toMatchObject({ status: 'dismissed', history: [expect.objectContaining({ before: expect.objectContaining({ status: 'confirmed' }) })] });
    await json(NOTE, { action: 'pin' }, { id: M1, nid: made.id });
    expect(ev().status).toBe('confirmed');
    expect(events().filter((e: any) => e.dedupe === `note:${made.id}`)).toHaveLength(1);
  });

  it('deleting is soft: hidden (deleted_at), kept, its pin withdrawn; only the author, a partner or an admin', async () => {
    const { json: made } = await multipart(ADD_NOTE, { body: 'Private thought', pinned: 'true' }, { id: M1 });
    state.me = { id: U2, firm: F, name: 'Sita', role: 'associate' };
    expect((await json(NOTE, { action: 'delete' }, { id: M1, nid: made.id })).status).toBe(403);
    state.me = { id: U1, firm: F, name: 'Ravi', role: 'associate' };
    expect((await json(NOTE, { action: 'delete' }, { id: M1, nid: made.id })).json).toEqual({ ok: true });
    expect(notes()[0]).toMatchObject({ body: 'Private thought', deleted_by: U1 });
    expect(notes()[0].deleted_at).toBeTruthy();
    expect(events().find((e: any) => e.dedupe === `note:${made.id}`).status).toBe('dismissed');
    // A deleted note cannot be changed again.
    expect((await json(NOTE, { action: 'pin' }, { id: M1, nid: made.id })).status).toBe(404);
  });

  it('keeps notes inside their matter and its team', async () => {
    const { json: made } = await multipart(ADD_NOTE, { body: 'x' }, { id: M1 });
    expect((await json(NOTE, { action: 'pin' }, { id: M2, nid: made.id })).status).toBe(403);
    state.me = { id: U2, firm: F, name: 'Sita', role: 'associate' };
    expect((await json(NOTE, { action: 'pin' }, { id: M2, nid: made.id })).status).toBe(404);
    state.me = { id: U3, firm: F, name: 'Walled', role: 'partner' };
    expect((await multipart(ADD_NOTE, { body: 'x' }, { id: M1 })).status).toBe(403);
  });
});

describe('hearing update', () => {
  it('writes the outcome, the next hearing, the notes, the journey and asks Nyaya Setu to read the note', async () => {
    const r = await multipart(HEARING_UPDATE, {
      hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: ['adjourned', 'notice_issued'], next_date: '2026-10-28', court_hall: 'COURT NO. 21', item_no: '3',
      note: 'Judge **adjourned**; notice to R2. ![Order](attachment:order.jpg)', note_files: [file('order.jpg')], audio: [file('dictation.m4a')],
      idea: 'Look up Section 5 of the Limitation Act', idea_files: [file('judgment.pdf')],
    }, { id: M1 });
    expect(r.status).toBe(200);
    const j = r.json;
    expect(j).toMatchObject({ ok: true, hearing: 'dl0000000000001', closing: false, job: 'job1', notes: { note: expect.any(String), idea: expect.any(String) } });

    // The hearing is done, with its outcome and who recorded it.
    const dl = (id: string) => state.pb.data.deadlines.find((d: any) => d.id === id);
    expect(dl('dl0000000000001')).toMatchObject({ status: 'met', outcome: ['adjourned', 'notice_issued'], updated_by: U1 });
    // The next hearing: new, verified, origin hearing_update.
    expect(dl(j.next_deadline)).toMatchObject({ matter: M1, kind: 'hearing', status: 'open', due: '2026-10-28 12:00:00.000Z', all_day: true, origin: 'hearing_update', verified_by: U1, confirmed: true, court_hall: 'COURT NO. 21', item_no: '3', court: 'Telangana High Court, COURT NO. 21' });

    // Notes: the hearing note keeps the photo and the dictation; the idea is a research note.
    const note = notes().find((n: any) => n.id === j.notes.note);
    expect(note).toMatchObject({ kind: 'hearing', title: 'Hearing on 20 Oct 2026', files: ['order.jpg', 'dictation.m4a'], hearing: 'dl0000000000001', held_on: '2026-10-20 12:00:00.000Z', next_date: '2026-10-28 12:00:00.000Z', hearing_note: j.hearing_note });
    expect(JSON.parse(note.outcomes)).toEqual(['adjourned', 'notice_issued']);
    const idea = notes().find((n: any) => n.id === j.notes.idea);
    expect(idea).toMatchObject({ kind: 'idea', body: 'Look up Section 5 of the Limitation Act' });
    expect([idea.files].flat()).toEqual(['judgment.pdf']);

    // Nyaya Setu's extraction: the existing hearing-note job, told the outcome and next date.
    const hn = state.pb.data.hearing_notes[0];
    expect(hn).toMatchObject({ matter: M1, user: U1, hearing: 'dl0000000000001', origin: 'dictated', status: 'extracting' });
    expect(hn.text).toMatch(/^Outcome: Adjourned, Notice issued\.\nNext date: 2026-10-28, COURT NO\. 21, item 3\.\n\nJudge adjourned; notice to R2\./);
    expect(state.jobs).toEqual([{ kind: 'hearing_extract', matter: M1, ref: hn.id }]);

    // The journey: the outcome, the next date, and the "possibly adjourned" suggestion confirmed.
    const ev = (k: string) => events().find((e: any) => e.dedupe === k);
    expect(ev('outcome:dl0000000000001')).toMatchObject({ kind: 'hearing_outcome', title: 'Adjourned, Notice issued', status: 'confirmed', source: 'lawyer', actor: U1, date: '2026-10-20 12:00:00.000Z', refs: { deadline: 'dl0000000000001', note: j.notes.note, hearing_note: hn.id }, data: { outcomes: ['adjourned', 'notice_issued'], next_date: '2026-10-28' } });
    expect(ev(`next_date:${j.next_deadline}`)).toMatchObject({ kind: 'next_date', title: 'Next date: 28 Oct 2026, COURT NO. 21, item 3', refs: { deadline: j.next_deadline } });
    expect(ev('adjourned:2026-10-20').status).toBe('confirmed');
    expect(j.events).toEqual([ev('outcome:dl0000000000001').id, ev(`next_date:${j.next_deadline}`).id]);
    expect(state.audits.at(-1)).toMatchObject({ type: 'hearing.updated', summary: 'Ravi recorded the hearing of 2026-10-20: Adjourned, Notice issued; next date 2026-10-28' });
  });

  it('uses the hearing already on the next date, and finds the day\'s hearing when none is named', async () => {
    const r = await multipart(HEARING_UPDATE, { held_on: '2026-10-20', outcomes: 'part_heard', next_date: '2026-10-24', item_no: '9' }, { id: M1 });
    expect(r.json.hearing).toBe('dl0000000000001');
    expect(r.json.next_deadline).toBe('dl0000000000002');
    expect(state.pb.data.deadlines).toHaveLength(3);
    expect(state.pb.data.deadlines.find((d: any) => d.id === 'dl0000000000002')).toMatchObject({ item_no: '9', verified_by: U1, origin: 'causelist' });
    // Not adjourned: the suggestion is dismissed. No note: no notes, no extraction.
    expect(events().find((e: any) => e.dedupe === 'adjourned:2026-10-20').status).toBe('dismissed');
    expect(r.json.notes).toEqual({});
    expect(state.jobs).toHaveLength(0);
  });

  it('recording again edits the outcome event with history, never a second one', async () => {
    await multipart(HEARING_UPDATE, { hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: 'adjourned' }, { id: M1 });
    await multipart(HEARING_UPDATE, { hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: ['reserved'] }, { id: M1 });
    const list = events().filter((e: any) => e.dedupe === 'outcome:dl0000000000001');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: 'Reserved for orders', history: [expect.objectContaining({ before: expect.objectContaining({ title: 'Adjourned' }) })] });
  });

  it('a retried save (same hearing, same note) writes the notes and asks Nyaya Setu once', async () => {
    const send = () => multipart(HEARING_UPDATE, {
      hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: 'adjourned', next_date: '2026-10-28',
      note: 'Adjourned at the request of the GP. ![Order](attachment:order.jpg)', note_files: [file('order.jpg')], idea: 'Check the 2019 circular',
    }, { id: M1 });
    const first = await send();
    const second = await send();
    expect(second.status).toBe(200);
    expect(second.json.notes).toEqual(first.json.notes);
    expect(second.json.next_deadline).toBe(first.json.next_deadline);
    expect(second.json.hearing_note).toBe(first.json.hearing_note);
    expect(notes()).toHaveLength(2);
    expect(state.pb.data.hearing_notes).toHaveLength(1);
    expect(state.jobs).toHaveLength(1);
    expect(events().filter((e: any) => e.dedupe === 'outcome:dl0000000000001')).toHaveLength(1);
    // A different note is a new save.
    await multipart(HEARING_UPDATE, { hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: 'adjourned', note: 'Something else happened after lunch.' }, { id: M1 });
    expect(notes()).toHaveLength(3);
  });

  it('disposed: goes on to closing; the note is saved even when Nyaya Setu is busy', async () => {
    state.jobFails = true;
    const r = await multipart(HEARING_UPDATE, { hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: 'disposed', note: 'Writ allowed with costs.' }, { id: M1 });
    expect(r.json).toMatchObject({ ok: true, closing: true, hearing_note: expect.any(String) });
    expect(r.json.job).toBeUndefined();
    expect(notes()).toHaveLength(1);
  });

  it('no extraction where the firm has hearing notes off', async () => {
    state.pb.data.firms[0].settings = {};
    const r = await multipart(HEARING_UPDATE, { hearing: 'dl0000000000001', held_on: '2026-10-20', outcomes: 'adjourned', note: 'Adjourned at request of GP.' }, { id: M1 });
    expect(r.json.hearing_note).toBeUndefined();
    expect(state.pb.data.hearing_notes).toHaveLength(0);
    expect(notes()).toHaveLength(1);
  });

  it('refuses bad input and other matters\' hearings', async () => {
    const bad = (f: Record<string, any>) => multipart(HEARING_UPDATE, { held_on: '2026-10-20', outcomes: 'adjourned', ...f }, { id: M1 }).then((r) => r.status);
    expect(await multipart(HEARING_UPDATE, { held_on: '2026-10-20' }, { id: M1 }).then((r) => r.status)).toBe(400);
    expect(await bad({ outcomes: 'won' })).toBe(400);
    expect(await bad({ held_on: '20/10/2026' })).toBe(400);
    expect(await bad({ next_date: '2026-10-01' })).toBe(400);
    expect(await bad({ hearing: 'dl0000000000003' })).toBe(400);
    expect(await bad({ audio: [file('notes.pdf')] })).toBe(400);
    expect(await bad({ note_files: [file('x.exe')] })).toBe(400);
    expect(state.pb.data.deadlines.find((d: any) => d.id === 'dl0000000000001').status).toBe('open');
    state.me = { id: U3, firm: F, name: 'Walled', role: 'partner' };
    expect(await bad({})).toBe(403);
  });
});

describe('journey helpers', () => {
  it('next date line and outcome labels', () => {
    const d = [
      { id: 'a', kind: 'hearing', status: 'met', due: '2026-10-20 12:00:00.000Z', court_hall: 'COURT NO. 21', item_no: '14' },
      { id: 'b', kind: 'hearing', status: 'open', due: '2026-10-24 12:00:00.000Z', court_hall: 'COURT NO. 21', item_no: '14' },
      { id: 'c', kind: 'filing', status: 'open', due: '2026-10-22 12:00:00.000Z' },
    ] as any;
    expect(nextDateLine(d, '2026-10-21')).toEqual({ text: 'Next: 24 Oct, Court Hall 21, item 14', deadline: 'b' });
    expect(nextDateLine(d, '2026-10-25')).toEqual({ text: 'No next date. Add it', deadline: null });
    expect(outcomesText(['interim_granted', 'counter_filed'])).toBe('Interim order granted, Counter / reply filed');
  });
});
