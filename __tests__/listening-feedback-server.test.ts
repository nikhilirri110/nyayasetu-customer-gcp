import { describe, expect, it } from 'vitest';
import { etaSeconds, etaText, NAME_SHOWN_CONFIDENCE, progressAt, RESTORE_WINDOW_MS, restoreState, shownName, transcribeSeconds } from '@/lib/os/conversation-stuck';
import { mergeSuggestions, openQuestions, similarQuestion } from '@/lib/os/conversation-suggest';
import { relabel } from '@/lib/os/conversation-server';

// Listening feedback round 1: the shared numbers (restore window, when a name
// is shown, progress estimates) and the pure parts of "What did I miss?".

describe('restore window', () => {
  const now = Date.parse('2026-10-20T12:00:00Z');
  it('is 24 hours, with whole hours left for "Restorable for N h"', () => {
    expect(RESTORE_WINDOW_MS).toBe(86_400_000);
    expect(restoreState({ status: 'discarded', discarded_at: '2026-10-20T02:30:00.000Z' }, now)).toEqual({ restorable: true, until: '2026-10-21T02:30:00.000Z', hours_left: 15 });
    // PocketBase writes dates with a space.
    expect(restoreState({ status: 'discarded', discarded_at: '2026-10-19 12:30:00.000Z' }, now)).toMatchObject({ restorable: true, hours_left: 1 });
  });

  it('is over after 24 hours, and only a discarded conversation is restorable', () => {
    expect(restoreState({ status: 'discarded', discarded_at: '2026-10-19 11:59:59.000Z' }, now)).toMatchObject({ restorable: false, hours_left: 0 });
    expect(restoreState({ status: 'ready', discarded_at: '2026-10-20 11:00:00.000Z' }, now).restorable).toBe(false);
  });

  it('a conversation discarded before discarded_at existed counts from its last change', () => {
    expect(restoreState({ status: 'discarded', discarded_at: '', updated: '2026-10-20 10:00:00.000Z' }, now)).toMatchObject({ restorable: true, hours_left: 22 });
  });
});

describe('speaker names', () => {
  it('a name Nyaya Setu found shows from 0.8; one the lawyer typed always', () => {
    expect(NAME_SHOWN_CONFIDENCE).toBe(0.8);
    expect(shownName({ name: 'Devi Priya', name_confidence: 0.8 })).toBe('Devi Priya');
    expect(shownName({ name: 'Devi Priya', name_confidence: 0.79 })).toBe('');
    // Records from before names were scored: Nyaya Setu only named voices that said a name.
    expect(shownName({ name: 'Devi Priya' })).toBe('Devi Priya');
    expect(shownName({ name: 'Devi Priya', name_confidence: 0.2, edited: true })).toBe('Devi Priya');
    expect(shownName({ name: '  ', edited: true })).toBe('');
  });

  it('relabel by name marks the speaker edited; an empty name clears it; a voice renamed while recording has no role yet', () => {
    const c = { speakers: [{ label: 'A', role: 'client' as const, name: 'Ravi', name_confidence: 0.6, confidence: 0.7 }], segments: [{ i: 0, speaker: 'B', role: '' as const, start: 0, end: 1, text: 'x', lang: 'en' }] };
    const a = relabel(c, 'A', { name: '  Ravi   Kumar ' });
    expect(a.speakers[0]).toEqual({ label: 'A', role: 'client', name: 'Ravi Kumar', name_confidence: 1, confidence: 0.7, edited: true });
    const cleared = relabel({ ...c, speakers: a.speakers }, 'A', { name: '' });
    expect(cleared.speakers[0]).toEqual({ label: 'A', role: 'client', confidence: 0.7, edited: true });
    const live = relabel(c, 'B', { name: 'Advocate Rao' });
    expect(live.speakers[1]).toEqual({ label: 'B', name: 'Advocate Rao', name_confidence: 1, confidence: 0, edited: true });
    expect(live.segments[0].role).toBe('');
    const both = relabel(c, 'B', { role: 'advocate', name: 'Rao' });
    expect(both.speakers[1]).toEqual({ label: 'B', role: 'advocate', name: 'Rao', name_confidence: 1, confidence: 1, edited: true });
    expect(both.segments[0].role).toBe('advocate');
    expect(() => relabel(c, 'A', {})).toThrow(/role or a name/);
    expect(() => relabel(c, 'Z', { name: 'X' })).toThrow(/Unknown speaker/);
  });
});

