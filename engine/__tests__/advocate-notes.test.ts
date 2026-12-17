// The advocate's notes are matter context for Nyaya Setu: loadMatter() attaches
// them, dealBrief() (chat, planning, drafting) renders them labelled as the
// advocate's notes; deleted notes and hearing notes a rich note stands for
// are left out; a long notebook stays within budget.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
vi.mock('../src/pb.js', () => ({ db: async () => pb }));

import { loadAdvocateNotes, noteText, notesBrief } from '../src/notes.js';
import { loadMatter } from '../src/matter.js';
import { dealBrief } from '../src/capabilities/review.js';

beforeEach(() => {
  pb = fakePb({
    matters: [{ id: 'm1', firm: 'f1', name: 'Rao v. State', number: 'WP-1', objective: 'Win the writ', deal: {} }],
    memories: [],
    matter_notes: [
      { id: 'n1', matter: 'm1', kind: 'idea', title: 'Limitation point', body: '## Limitation\n- [ ] Check **Section 5** condonation\n- [x] Read the order\n![Order](attachment:order_ab12.jpg)', pinned: false, created: '2026-10-18 10:00:00.000Z', deleted_at: '' },
      { id: 'n2', matter: 'm1', kind: 'hearing', title: 'Hearing on 20 Oct', body: 'Judge asked for the survey map.', pinned: true, held_on: '2026-10-20 12:00:00.000Z', created: '2026-10-20 15:00:00.000Z', deleted_at: '', hearing_note: 'hn2' },
      { id: 'n3', matter: 'm1', kind: 'note', title: 'Gone', body: 'Deleted text', created: '2026-10-21 10:00:00.000Z', deleted_at: '2026-10-21 11:00:00.000Z' },
      { id: 'n4', matter: 'm2', kind: 'note', title: 'Other matter', body: 'Not this one', created: '2026-10-21 10:00:00.000Z', deleted_at: '' },
    ],
    hearing_notes: [
      { id: 'hn1', matter: 'm1', held_on: '2026-09-15 12:00:00.000Z', created: '2026-09-15 15:00:00.000Z', text: 'Notice before admission ordered.' },
      { id: 'hn2', matter: 'm1', held_on: '2026-10-20 12:00:00.000Z', created: '2026-10-20 15:00:00.000Z', text: 'Same as n2' },
    ],
  });
});

describe("the advocate's notes for Nyaya Setu", () => {
  it('Markdown becomes readable text with attachments named', () => {
    expect(noteText('## Limitation\n- [ ] Check **Section 5**\n- [x] Read\n![Order](attachment:order_ab12.jpg) and [link](https://x.in)')).toBe('Limitation\n(to do) Check Section 5\n(done) Read\n[attachment: Order] and link (https://x.in)');
  });

  it('loads live notes of the matter, pinned first, plus old hearing notes no rich note stands for', async () => {
    const notes = await loadAdvocateNotes('m1');
    expect(notes.map((n) => [n.kind, n.title])).toEqual([['hearing', 'Hearing on 20 Oct'], ['idea', 'Limitation point'], ['hearing', 'Hearing notes']]);
    expect(JSON.stringify(notes)).not.toContain('Deleted text');
    expect(JSON.stringify(notes)).not.toContain('Not this one');
    expect(JSON.stringify(notes)).not.toContain('Same as n2');
  });

  it('every capability sees them through the matter brief, labelled as the advocate\'s notes', async () => {
    const m = await loadMatter('m1');
    const brief = dealBrief(m);
    expect(brief).toContain("ADVOCATE'S NOTES");
    expect(brief).toContain('not court documents or evidence');
    expect(brief).toContain('[Hearing note, 2026-10-20, pinned] Hearing on 20 Oct: Judge asked for the survey map.');
    expect(brief).toContain('[Research idea, 2026-10-18] ');
    expect(brief).toContain('[attachment: Order]');
    expect(dealBrief({ ...m, notes: [] })).not.toContain("ADVOCATE'S NOTES");
  });

  it('stays within budget for a long notebook', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ kind: 'note' as const, date: '2026-10-01', title: `N${i}`, text: 'x'.repeat(3000) }));
    const b = notesBrief(many);
    expect(b.length).toBeLessThan(9000);
    expect(b).toMatch(/older notes not shown/);
  });

  it('a firm without the collection yet gets no notes, not an error', async () => {
    pb = fakePb({});
    pb.collection = () => ({ getFullList: async () => { throw new Error('missing collection'); } });
    expect(await loadAdvocateNotes('m1')).toEqual([]);
  });
});
