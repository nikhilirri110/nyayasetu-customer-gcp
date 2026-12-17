// Listening feedback round (2026-10-19): the pure rules behind speaker colours
// and badges, Recently discarded, the progress bar, auto-scroll and the
// "What did I miss?" cards.
import { describe, expect, it } from 'vitest';
import { RESTORE_WINDOW_MS } from '@/lib/os/conversation-stuck';
import { SPEAKER_PALETTE, badgeText, shownName, speakerIndex, speakerStyle } from '@/components/os/listening/speaker-palette';
import { firstLine, isRestorable, lengthLabel, pbDateString, recordingSeconds, restoreHoursLeft, restoreLabel, trashFilter } from '@/components/os/listening/restore';
import { KEEP_OPEN_TEXT, STAGE_TEXT, barView, etaText, piecesSentText, remainingSeconds, showUploadState, uploadLine } from '@/components/os/listening/progress';
import { initialPin, isPinned, onLines, onScroll } from '@/components/os/listening/scroll-pin';
import { readyFilter, recordingsFilter, rowTitle, statusChip } from '@/components/os/listening/recordings';
import { MISS_BUTTON_TEXT, MISS_EMPTY_TEXT, MISS_SHEET_TITLE, isDismissSwipe, openQuestions } from '@/components/os/listening/suggestions';

const NOW = Date.parse('2026-10-19T10:00:00.000Z');
const ago = (ms: number) => pbDateString(NOW - ms);
const H = 3600_000;

