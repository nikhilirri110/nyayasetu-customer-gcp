// The case journey from existing records: what each record becomes, written
// once (dedupe), a backfill that can run again without duplicates, "possibly
// adjourned" when a listing drops from the final list, and the job.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
vi.mock('../src/pb.js', () => ({ db: async () => pb }));

import { backfillJourneys, changedMatters, deriveEvents, dueJourney, resetJourneyClock, syncJourney, type JourneyInput } from '../src/workflow/journey.js';
import { JOB_HANDLERS } from '../src/workflow/jobs.js';

const M = 'm1';
function seed(extra: Record<string, any[]> = {}) {
  pb = fakePb({
    firms: [{ id: 'f1', status: 'active' }, { id: 'f2', status: 'suspended' }],
    matters: [
      { id: M, firm: 'f1', number: '26-0007', created: '2026-09-01 10:00:00.000Z', status: 'active' },
      { id: 'm2', firm: 'f1', number: '26-0008', created: '2026-09-02 10:00:00.000Z', status: 'deleted' },
      { id: 'm3', firm: 'f2', number: 'X', created: '2026-09-03 10:00:00.000Z', status: 'active' },
    ],
    events: [
      { id: 'a1', matter: M, type: 'matter.opened', created: '2026-09-01 10:00:01.000Z', actor: 'u1' },
      { id: 'a2', matter: M, type: 'matter.closed', created: '2026-10-30 10:00:00.000Z', actor: 'u1' },
      { id: 'a3', matter: M, type: 'matter.reopened', created: '2026-11-02 10:00:00.000Z', actor: 'u2' },
      { id: 'a4', matter: M, type: 'source.added', created: '2026-09-05 10:00:00.000Z' },
    ],
    conversations: [
      { id: 'c1', matter: M, mode: 'listening', status: 'filed', created: '2026-09-01 09:00:00.000Z', summary: 'Client explained the land dispute.\nMore.', started_by: 'u1' },
      { id: 'c2', matter: M, mode: 'interactive', status: 'ready', created: '2026-09-02 09:00:00.000Z', summary: 'Intake', started_by: 'u1' },
      { id: 'c3', matter: M, mode: 'listening', status: 'discarded', created: '2026-09-03 09:00:00.000Z' },
    ],
    client_calls: [
      { id: 'cc1', matter: M, status: 'completed', created: '2026-09-04 09:00:00.000Z', updated: '2026-09-04 09:10:00.000Z', summary: 'Gave the survey number.', requested_by: 'u1' },
      { id: 'cc2', matter: M, status: 'no_answer', created: '2026-09-05 09:00:00.000Z', summary: '' },
      { id: 'cc3', matter: M, status: 'queued', created: '2026-09-06 09:00:00.000Z' },
    ],
    deadlines: [
      { id: 'd1', matter: M, kind: 'hearing', title: 'Listed for hearing', due: '2026-10-20 12:00:00.000Z', status: 'met', origin: 'causelist', court: 'Telangana High Court, COURT NO. 21', court_hall: 'COURT NO. 21', item_no: '14', bench: ['J'], outcome: ['adjourned', 'notice_issued'], created: '2026-10-19 12:00:00.000Z', updated_by: 'u1' },
      { id: 'd2', matter: M, kind: 'hearing', title: 'Hearing', due: '2026-10-24 12:00:00.000Z', status: 'open', origin: 'hearing_update', court_hall: 'COURT NO. 21', item_no: '3', created: '2026-10-20 13:00:00.000Z' },
      { id: 'd3', matter: M, kind: 'filing', title: 'File counter', due: '2026-11-01 12:00:00.000Z', status: 'open', origin: 'extracted', created: '2026-10-21 10:00:00.000Z' },
      { id: 'd4', matter: M, kind: 'hearing', title: 'Old', due: '2026-09-10 12:00:00.000Z', status: 'waived', origin: 'manual', created: '2026-09-01 10:00:00.000Z' },
    ],
    hearing_notes: [
      { id: 'hn1', matter: M, held_on: '2026-09-15 12:00:00.000Z', created: '2026-09-15 15:00:00.000Z', user: 'u1', extracted: { outcome: 'Notice before admission' } },
      { id: 'hn2', matter: M, held_on: '2026-10-20 12:00:00.000Z', created: '2026-10-20 15:00:00.000Z', user: 'u1' },
    ],
    matter_notes: [{ id: 'n1', matter: M, hearing_note: 'hn2' }],
    causelist_items: [],
    matter_events: [],
    ...extra,
  });
}
beforeEach(() => { seed(); resetJourneyClock(); });

