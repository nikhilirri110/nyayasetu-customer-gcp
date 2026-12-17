import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb';

// The acknowledgement flow end to end (spec section 9), one database shared by
// Nyaya Setu's browser (engine/src/browse-ack.ts) and the app (POST /api/os/acks):
//  1. the engine creates a pending acknowledgement (payload, hash) for the
//     task, sets ask {kind: 'ack', ack: <id>} and pushes ack_needed (/m/acks/<id>);
//  2. the web or phone reads that record and answers it on POST /api/os/acks:
//     {id, payload, agree: true, text} gives it, {id, action: 'cancel'} voids it;
//  3. the engine sees `given`, reads the page again (the hash must still
//     match), acts, and marks it used. Nothing is sent to the task itself.
const state = vi.hoisted(() => ({ pb: null as any, me: null as any }));

vi.mock('@/lib/os/server', async (orig) => {
  const real = await orig<typeof import('@/lib/os/server')>();
  return {
    ...real,
    adminPb: async () => state.pb,
    audit: async () => ({}),
    requireUser: async () => ({ user: state.me, userPb: null, token: null }),
    teamMatter: async (user: any, id: string) => {
      const m = state.pb.data.matters.find((x: any) => x.id === id);
      if (!m || m.firm !== user.firm || !m.team.includes(user.id)) throw new real.HttpError(404, 'Matter not found');
      return { ...m };
    },
  };
});

import { POST as ACKS } from '@/app/api/os/acks/route';
import { ACK_TEXT } from '@/lib/os/acks';
import { ackBody, ackCancelBody } from '@/components/os/acks/ack';
import { ackGate, ackUsed, type AckIO, type AckRun, type Snap } from '../engine/src/browse-ack';
import { buildPayload } from '../engine/src/workflow/push';
import { mobileTarget } from '@/lib/os/mobile-links';

const FIRM = 'firm00000000001';
const ADV = 'user00000000001';
const CLERK = 'user00000000002';
const OUT = 'user00000000003';
const M1 = 'mttr00000000001';

const PAGE: Snap = {
  url: 'https://filing.ecourts.gov.in/pdedev/case', title: 'e-File',
  elements: [{ ref: 'e1', role: 'textbox', name: 'Petitioner name', value: 'Lakshmi Devi' }, { ref: 'e9', role: 'button', name: 'e-File Case' }],
  text: 'Court fee payable: Rs. 250.00',
};

beforeEach(() => {
  state.pb = fakePb({
    matters: [{ id: M1, firm: FIRM, name: 'Devi v. State', status: 'active', team: [ADV, CLERK], walled_users: [] }],
    acknowledgements: [], matter_events: [], browser_tasks: [],
  });
  state.me = { id: CLERK, firm: FIRM, name: 'Sita Clerk', role: 'associate' };
});

const acks = async (b: Record<string, unknown>) => {
  const res = await ACKS(new Request('http://localhost/api/os/acks', { method: 'POST', body: JSON.stringify(b) }));
  return { status: res.status, json: await res.json() as any };
};

/** Nyaya Setu's run with a page and an advocate who answers on the app while it polls. */
function lisa(answer: (pb: any, poll: number) => Promise<void>, page: () => Snap = () => PAGE) {
  let t = 0;
  let polls = 0;
  const asks: any[] = [];
  const pushes: any[] = [];
  const run: AckRun = {
    task: { id: 'task00000000001', firm: FIRM, user: ADV, matter: M1 },
    filled: new Map([['e1', { label: 'Petitioner name' }]]),
    documents: [],
    aborted: () => false,
    takeAnswer: () => null,
    setAsk: async (a) => { asks.push(a); },
    step: () => {},
  };
  const io: AckIO = {
    pb: state.pb,
    act: async (b) => (b.action === 'snapshot' ? structuredClone(page()) : b.action === 'screenshot' ? {} : { ok: true }),
    push: async (...a) => { pushes.push(a); },
    sleep: async (ms) => { t += ms; polls++; await answer(state.pb, polls); },
    now: () => t,
    waitMs: 60_000,
    pollMs: 2000,
  };
  return { run, io, asks, pushes };
}

const req = { cls: 'submit' as const, element: { name: 'e-File Case', ref: 'e9' }, intent: 'file the writ petition' };

