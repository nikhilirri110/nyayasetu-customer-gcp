import { describe, expect, it } from 'vitest';
import { buildJourney, fallbackEvents, manualEventBody, nextDate, nextDateLine } from '@/components/os/journey/journey';
import { OUTCOMES, hearingFormData, hearingFormProblems, hearingsToUpdate, isDisposed, toggleOutcome } from '@/components/os/hearing/outcomes';
import { CALC_NOTE, daysLeft, liveRemedies, outcomeBody, remedyDates, remedyFrom, remediesFromDeadlines, suggestedFollowups } from '@/components/os/closing/closing';
import { ACK_TEXT, ackBody, ackCancelBody, ackDocumentLine, ackFee, ackFieldRows, ackKindFor, ackPreviewHref, screenshotSrc } from '@/components/os/acks/ack';
import { causelistPrefill, matterForItem, newMatterHref, pendingSuggestions, suggestionsTitle } from '@/components/os/causelist/confirm';
import type { MatterEventRecord, Round2Deadline } from '@/components/os/round2-types';

const ev = (id: string, date: string, extra: Partial<MatterEventRecord> = {}): MatterEventRecord => ({ id, matter: 'm1', date, kind: 'other', title: id, status: 'confirmed', ...extra });
const dl = (id: string, due: string, extra: Partial<Round2Deadline> = {}): Round2Deadline => ({ id, matter: 'm1', title: id, due, kind: 'hearing', status: 'open', origin: 'manual', ...extra } as Round2Deadline);