const events = () => pb.data.matter_events.filter((e: any) => e.matter === M);
const byKey = (k: string) => events().find((e: any) => e.dedupe === k);

describe('deriving the journey from existing records', () => {
  it('turns each record into its event, once', async () => {
    const r = await syncJourney(M);
    const keys = events().map((e: any) => e.dedupe).sort();
    expect(keys).toEqual(['audit:a2', 'audit:a3', 'client_call:cc1', 'client_call:cc2', 'conversation:c1', 'conversation:c2', 'deadline:d3', 'hearing:d1', 'hearing:d2', 'hearing_note:hn1', 'opened', 'outcome:d1'].sort());
    expect(r).toEqual({ created: 12, withdrawn: 0 });
    expect(byKey('opened')).toMatchObject({ kind: 'opened', title: 'Matter opened', detail: 'Matter 26-0007', status: 'confirmed', actor: 'u1', firm: 'f1', date: '2026-09-01 10:00:01.000Z' });
    expect(byKey('conversation:c1')).toMatchObject({ kind: 'conversation', title: 'Conversation recorded', detail: 'Client explained the land dispute.', refs: { conversation: 'c1' } });
    expect(byKey('conversation:c2')).toMatchObject({ kind: 'intake', title: 'Intake conversation' });
    expect(byKey('client_call:cc1')).toMatchObject({ kind: 'client_call', title: 'Client call: answered', detail: 'Gave the survey number.', date: '2026-09-04 09:10:00.000Z' });
    expect(byKey('client_call:cc2')).toMatchObject({ title: 'Client call: not reached' });
    expect(byKey('hearing:d1')).toMatchObject({ kind: 'hearing_listed', title: 'Listed: Court Hall 21, item 14', source: 'causelist', status: 'confirmed', refs: { deadline: 'd1' }, data: { court_hall: 'COURT NO. 21', item_no: '14' } });
    expect(byKey('outcome:d1')).toMatchObject({ kind: 'hearing_outcome', title: 'Adjourned, Notice issued', actor: 'u1', data: { outcomes: ['adjourned', 'notice_issued'] } });
    expect(byKey('hearing:d2')).toMatchObject({ title: 'Hearing: Court Hall 21, item 3', source: 'lawyer', status: 'confirmed' });
    // A date Nyaya Setu found in a document is a suggestion until someone confirms it.
    expect(byKey('deadline:d3')).toMatchObject({ kind: 'deadline_set', title: 'Deadline set: File counter', detail: 'Due 1 Nov 2026', source: 'lisa', status: 'suggested' });
    expect(byKey('audit:a2')).toMatchObject({ kind: 'closed', title: 'Matter closed' });
    expect(byKey('audit:a3')).toMatchObject({ kind: 'reopened', actor: 'u2' });
    // hn2 is the rich hearing note n1 stands for: not twice on the journey.
    expect(byKey('hearing_note:hn1')).toMatchObject({ kind: 'hearing_outcome', title: 'Hearing notes: Notice before admission', refs: { hearing_note: 'hn1' } });
    expect(byKey('hearing_note:hn2')).toBeUndefined();
  });

  it('is idempotent: running again writes nothing, and never rewrites an event the advocate changed', async () => {
    await syncJourney(M);
    const n = events().length;
    const edited = byKey('hearing:d1');
    Object.assign(edited, { title: 'Listed: Court Hall 21, item 14 (heard first)', status: 'dismissed', history: [{ at: 'x', by: 'u1', before: {} }] });
    expect(await syncJourney(M)).toEqual({ created: 0, withdrawn: 0 });
    expect(events()).toHaveLength(n);
    expect(byKey('hearing:d1')).toMatchObject({ title: 'Listed: Court Hall 21, item 14 (heard first)', status: 'dismissed' });
  });

  it('a suggested date confirmed later follows, unless the advocate already touched the event', async () => {
    await syncJourney(M);
    pb.data.deadlines.find((d: any) => d.id === 'd3').verified_by = 'u1';
    await syncJourney(M);
    expect(byKey('deadline:d3').status).toBe('confirmed');
  });

  it('backfills every open matter of live firms, and again without duplicates', async () => {
    const a = await backfillJourneys();
    expect(a).toEqual({ matters: 1, created: 12 });
    expect(pb.data.matter_events.every((e: any) => e.matter === M)).toBe(true);
    const b = await backfillJourneys();
    expect(b).toEqual({ matters: 1, created: 0 });
    expect(pb.data.matter_events).toHaveLength(12);
  });

  it('the journey_backfill job syncs one matter or the firm', async () => {
    expect(await JOB_HANDLERS.journey_backfill({ id: 'j1', firm: 'f1', user: 'u1', matter: M, kind: 'journey_backfill', ref: '', input: {}, attempts: 1 })).toEqual({ created: 12, withdrawn: 0 });
    expect(await JOB_HANDLERS.journey_backfill({ id: 'j2', firm: 'f1', user: 'u1', matter: '', kind: 'journey_backfill', ref: '', input: {}, attempts: 1 })).toEqual({ matters: 1, created: 0 });
  });

  it('the clock backfills once, then only looks at matters that changed', async () => {
    await dueJourney(new Date('2026-10-21T10:00:00Z'));
    expect(pb.data.matter_events).toHaveLength(12);
    pb.data.deadlines.push({ id: 'd9', matter: M, kind: 'filing', title: 'Vakalat', due: '2026-11-05 12:00:00.000Z', status: 'open', origin: 'manual', created: '2026-10-21 10:05:00.000Z', updated: '2026-10-21 10:05:00.000Z' });
    await dueJourney(new Date('2026-10-21T10:05:00Z')); // too soon
    expect(byKey('deadline:d9')).toBeUndefined();
    await dueJourney(new Date('2026-10-21T10:11:00Z'));
    expect(byKey('deadline:d9')).toMatchObject({ status: 'confirmed', source: 'lawyer' });
    expect(await changedMatters(new Date('2026-10-21T10:00:00Z'))).toContain(M);
  });
});