describe('progress estimates', () => {
  it('transcribing is 20 s plus 0.12 s per audio second, then about 60 s for the engine', () => {
    expect(transcribeSeconds(540)).toBe(85);
    expect(etaSeconds('transcribing', 540)).toBe(145);
    expect(etaSeconds('understanding')).toBe(60);
    expect(etaSeconds('matching')).toBe(20);
    expect(etaSeconds('gaps')).toBe(15);
    expect(etaSeconds('done')).toBe(0);
    expect(etaSeconds('failed')).toBeNull();
  });

  it('a stage as written to the record, and the words for the time left', () => {
    const now = new Date('2026-10-20T12:00:00Z');
    expect(progressAt('transcribing', 600, now)).toEqual({ stage: 'transcribing', pct: 10, eta_seconds: 152, updated: '2026-10-20T12:00:00.000Z' });
    expect(progressAt('failed', 600, now, 40)).toEqual({ stage: 'failed', pct: 40, eta_seconds: null, updated: '2026-10-20T12:00:00.000Z' });
    expect(etaText(130)).toBe('About 2 min left');
    expect(etaText(30)).toBe('Less than a minute left');
    expect(etaText(null)).toBe('');
  });
});

describe('What did I miss: the same question in other words', () => {
  it('similar wording is the same question; a different question is not', () => {
    expect(similarQuestion('What is the FIR number?', 'What is the FIR number and police station?')).toBe(true);
    expect(similarQuestion('What is the court name and case number?', "What is the court name and the case number where it is pending?")).toBe(true);
    expect(similarQuestion("What is the client's phone number?", 'What is the phone number of the client?')).toBe(true);
    expect(similarQuestion('When was the FIR filed?', 'Which police station registered the FIR?')).toBe(false);
    expect(similarQuestion('What is the next hearing date?', 'Do you have the sale receipt for the payment?')).toBe(false);
  });

  it('merging keeps dismissed and asked questions as they are and adds only new ones as open', () => {
    let n = 0;
    const id = () => `n${++n}`;
    const stored = [
      { id: 'q1', question: 'What is the police station name and FIR number for this case?', why: 'To find the case.', state: 'dismissed' as const },
      { id: 'q2', question: 'What is the next hearing date?', why: 'Deadlines.', state: 'asked' as const },
      { id: 'q3', question: 'Do you have a receipt for the payment?', why: 'Proof.', state: 'open' as const },
    ];
    const merged = mergeSuggestions(stored, [
      { question: 'What is the FIR number and the police station?', why: 'x' },
      { question: 'What is the next hearing date in court?', why: 'x' },
      { question: 'Has the car been returned to you?', why: 'Relief to ask for.' },
      { question: '   ', why: 'empty' },
    ], id);
    expect(merged).toEqual([...stored, { id: 'n1', question: 'Has the car been returned to you?', why: 'Relief to ask for.', state: 'open' }]);
    expect(openQuestions(merged)).toEqual([
      { id: 'q3', question: 'Do you have a receipt for the payment?', why: 'Proof.' },
      { id: 'n1', question: 'Has the car been returned to you?', why: 'Relief to ask for.' },
    ]);
  });

  it('a long list drops the oldest closed questions first', () => {
    const stored = Array.from({ length: 60 }, (_, i) => ({ id: `q${i}`, question: `Unique question number ${i} about topic${i}?`, why: '', state: (i < 2 ? 'dismissed' : 'open') as 'open' | 'dismissed' }));
    const merged = mergeSuggestions(stored, [{ question: 'A completely new matter question?', why: '' }], () => 'new');
    expect(merged).toHaveLength(60);
    expect(merged.map((s) => s.id)).not.toContain('q0');
    expect(merged.at(-1)?.id).toBe('new');
  });
});