describe('journey', () => {
  it('puts what is scheduled for today in the future, and what already happened today in the past', () => {
    const j = buildJourney([
      ev('listed', '2026-10-20 00:00:00.000Z', { kind: 'hearing_listed' }),
      ev('recorded', '2026-10-20 00:00:00.000Z', { kind: 'conversation' }),
    ], '2026-10-20');
    expect(j.future.map((e) => e.id)).toEqual(['listed']);
    expect(j.past[0].events.map((e) => e.id)).toEqual(['recorded']);
  });

  it('puts today and later on top soonest first, then the past newest first by month', () => {
    const j = buildJourney([
      ev('old', '2026-09-02 00:00:00.000Z'),
      ev('sept', '2026-09-28 00:00:00.000Z'),
      ev('oct', '2026-10-10 00:00:00.000Z', { status: 'suggested' }),
      ev('later', '2026-11-05 00:00:00.000Z'),
      ev('today', '2026-10-20 00:00:00.000Z', { kind: 'next_date' }),
      ev('gone', '2026-10-01 00:00:00.000Z', { status: 'dismissed' }),
    ], '2026-10-20');
    expect(j.future.map((e) => e.id)).toEqual(['today', 'later']);
    expect(j.past.map((g) => [g.month, g.events.map((e) => e.id)])).toEqual([['October 2026', ['oct']], ['September 2026', ['sept', 'old']]]);
    expect(j.suggested).toBe(1);
    expect(buildJourney([ev('gone', '2026-10-01', { status: 'dismissed' })], '2026-10-20', { showDismissed: true }).past[0].events).toHaveLength(1);
  });

  it('keeps same-day events in the order they were written', () => {
    const j = buildJourney([ev('b', '2026-10-01', { created: '2026-10-01 10:00:00Z' }), ev('a', '2026-10-01', { created: '2026-10-01 09:00:00Z' })], '2026-10-20');
    expect(j.past[0].events.map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('reads the next date from the soonest open hearing, with hall and item', () => {
    const n = nextDate([dl('h2', '2026-11-02 00:00:00.000Z'), dl('h1', '2026-10-24 00:00:00.000Z', { court_hall: 'COURT NO. 21', item_no: '14' }), dl('past', '2026-10-01 00:00:00.000Z')], [], '2026-10-20');
    expect(nextDateLine(n)).toBe('Next: 24 Oct, Court Hall 21, item 14');
    expect(nextDateLine(nextDate([], [], '2026-10-20'))).toBe('No next date. Add it');
  });

  it('uses a next date event when no hearing is set, and marks a suggestion as unconfirmed', () => {
    const e = [ev('n', '2026-10-15', { kind: 'next_date', data: { next_date: '2026-10-30', court_hall: '3' }, status: 'suggested' })];
    const n = nextDate([], e, '2026-10-20');
    expect(n).toMatchObject({ date: '2026-10-30', unconfirmed: true });
    expect(nextDateLine(n)).toBe('Next: 30 Oct, Court Hall 3');
    expect(nextDate([dl('c', '2026-10-28', { origin: 'causelist' })], [], '2026-10-20')?.unconfirmed).toBe(true);
  });

  it('builds a manual event body and a fallback journey from hearing dates', () => {
    expect(manualEventBody({ date: '2026-10-20', kind: 'filing', title: ' ', detail: ' Counter filed ' })).toEqual({ date: '2026-10-20', kind: 'filing', title: 'Filing', detail: 'Counter filed' });
    const f = fallbackEvents({ id: 'm1', created: '2026-09-01 10:00:00Z' }, [dl('h', '2026-10-24', { court: 'TSHC', court_hall: 'COURT NO. 2', item_no: '5' }), dl('f', '2026-10-25', { kind: 'filing' })]);
    expect(f.map((e) => [e.kind, e.detail || ''])).toEqual([['opened', ''], ['hearing_listed', 'TSHC, Court 2, item 5']]);
  });
});

describe('hearing update', () => {
  it('has the outcome chips the spec lists, in order', () => {
    expect(OUTCOMES.map((o) => o.label)).toEqual(['Adjourned', 'Heard (part-heard)', 'Reserved for orders', 'Interim order granted', 'Interim order refused', 'Notice issued', 'Counter / reply filed', 'Listed for final hearing', 'Disposed / judgment', 'Not reached', 'Other']);
  });

  it('toggles chips as a set kept in chip order', () => {
    expect(toggleOutcome(['other'], 'adjourned')).toEqual(['adjourned', 'other']);
    expect(toggleOutcome(['adjourned', 'other'], 'adjourned')).toEqual(['other']);
    expect(isDisposed(['disposed'])).toBe(true);
  });

  it('lists hearings up to today with no outcome, newest first, the pushed one leading', () => {
    const ds = [dl('a', '2026-10-18'), dl('b', '2026-10-20 05:00:00Z'), dl('c', '2026-10-21'), dl('d', '2026-10-19', { outcome: ['adjourned'] }), dl('e', '2026-10-20', { kind: 'filing' }), dl('f', '2026-09-01')];
    expect(hearingsToUpdate(ds, '2026-10-20').map((d) => d.id)).toEqual(['b', 'a']);
    expect(hearingsToUpdate(ds, '2026-10-20', 'd').map((d) => d.id)).toEqual(['d', 'b', 'a']);
  });

  it('asks for an outcome and a next date unless not given or disposed', () => {
    const base = { held_on: '2026-10-20', outcomes: [] as string[], note: '' };
    expect(hearingFormProblems(base)).toHaveLength(2);
    expect(hearingFormProblems({ ...base, outcomes: ['adjourned'], noNextDate: true })).toEqual([]);
    expect(hearingFormProblems({ ...base, outcomes: ['disposed'] })).toEqual([]);
  });

  it('sends the multipart fields the contract names', () => {
    const fd = hearingFormData({ hearing: 'h1', held_on: '2026-10-20', outcomes: ['adjourned', 'notice_issued'], nextDate: '2026-11-03', courtHall: ' 21 ', itemNo: '14', note: 'Adjourned at request.', idea: 'Cite X', noteFiles: [new File(['a'], 'a.jpg')], ideaFiles: [new File(['b'], 'b.pdf')] });
    expect(fd.get('hearing')).toBe('h1');
    expect(fd.getAll('outcomes[]')).toEqual(['adjourned', 'notice_issued']);
    expect([fd.get('next_date'), fd.get('court_hall'), fd.get('item_no')]).toEqual(['2026-11-03', '21', '14']);
    expect((fd.get('note_files') as File).name).toBe('a.jpg');
    expect((fd.get('idea_files') as File).name).toBe('b.pdf');
    const disposed = hearingFormData({ held_on: '2026-10-20', outcomes: ['disposed'], nextDate: '2026-11-03', note: '' });
    expect(disposed.get('next_date')).toBeNull();
    expect(disposed.get('idea')).toBeNull();
  });
});

describe('closing', () => {
  it('reads remedies from the server whatever the field names', () => {
    expect(remedyFrom({ rule: 'tshc_writ_appeal', name: 'Writ appeal', days: 30, safe_date: '2026-11-19', outer_date: '2026-12-02', deadlines: ['d1', 'd2'], verified: 'statute' }))
      .toEqual({ key: 'tshc_writ_appeal', name: 'Writ appeal', days: 30, safe: '2026-11-19', outer: '2026-12-02', source: undefined, verified: 'statute', confirmed: false, deadlines: ['d1', 'd2'] });
  });

  it('reads remedies from the closing deadlines (one per rule, the safe date), leaving out follow-ups', () => {
    const r = remediesFromDeadlines([
      dl('s', '2026-11-19', { origin: 'closing', rule: 'writ_appeal', title: 'Last day: Writ appeal', kind: 'filing', confirmed: false }),
      dl('rv', '2026-11-18', { origin: 'closing', rule: 'review', title: 'Last day: Review', kind: 'filing', confirmed: true }),
      dl('f', '2027-01-01', { origin: 'closing', rule: 'followup:caveat', title: 'Caveat', kind: 'other', confirmed: false }),
      dl('x', '2026-11-01', { origin: 'manual' }),
    ]);
    expect(r.map((x) => [x.name, x.safe, x.outer, x.confirmed, x.deadlines])).toEqual([
      ['Review', '2026-11-18', undefined, true, ['rv']],
      ['Writ appeal', '2026-11-19', undefined, false, ['s']],
    ]);
  });

  it("shows the server's remedies (safe and outer dates), confirmed as the live deadline says", () => {
    const server = [remedyFrom({ rule: 'writ_appeal', remedy: 'Writ appeal', days: 30, safe_date: '2026-11-19', outer_date: '2026-12-02', deadline: 's', confirmed: false })];
    const live = liveRemedies(server, [dl('s', '2026-11-19', { origin: 'closing', rule: 'writ_appeal', title: 'Last day: Writ appeal', kind: 'filing', confirmed: true })]);
    expect(live.map((x) => [x.name, x.safe, x.outer, x.confirmed, x.deadlines])).toEqual([['Writ appeal', '2026-11-19', '2026-12-02', true, ['s']]]);
    expect(liveRemedies([], [dl('s', '2026-11-19', { origin: 'closing', rule: 'writ_appeal', title: 'Last day: Writ appeal', kind: 'filing' })]).map((x) => x.safe)).toEqual(['2026-11-19']);
  });

  it('says both dates and that they are Nyaya Setu\'s calculation', () => {
    expect(remedyDates({ safe: '2026-11-19', outer: '2026-12-02' })).toBe('Safe date 19 Nov 2026 · Outer date 2 Dec 2026 (with copy time)');
    expect(remedyDates({ safe: '2026-11-19' })).toBe('Safe date 19 Nov 2026');
    expect(CALC_NOTE).toBe("Nyaya Setu's calculation, check before relying on it");
    expect(daysLeft('2026-10-25', '2026-10-20')).toBe(5);
  });

  it('offers follow-ups for a win and bail for a conviction', () => {
    expect(suggestedFollowups('won')).toEqual(['caveat', 'compliance', 'contempt', 'execution', 'originals']);
    expect(suggestedFollowups('lost', 'conviction')).toEqual(['bail_appeal']);
    expect(suggestedFollowups('lost')).toEqual([]);
    expect(suggestedFollowups('won', 'acquittal')).toEqual(['sureties']);
    expect(outcomeBody({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-20', bench: ' ', summary: ' Delay ' })).toEqual({ disposal: 'dismissed', result: 'lost', decided_on: '2026-10-20', summary: 'Delay' });
  });
});

describe('acknowledgement', () => {
  it('uses the exact text', () => {
    expect(ACK_TEXT).toBe('I have checked this and I want Nyaya Setu to proceed. I understand Nyaya Setu can make mistakes and I am responsible for what is filed.');
    expect(ackBody({ kind: 'portal_submit', payload: { site: 'x' }, matter: 'm1' })).toEqual({ kind: 'portal_submit', payload: { site: 'x' }, matter: 'm1', agree: true, text: ACK_TEXT, device: 'web' });
    // Nyaya Setu's request (pending): given by its id, with the payload the sheet showed.
    expect(ackBody({ kind: 'portal_submit', payload: { site: 'x' }, matter: 'm1', pending: 'ack1' })).toEqual({ id: 'ack1', payload: { site: 'x' }, agree: true, text: ACK_TEXT, device: 'web' });
    expect(ackCancelBody('ack1')).toEqual({ id: 'ack1', action: 'cancel' });
  });

  it('formats fields, documents, fee and screenshot', () => {
    expect(ackFieldRows({ case_type: 'WP', petitionerName: 'Ravi', urgent: true, empty: '' })).toEqual([
      { label: 'Case type', value: 'WP' }, { label: 'Petitioner Name', value: 'Ravi' }, { label: 'Urgent', value: 'Yes' }, { label: 'Empty', value: '(empty)' },
    ]);
    expect(ackFieldRows([{ name: 'advocate_code', value: 'TS/1/2015' }])).toEqual([{ label: 'Advocate code', value: 'TS/1/2015' }]);
    expect(ackDocumentLine({ name: 'Vakalat.pdf', pages: 3, size: 245760 })).toBe('Vakalat.pdf · 3 pages · 240 KB');
    expect(ackPreviewHref({ name: 'a', source: 's1' }, 'm1')).toBe('/matters/m1?tab=documents&doc=s1');
    expect(ackPreviewHref({ name: 'a', url: 'javascript:alert(1)' }, undefined)).toBeNull();
    expect(ackFee(250)).toBe('₹250');
    expect(ackFee({ amount: '1,000', currency: 'INR' })).toBe('₹1,000');
    expect(ackFee(null)).toBeNull();
    expect(screenshotSrc('https://x/s.png')).toBe('https://x/s.png');
    expect(screenshotSrc('A'.repeat(300))).toMatch(/^data:image\/jpeg;base64,/);
    expect(screenshotSrc('nope')).toBeNull();
  });

  it('maps a stopped action to its kind', () => {
    expect(ackKindFor('upload')).toBe('portal_upload');
    expect(ackKindFor('Pay fee')).toBe('portal_pay');
    expect(ackKindFor('portal_sign')).toBe('portal_sign');
    expect(ackKindFor('click Submit')).toBe('portal_submit');
  });
});

describe('cause-list confirmation', () => {
  const item = (id: string, extra: any = {}) => ({ id, firm: 'f', date: '2026-10-21', court_code: 'TSHC', court_hall: 'COURT NO. 3', item_no: '4', case_number: 'WP/1/2026', bench: null, heading: '', section: '', petitioner: 'Ravi', respondent: 'State', pet_advocates: null, res_advocates: null, hearing: '', matter: '', users: null, source_sha256: '', fetched_at: '', ...extra });
  const me = { id: 'u1', causelist_confirmed: ['SRI T HEMANTH KUMAR'], causelist_rejected: ['T.H. KUMARI'] };

  it('lists unanswered suggestions for me, best match first', () => {
    const list = pendingSuggestions([
      item('a', { suggest: [{ user: 'u1', printed: 'T. HEMANTH  KUMAR', score: 0.7 }] }),
      item('b', { suggest: [{ user: 'u1', printed: 'T.H. KUMARI', score: 0.8 }] }),
      item('c', { suggest: [{ user: 'u1', printed: 'H KUMAR T', score: 0.9 }], confirm_state: { u1: 'not_me' } }),
      item('d', { suggest: [{ user: 'u2', printed: 'X', score: 1 }] }),
      item('e', { suggest: [{ user: 'u1', printed: 'HEMANTH KUMAR', score: 0.95 }] }),
      item('f', { suggest: [{ user: 'u1', printed: 'sri t hemanth kumar', score: 0.99 }] }),
    ] as any, me);
    expect(list.map((s) => [s.item.id, s.printed])).toEqual([['e', 'HEMANTH KUMAR'], ['a', 'T. HEMANTH  KUMAR']]);
    expect(suggestionsTitle(3)).toBe('3 cause-list entries may be yours');
    expect(suggestionsTitle(1)).toBe('1 cause-list entry may be yours');
  });

  it('finds the matter by case number and prefills a new one', () => {
    const ms = [{ id: 'm1', case_numbers: ['WP/1/2026'] }];
    expect(matterForItem(item('a') as any, ms)?.id).toBe('m1');
    expect(matterForItem(item('a', { case_number: 'WP/9/2026' }) as any, ms)).toBeNull();
    const href = newMatterHref({ case_number: 'WP/1/2026', court_code: 'TSHC', petitioner: 'Ravi', respondent: 'State', item: 'a' });
    expect(href).toBe('/matters/new?case_numbers=WP%2F1%2F2026&court=TSHC&name=Ravi+v.+State&causelist_item=a');
    expect(causelistPrefill(href.split('?')[1])).toEqual({ caseNumbers: 'WP/1/2026', courtCode: 'TSHC', name: 'Ravi v. State' });
    expect(causelistPrefill('court=TSHC')).toEqual({});
  });
});