describe('acknowledgement: engine request, app answer, engine resumes', () => {
  it('a team member gives the pending request with the payload the sheet showed; Nyaya Setu acts once and marks it used', async () => {
    const l = lisa(async (pb, poll) => {
      if (poll !== 1) return;
      // What the sheet reads: the pending record named by the push link and the task's ask.
      const id = l.asks[0].ack;
      const rec = pb.data.acknowledgements.find((a: any) => a.id === id);
      expect(rec.status).toBe('pending');
      const r = await acks(ackBody({ kind: rec.kind, payload: rec.payload, pending: id }));
      expect(r).toMatchObject({ status: 200, json: { id, status: 'given' } });
    });
    const g = await ackGate(l.run, l.io, req);
    expect(g.ok).toBe(true);
    const ack = state.pb.data.acknowledgements[0];
    // The push goes to /m/acks/<ack id>, which the web maps to its /acks page.
    expect(l.asks[0]).toMatchObject({ kind: 'ack', ack: ack.id, ack_kind: 'portal_submit' });
    expect(l.pushes[0]).toEqual([ADV, ack.id, M1]);
    const link = buildPayload('ack_needed', { matter: M1, record: ack.id }, { showMatter: false }).data.link;
    expect(link).toBe(`/m/acks/${ack.id}`);
    expect(mobileTarget(link.slice(3).split('/'))).toEqual({ kind: 'url', url: `/acks/${ack.id}` });
    expect(ack).toMatchObject({ status: 'given', user: CLERK, text: ACK_TEXT });
    if (g.ok) await ackUsed(l.run, l.io, g, 'submit', 'done');
    expect(state.pb.data.acknowledgements[0].status).toBe('used');
    // Single use: giving it again is refused.
    expect((await acks(ackBody({ kind: 'portal_submit', payload: ack.payload, pending: ack.id }))).status).toBe(409);
  });

  it('cancel on the app voids the request and Nyaya Setu does not act', async () => {
    const l = lisa(async (_pb, poll) => {
      if (poll === 1) expect((await acks(ackCancelBody(l.asks[0].ack))).json.status).toBe('void');
    });
    const g = await ackGate(l.run, l.io, req);
    expect(g).toMatchObject({ ok: false, reason: 'denied' });
    expect(state.pb.data.acknowledgements[0].status).toBe('void');
  });

  it('a sheet showing a different payload cannot give it', async () => {
    const l = lisa(async (pb, poll) => {
      if (poll !== 1) return;
      const rec = pb.data.acknowledgements[0];
      const r = await acks(ackBody({ kind: rec.kind, payload: { ...rec.payload, fields: [{ label: 'Petitioner name', value: 'Someone else' }] }, pending: rec.id }));
      expect(r.status).toBe(409);
      expect((await acks(ackCancelBody(rec.id))).status).toBe(200);
    });
    expect(await ackGate(l.run, l.io, req)).toMatchObject({ ok: false });
  });

  it('the page changing after it was given voids it: Nyaya Setu re-checks the hash before acting', async () => {
    let page = PAGE;
    const l = lisa(async (pb, poll) => {
      if (poll !== 1) return;
      const rec = pb.data.acknowledgements[0];
      await acks(ackBody({ kind: rec.kind, payload: rec.payload, pending: rec.id }));
      page = { ...PAGE, elements: [{ ...PAGE.elements[0], value: 'Changed after the OK' }, PAGE.elements[1]] };
    }, () => page);
    expect(await ackGate(l.run, l.io, req)).toMatchObject({ ok: false, reason: 'changed' });
    expect(state.pb.data.acknowledgements[0].status).toBe('void');
  });

  it('someone off the matter team can neither see nor give it', async () => {
    state.me = { id: OUT, firm: FIRM, name: 'Anil Rao', role: 'associate' };
    const l = lisa(async (pb, poll) => {
      if (poll !== 1) return;
      const rec = pb.data.acknowledgements[0];
      expect((await acks(ackBody({ kind: rec.kind, payload: rec.payload, pending: rec.id }))).status).toBe(404);
    });
    expect(await ackGate(l.run, l.io, req)).toMatchObject({ ok: false, reason: 'timeout' });
  });
});
