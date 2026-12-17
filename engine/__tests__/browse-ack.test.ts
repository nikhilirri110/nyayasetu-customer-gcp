import { describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';
import { checkAckClass, classOf, clickAckClass, enterAckClass } from '../src/browse-policy.js';
import { ackGate, ackUsed, buildPortalPayload, feeOn, type AckAnswer, type AckIO, type AckRun, type Snap } from '../src/browse-ack.js';
import { ACK_TEXT, ackPayloadHash } from '../src/acks.js';
import { workingDaysAfter } from '../src/browse.js';
import { buildPayload } from '../src/workflow/push.js';
import { closingNudges } from '../src/workflow/closing-nudges.js';

// The acknowledgement gate in Nyaya Setu's browser (spec section 9): what the policy
// stops for, the pending request with the filled fields and a screenshot, and
// resuming only with a given acknowledgement over exactly what the page holds.
const el = (o: Record<string, unknown>) => ({ ref: 'e1', role: 'button', name: '', ...o }) as any;

describe('what needs an acknowledgement', () => {
  it('classes submit, upload, pay, sign and agree', () => {
    expect(clickAckClass(el({ name: 'e-File Case' }))).toBe('submit');
    expect(clickAckClass(el({ name: 'Submit' }))).toBe('submit');
    expect(clickAckClass(el({ name: 'Pay Court Fee' }))).toBe('pay');
    expect(clickAckClass(el({ name: 'eSign with Aadhaar' }))).toBe('sign');
    expect(clickAckClass(el({ name: 'I agree' }))).toBe('agree');
    expect(clickAckClass(el({ name: 'Upload document' }))).toBe('upload');
    expect(clickAckClass(el({ name: 'Continue', type: 'submit', inForm: true }))).toBe('submit');
    expect(classOf('Accept vakalat')).toBe('agree');
  });

  it('lets it search and read on its own', () => {
    for (const name of ['Search', 'Case status', 'Next page', 'Show results']) expect(clickAckClass(el({ name })), name).toBeNull();
    expect(enterAckClass(el({ role: 'textbox', type: 'search', name: 'q', inForm: true }))).toBeNull();
    expect(enterAckClass(el({ role: 'textbox', name: 'Petitioner name', inForm: true }))).toBe('submit');
    expect(checkAckClass(el({ role: 'checkbox', name: 'I declare the contents are true' }), true)).toBe('agree');
    expect(checkAckClass(el({ role: 'checkbox', name: 'I declare the contents are true' }), false)).toBeNull();
    expect(checkAckClass(el({ role: 'checkbox', name: 'Senior citizen' }), true)).toBeNull();
  });
});

const PAGE: Snap = {
  url: 'https://filing.ecourts.gov.in/pdedev/case', title: 'e-File',
  elements: [
    { ref: 'e1', role: 'textbox', name: 'Petitioner name', value: 'Lakshmi Devi' },
    { ref: 'e2', role: 'select', name: 'Case type', value: 'W.P.' },
    { ref: 'e3', role: 'textbox', type: 'password', name: 'Password' },
    { ref: 'e4', role: 'checkbox', type: 'checkbox', name: 'Urgent', checked: true },
    { ref: 'e9', role: 'button', name: 'e-File Case' },
  ],
  text: 'Court fee payable: Rs. 250.00\nReview the details',
};

function setup(o: { page?: Snap; onPoll?: (n: number, pb: any, page: Snap) => void; answers?: (AckAnswer | null)[]; waitMs?: number } = {}) {
  const pb = fakePb({ acknowledgements: [], matter_events: [] });
  let page = structuredClone(o.page || PAGE);
  let t = 1_000_000;
  let polls = 0;
  const asks: any[] = [];
  const steps: string[] = [];
  const pushes: any[] = [];
  const answers = [...(o.answers || [])];
  let aborted = false;
  const run: AckRun = {
    task: { id: 'task1', firm: 'firm1', user: 'user1', matter: 'matter1' },
    filled: new Map([['e1', { label: 'Petitioner name' }], ['e2', { label: 'Case type' }], ['e3', { label: 'Password' }], ['e4', { label: 'Urgent' }]]),
    documents: [],
    aborted: () => aborted,
    takeAnswer: () => answers.shift() || null,
    setAsk: async (a) => { asks.push(a); },
    step: (_k, s) => { steps.push(s); },
  };
  const acts: any[] = [];
  const io: AckIO = {
    pb,
    act: async (b) => { acts.push(b); if (b.action === 'snapshot') return structuredClone(page); if (b.action === 'screenshot') return { jpeg: 'aGVsbG8=' }; return { ok: true }; },
    push: async (...a) => { pushes.push(a); },
    sleep: async (ms) => { t += ms; polls++; o.onPoll?.(polls, pb, page); },
    now: () => t,
    waitMs: o.waitMs ?? 20 * 60_000,
    pollMs: 2000,
  };
  return { pb, run, io, asks, steps, pushes, acts, setPage: (p: Snap) => { page = p; }, page: () => page, abort: () => { aborted = true; } };
}

const give = (pb: any) => { const a = pb.data.acknowledgements[0]; a.status = 'given'; a.user = 'user2'; };
const req = { cls: 'submit' as const, element: { name: 'e-File Case', ref: 'e9' }, intent: 'file the writ petition' };

describe('the gate', () => {
  it('stops before submitting: a pending acknowledgement with the filled fields, the fee and a push', async () => {
    const s = setup({ onPoll: (n, pb) => { if (n === 2) give(pb); } });
    const g = await ackGate(s.run, s.io, req);
    const ack = s.pb.data.acknowledgements[0];
    expect(ack).toMatchObject({ firm: 'firm1', matter: 'matter1', user: 'user2', kind: 'portal_submit', text: ACK_TEXT, browser_task: 'task1' });
    expect(ack.payload.site).toBe('filing.ecourts.gov.in');
    expect(ack.payload.fields).toEqual([
      { label: 'Petitioner name', value: 'Lakshmi Devi' }, { label: 'Case type', value: 'W.P.' }, { label: 'Urgent', value: 'ticked' },
    ]);
    expect(ack.payload.fee).toBe('Rs. 250.00');
    expect(ack.payload_hash).toBe(ackPayloadHash(ack.payload));
    expect(s.asks[0]).toMatchObject({ kind: 'ack', ack: ack.id, ack_kind: 'portal_submit' });
    expect(s.asks.at(-1)).toBeNull();
    expect(s.pushes[0]).toEqual(['user1', ack.id, 'matter1']);
    expect(s.acts.filter((a) => a.action === 'screenshot')).toHaveLength(1);
    expect(s.acts.some((a) => a.action === 'click')).toBe(false);
    expect(g.ok).toBe(true);
  });

  it('resumes only with a given acknowledgement: an approval alone does not release it', async () => {
    const s = setup({ answers: [{ outcome: 'approved' }], waitMs: 10_000 });
    const g = await ackGate(s.run, s.io, req);
    expect(g).toMatchObject({ ok: false, reason: 'timeout' });
    expect(s.pb.data.acknowledgements[0].status).toBe('void');
    expect(s.steps.join(' ')).toMatch(/not enough/);
  });

  it('refuses when a field changed after the acknowledgement, and voids it', async () => {
    const s = setup({ onPoll: (n, pb, page) => { if (n === 1) { page.elements[0].value = 'Someone Else'; give(pb); } } });
    const g = await ackGate(s.run, s.io, req);
    expect(g).toMatchObject({ ok: false, reason: 'changed' });
    expect(s.pb.data.acknowledgements[0].status).toBe('void');
  });

  it('refuses an acknowledgement whose stored hash is not the request', async () => {
    const s = setup({ onPoll: (n, pb) => { if (n === 1) { give(pb); pb.data.acknowledgements[0].payload_hash = 'f'.repeat(64); } } });
    expect(await ackGate(s.run, s.io, req)).toMatchObject({ ok: false, reason: 'changed' });
  });

  it('no, cancel and stop end the wait without acting', async () => {
    const no = setup({ answers: [{ outcome: 'denied', note: 'wrong court' }] });
    expect(await ackGate(no.run, no.io, req)).toMatchObject({ ok: false, reason: 'denied' });
    expect(no.pb.data.acknowledgements[0]).toMatchObject({ status: 'void' });
    const cancel = setup({ onPoll: (n, pb) => { if (n === 1) pb.data.acknowledgements[0].status = 'void'; } });
    expect(await ackGate(cancel.run, cancel.io, req)).toMatchObject({ ok: false, reason: 'denied' });
    const stop = setup({ onPoll: (n) => { if (n === 1) stop.abort(); } });
    expect(await ackGate(stop.run, stop.io, req)).toMatchObject({ ok: false, reason: 'stopped' });
  });

  it('after the action: used once, the journey says what was done, the filled fields are cleared', async () => {
    const s = setup({ onPoll: (n, pb) => { if (n === 1) give(pb); } });
    const g = await ackGate(s.run, s.io, req);
    if (!g.ok) throw new Error('expected ok');
    await ackUsed(s.run, s.io, g, 'submit', 'done');
    expect(s.pb.data.acknowledgements[0].status).toBe('used');
    expect(s.pb.data.acknowledgements[0].used_at).toBeTruthy();
    expect(s.pb.data.matter_events[0]).toMatchObject({ matter: 'matter1', kind: 'portal', source: 'lisa', status: 'confirmed', title: 'Submit on filing.ecourts.gov.in', refs: { browser_task: 'task1', ack: g.ack } });
    expect(s.run.filled.size).toBe(0);
  });

  it('an upload acknowledgement carries the document hash', async () => {
    const s = setup({ onPoll: (n, pb) => { if (n === 1) give(pb); } });
    const doc = { name: 'writ.pdf', sha256: 'a'.repeat(64), size: 1200, pages: 12 };
    const g = await ackGate(s.run, s.io, { cls: 'upload', element: { name: 'Browse', ref: 'e7' }, intent: 'attach the writ', documents: [doc] });
    expect(g.ok).toBe(true);
    expect(s.pb.data.acknowledgements[0]).toMatchObject({ kind: 'portal_upload' });
    expect(s.pb.data.acknowledgements[0].payload.documents).toEqual([doc]);
  });

  it('reads the fee near "fee" or "total", and any amount on a payment step', () => {
    expect(feeOn('Total amount ₹ 1,250', 'submit')).toBe('₹ 1,250');
    expect(feeOn('Pay INR 500 now', 'pay')).toBe('INR 500');
    expect(feeOn('Pay INR 500 now', 'submit')).toBeNull();
    const p = buildPortalPayload({ url: 'x', elements: [], text: '' }, { filled: new Map(), documents: [] }, req);
    expect(p).toMatchObject({ site: 'unknown site', fields: [], documents: [], fee: null });
  });
});

describe('after a filing and closing', () => {
  it('originals are due 7 working days later (Sundays skipped)', () => {
    expect(workingDaysAfter('2026-10-20', 7)).toBe('2026-10-28');
  });

  it('push links for the acknowledgement and the closing tab, content free', () => {
    const a = buildPayload('ack_needed', { matter: 'm1', record: 'ack1' }, { showMatter: false });
    expect(a.data.link).toBe('/m/acks/ack1');
    expect(a.title).toBe('Nyaya Setu needs your OK before it goes on');
    expect(a.body).toBe('Open Nyaya Setu to check it and give your OK');
    expect(buildPayload('closing_followup', { matter: 'm1', record: 'm1' }, { showMatter: false }).data.link).toBe('/m/matters/m1?tab=closing');
  });

  it('nudges: client feedback the next day, instructions every 3 days after a loss, follow-ups after a win', () => {
    const base = { id: 'm1', status: 'active', team: ['u1'], outcome: { result: 'lost', recorded_by: 'u1', recorded_at: '2026-10-10T10:00:00.000Z' } };
    const at = (d: string) => closingNudges(base as any, new Date(d)).map((x) => x.ref);
    expect(at('2026-10-10T18:00:00Z')).toEqual([]);
    expect(at('2026-10-11T11:00:00Z')).toEqual(['m1:feedback']);
    expect(at('2026-10-13T11:00:00Z')).toEqual(['m1:instruction:1']);
    expect(at('2026-10-16T11:00:00Z')).toEqual(['m1:instruction:2']);
    expect(closingNudges({ ...base, client_instruction: { decision: 'no_appeal' } } as any, new Date('2026-10-16T11:00:00Z'))).toEqual([]);
    expect(at('2026-10-30T11:00:00Z')).toEqual([]);
    const won = { ...base, outcome: { ...base.outcome, result: 'won' } };
    expect(closingNudges(won as any, new Date('2026-10-12T11:00:00Z')).map((x) => x.ref)).toEqual(['m1:feedback', 'm1:followups']);
    expect(closingNudges({ ...won, followups: [{ status: 'open' }] } as any, new Date('2026-10-12T11:00:00Z')).map((x) => x.ref)).toEqual(['m1:feedback']);
    expect(closingNudges({ ...base, team: ['u2'] } as any, new Date('2026-10-11T11:00:00Z'))).toEqual([]);
  });
});

vi.mock('../src/pb.js', () => ({ db: async () => fakePb() }));