describe('speaker palette', () => {
  it('maps_A_to_H_onto_the_eight_colours_and_wraps', () => {
    expect(SPEAKER_PALETTE).toHaveLength(8);
    expect('ABCDEFGH'.split('').map(speakerIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(speakerIndex('I')).toBe(0);
    expect(speakerIndex('J')).toBe(1);
    expect(speakerIndex('a')).toBe(0);
    expect(speakerIndex(' b ')).toBe(1);
    expect(speakerIndex('1')).toBe(0);
    expect(speakerIndex('3')).toBe(2);
    // Anything else is stable and in range.
    expect(speakerIndex('spk-x')).toBe(speakerIndex('spk-x'));
    expect(speakerIndex('spk-x')).toBeGreaterThanOrEqual(0);
    expect(speakerIndex('spk-x')).toBeLessThan(8);
  });

  it('uses_the_contract_values_for_light_and_dark', () => {
    expect(SPEAKER_PALETTE[0]).toEqual({ lightBg: '#E3F0E8', lightFg: '#1B5E3B', darkBg: '#1E3A2B', darkFg: '#8FD0A9' });
    expect(SPEAKER_PALETTE[7]).toEqual({ lightBg: '#ECE8E2', lightFg: '#5B4E3E', darkBg: '#312C26', darkFg: '#CBBFAE' });
    expect(speakerStyle('B')).toEqual({ '--spk-bg': '#E6EEF9', '--spk-fg': '#1F4E8C', '--spk-bg-dark': '#1E2D44', '--spk-fg-dark': '#9CBDEB' });
    expect(speakerStyle('J')).toEqual(speakerStyle('B'));
  });

  it('badge_shows_a_name_only_when_confident_or_typed_and_the_role_under_it', () => {
    expect(badgeText('A')).toEqual({ title: 'Speaker A', role: '' });
    expect(badgeText('A', { role: 'advocate', name: 'Hemanth', name_confidence: 0.92 })).toEqual({ title: 'Hemanth', role: 'Advocate' });
    expect(badgeText('B', { role: 'client', name: 'Devi Supriya', name_confidence: 0.8 })).toEqual({ title: 'Devi Supriya', role: 'Client' });
    expect(badgeText('B', { role: 'client', name: 'Devi', name_confidence: 0.79 })).toEqual({ title: 'Speaker B', role: 'Client' });
    // A name with no score is from an older record: shown.
    expect(badgeText('B', { role: 'client', name: 'Devi' })).toEqual({ title: 'Devi', role: 'Client' });
    expect(badgeText('C', { role: 'other', name: 'Ramesh', edited: true, name_confidence: 0 })).toEqual({ title: 'Ramesh', role: 'Other' });
    expect(badgeText('C', undefined, 'other')).toEqual({ title: 'Speaker C', role: 'Other' });
    expect(shownName({ name: '   ', edited: true })).toBe('');
  });
});

describe('recently discarded', () => {
  it('filters_my_discarded_recordings_from_the_last_24_hours_in_pocketbase_date_form', () => {
    expect(RESTORE_WINDOW_MS).toBe(24 * 60 * 60 * 1000);
    expect(trashFilter('u1abc', NOW)).toBe('status = "discarded" && discarded_at >= "2026-10-18 10:00:00.000Z" && started_by = "u1abc"');
    expect(trashFilter('u1" || 1=1 || "', NOW)).toContain('started_by = "u111"');
  });

  it('counts_whole_hours_left_rounded_up_and_stops_at_24_hours', () => {
    expect(restoreHoursLeft(ago(0), NOW)).toBe(24);
    expect(restoreHoursLeft(ago(50 * 60_000), NOW)).toBe(24);
    expect(restoreHoursLeft(ago(23 * H + 55 * 60_000), NOW)).toBe(1);
    expect(restoreHoursLeft(ago(24 * H), NOW)).toBe(0);
    expect(restoreHoursLeft('', NOW)).toBe(0);
    expect(isRestorable(ago(2 * H), NOW)).toBe(true);
    expect(isRestorable(ago(25 * H), NOW)).toBe(false);
    expect(restoreLabel(5)).toBe('Restorable for 5 h');
  });

  it('row_text_has_length_and_first_line_or_no_transcript_yet', () => {
    expect(recordingSeconds({ audio: [{ file: 'a', seconds: 15 }, { file: 'b', seconds: 14.6 }], segments: [] })).toBe(30);
    expect(recordingSeconds({ audio: [], segments: [{ i: 0, speaker: 'A', role: '', start: 0, end: 61.2, text: 'x', lang: 'en' }] })).toBe(61);
    expect(lengthLabel(42)).toBe('42 s');
    expect(lengthLabel(9 * 60 + 10)).toBe('9 min');
    expect(lengthLabel(65 * 60)).toBe('1 h 05 min');
    expect(firstLine(null)).toBe('No transcript yet');
    expect(firstLine([
      { i: 1, speaker: 'B', role: '', start: 4, end: 8, text: 'Second', lang: 'en' },
      { i: 0, speaker: 'A', role: '', start: 0, end: 4, text: '  Tell me\nwhat happened ', lang: 'en' },
    ])).toBe('Tell me what happened');
    expect(firstLine([{ i: 0, speaker: 'A', role: '', start: 0, end: 4, text: 'x'.repeat(200), lang: 'en' }], 20)).toBe(`${'x'.repeat(17)}...`);
  });
});

describe('progress bar', () => {
  it('names_each_stage_in_words', () => {
    expect([STAGE_TEXT.sending, STAGE_TEXT.transcribing, STAGE_TEXT.understanding, STAGE_TEXT.matching, STAGE_TEXT.gaps]).toEqual([
      'Sending recording', 'Transcribing', 'Understanding the conversation', 'Checking your matters', 'Finding what is missing',
    ]);
    expect(KEEP_OPEN_TEXT).toBe('Keep Nyaya Setu open until your recording is sent');
    expect(piecesSentText(3, 7)).toBe('3 of 7 pieces sent');
  });

  it('counts_the_eta_down_from_when_the_server_wrote_it', () => {
    const p = { eta_seconds: 150, updated: new Date(NOW - 30_000).toISOString() };
    expect(remainingSeconds(p, NOW)).toBe(120);
    expect(etaText(remainingSeconds(p, NOW))).toBe('About 2 min left');
    expect(etaText(61)).toBe('About 2 min left');
    expect(etaText(45)).toBe('About 1 min left');
    expect(etaText(20)).toBe('Almost done');
    expect(etaText(null)).toBe('');
    expect(remainingSeconds({ eta_seconds: null, updated: '' }, NOW)).toBeNull();
    expect(remainingSeconds({ eta_seconds: 10, updated: new Date(NOW - 60_000).toISOString() }, NOW)).toBe(0);
  });

  it('shows_the_upload_line_only_when_pieces_are_really_waiting', () => {
    expect(showUploadState({ sent: 0, total: 0, online: true })).toBe(false);
    expect(showUploadState({ sent: 3, total: 4, online: true })).toBe(false);
    expect(showUploadState({ sent: 2, total: 4, online: true })).toBe(true);
    expect(showUploadState({ sent: 4, total: 4, online: false })).toBe(true);
    expect(uploadLine({ sent: 2, total: 4, online: true })).toBe('2 waiting to send');
    expect(uploadLine({ sent: 2, total: 3, online: false })).toBe('Offline. 1 waiting to send');
  });

  it('bar_is_sending_from_the_local_queue_then_follows_the_server_stage', () => {
    expect(barView({ status: 'recording' }, { sent: 2, total: 5, online: true }, NOW)).toEqual({ stage: 'sending', text: 'Sending recording', pct: 6, eta: '', sending: { sent: 2, total: 5 } });
    expect(barView({ status: 'ready' }, null, NOW)).toBeNull();
    expect(barView({ status: 'processing', progress: null }, null, NOW)).toMatchObject({ pct: null, text: 'Nyaya Setu is reading the conversation' });
    expect(barView({ status: 'processing', progress: { stage: 'matching', pct: 65, eta_seconds: 40, updated: new Date(NOW).toISOString() } }, null, NOW))
      .toEqual({ stage: 'matching', text: 'Checking your matters', pct: 65, eta: 'About 1 min left' });
  });
});

describe('auto-scroll', () => {
  it('pinned_when_the_end_is_on_screen_above_the_bottom_bar', () => {
    expect(isPinned(700, 800, 100)).toBe(true);
    expect(isPinned(790, 800, 100)).toBe(true);
    expect(isPinned(1200, 800, 100)).toBe(false);
  });

  it('follows_new_lines_when_pinned_and_shows_the_pill_when_not', () => {
    let s = initialPin(3);
    let r = onLines(s, 4);
    expect(r.scroll).toBe(true);
    expect(r.state.pill).toBe(false);
    s = onScroll(r.state, false);
    r = onLines(s, 6);
    expect(r.scroll).toBe(false);
    expect(r.state.pill).toBe(true);
    // Same count again: nothing changes.
    expect(onLines(r.state, 6).state.pill).toBe(true);
    // Back at the bottom: the pill goes.
    expect(onScroll(r.state, true)).toMatchObject({ pinned: true, pill: false });
  });
});

describe('what did I miss', () => {
  it('uses_the_exact_copy', () => {
    expect([MISS_BUTTON_TEXT, MISS_SHEET_TITLE, MISS_EMPTY_TEXT]).toEqual(['What did I miss?', 'Questions you may have missed', 'Nothing obvious is missing yet.']);
  });

  it('shows_open_questions_with_local_marks_winning', () => {
    const stored = [
      { id: 'q1', question: 'When was the order served?', why: 'Limitation.', state: 'open' as const },
      { id: 'q2', question: 'Is there an FIR?', why: '', state: 'dismissed' as const },
      { id: 'q3', question: 'Who holds the patta?', why: '', state: 'open' as const },
    ];
    const fresh = [{ id: 'q1', question: 'When was the order served?', why: '' }, { id: 'q4', question: 'Any earlier appeal?', why: 'Bar.' }];
    expect(openQuestions(stored, fresh, {}).map((q) => q.id)).toEqual(['q1', 'q3', 'q4']);
    expect(openQuestions(stored, fresh, { q3: 'asked', q4: 'dismissed' }).map((q) => q.id)).toEqual(['q1']);
    expect(openQuestions(null, null, {})).toEqual([]);
  });

  it('a_far_or_fast_swipe_dismisses', () => {
    expect(isDismissSwipe(30, 100)).toBe(false);
    expect(isDismissSwipe(-150, 0)).toBe(true);
    expect(isDismissSwipe(40, 900)).toBe(true);
  });
});

describe('recordings list', () => {
  it('filters_mine_and_names_each_status', () => {
    expect(recordingsFilter('u1')).toBe('started_by = "u1" && status != "discarded"');
    expect(readyFilter('u1')).toBe('started_by = "u1" && status = "ready"');
    expect(['recording', 'processing', 'ready', 'failed'].map((s) => statusChip(s).label)).toEqual(['Listening', 'Nyaya Setu is working', 'Ready to file', 'Failed']);
    expect(statusChip('filed', 'Reddy v. State').label).toBe('Filed to Reddy v. State');
    expect(statusChip('filed').label).toBe('Filed');
  });

  it('row_title_is_the_client_name_else_the_first_line', () => {
    const seg = [{ i: 0, speaker: 'A', role: '' as const, start: 0, end: 3, text: 'Namaste sir', lang: 'te' }];
    expect(rowTitle({ extraction: { client_name: 'Devi Supriya' }, speakers: [], segments: seg })).toBe('Devi Supriya');
    expect(rowTitle({ extraction: { fields: [{ field: 'client_name', value: 'Ravi Kumar' }] }, speakers: [], segments: seg })).toBe('Ravi Kumar');
    expect(rowTitle({ extraction: null, speakers: [{ label: 'B', role: 'client', confidence: 1, name: 'Ravi', edited: true }], segments: seg })).toBe('Ravi');
    expect(rowTitle({ extraction: null, speakers: [], segments: seg })).toBe('Namaste sir');
    expect(rowTitle({ extraction: null, speakers: [], segments: [] })).toBe('No transcript yet');
  });
});