describe('possibly adjourned', () => {
  const item = (o: Record<string, unknown>) => ({ id: 'i1', matter: M, date: '2026-10-24 00:00:00.000Z', court_hall: 'COURT NO. 21', item_no: '3', case_number: 'WP/1/2026', removed_at: '', ...o });

  it('suggests it when every listing of the day dropped from the final list, and withdraws it when the case is back', async () => {
    seed({ causelist_items: [item({ removed_at: '2026-10-24 02:00:00.000Z' })] });
    await syncJourney(M);
    expect(byKey('adjourned:2026-10-24')).toMatchObject({
      kind: 'adjourned_suggested', status: 'suggested', source: 'causelist', title: "Not in today's final list: possibly adjourned. Confirm?",
      refs: { causelist_item: 'i1', deadline: 'd2' }, data: { item_no: '3', case_number: 'WP/1/2026' },
    });
    pb.data.causelist_items[0].removed_at = '';
    expect(await syncJourney(M)).toEqual({ created: 0, withdrawn: 1 });
    expect(byKey('adjourned:2026-10-24')).toMatchObject({ status: 'dismissed', history: [expect.objectContaining({ before: expect.objectContaining({ status: 'suggested' }) })] });
  });

  it('says nothing while one listing remains, or once an outcome is recorded', async () => {
    seed({ causelist_items: [item({ removed_at: '2026-10-24 02:00:00.000Z' }), item({ id: 'i2', item_no: '9' })] });
    await syncJourney(M);
    expect(byKey('adjourned:2026-10-24')).toBeUndefined();
    seed({ causelist_items: [item({ date: '2026-10-20 00:00:00.000Z', removed_at: '2026-10-19 16:00:00.000Z' })] });
    await syncJourney(M);
    expect(byKey('adjourned:2026-10-20')).toBeUndefined(); // d1 already has its outcome
  });

  it('names the date when the list changed the evening before', () => {
    const x: JourneyInput = {
      matter: { id: M, firm: 'f1', created: '2026-09-01 10:00:00.000Z' }, audits: [], conversations: [], clientCalls: [], deadlines: [], hearingNotes: [], existing: [],
      items: [{ id: 'i1', date: '2026-10-24 00:00:00.000Z', removed_at: '2026-10-23 15:00:00.000Z' }],
    };
    expect(deriveEvents(x).events.find((e) => e.kind === 'adjourned_suggested')!.title).toBe('Not in the final list for 24 Oct 2026: possibly adjourned. Confirm?');
  });
});
