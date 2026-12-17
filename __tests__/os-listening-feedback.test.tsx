// @vitest-environment jsdom
// Listening feedback round (2026-10-19), web: Stop asks first and Discard asks
// again; the quiet "Listening" bar; the top progress bar; "Nyaya Setu is done" with
// the pinned next action; Recordings and Recently discarded; "What did I miss?".
// The backend is mocked at the API boundary with the contract's shapes.
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse('2026-10-19T10:00:00Z');

const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, any>>,
  list: (() => []) as (col: string, opts: any) => any[],
  osApi: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  recorder: { onChunk: null as null | ((b: Blob, seq: number, final: boolean) => void), stops: 0 },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
}));

vi.mock('@/lib/os/pb', () => ({
  osApi: (path: string, init?: any) => h.osApi(path, init),
  pb: () => ({ authStore: { token: 'tok' } }),
}));
vi.mock('@/lib/os/hooks', () => ({
  useLiveRecord: (col: string, id?: string | null) => {
    const record = id ? h.db[col]?.[id] ?? null : null;
    return { record, loading: false, error: id && !record ? 'Not found' : null };
  },
  useLiveList: (col: string, opts: any = {}) => ({ items: opts.enabled === false ? [] : h.list(col, opts), loading: false, error: null, reload: () => {} }),
  useNow: () => Date.parse('2026-10-19T10:00:00Z'),
  useUser: () => ({ id: 'u1', name: 'Hemanth' }),
  useDirectory: () => ({ users: [], byId: () => undefined }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push, replace: vi.fn(), back: h.back }), usePathname: () => '/today' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: any) => React.createElement('a', { href, ...p }, children) }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/components/os/lisa-markdown', () => ({ LisaMarkdown: ({ content }: { content: string }) => React.createElement('div', null, content) }));
vi.mock('@/components/os/onboarding/use-live-recorder', () => ({
  useLiveRecorder: ({ onChunk }: { onChunk: (b: Blob, seq: number, final: boolean) => void }) => {
    h.recorder.onChunk = onChunk;
    const [state, setState] = React.useState('idle');
    return {
      state, seconds: 12, level: 0.3, error: null,
      start: async () => { setState('recording'); return true; },
      stop: async () => { h.recorder.stops++; onChunk(new Blob(['last'], { type: 'audio/wav' }), 9, true); setState('idle'); },
      pause: async () => setState('paused'),
      resume: async () => setState('recording'),
    };
  },
}));

import { ListeningProvider, useListening } from '@/components/os/listening/listening-provider';
import { RecordingBar } from '@/components/os/listening/recording-bar';
import { ConversationView } from '@/components/os/listening/conversation-view';
import { QuestionCards, useMissed } from '@/components/os/listening/missed-sheet';
import { ReadyRecordings, RecordingsView, TrashView } from '@/components/os/listening/recordings-view';
import { pbDateString } from '@/components/os/listening/restore';
import { CountryProvider } from '@/components/os/country';

let root: Root;
let box: HTMLElement;
const mount = async (el: React.ReactElement) => { await act(async () => { root.render(<CountryProvider code="IN">{el}</CountryProvider>); }); };
const text = () => document.body.textContent || '';
const button = (label: RegExp) => {
  const b = [...document.body.querySelectorAll('button')].find((x) => label.test((x.textContent || '').trim()) || label.test(x.getAttribute('aria-label') || ''));
  if (!b) throw new Error(`no button ${label} in: ${text()}`);
  return b as HTMLButtonElement;
};
const click = async (label: RegExp) => { await act(async () => { button(label).click(); }); };
const flush = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
const calls = (path: string) => h.osApi.mock.calls.filter(([p]) => p === path);
const Q = (sent: number, total: number, online = true) => ({ sent, total, online });

const MATTER = { id: 'm1', name: 'Reddy v. State', number: 'WP 1234/2026', client: 'cl1', firm: 'f1' };
const conv = (p: Record<string, any> = {}) => ({
  id: 'c1', created: '2026-10-19 09:00:00.000Z', updated: '', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'ready',
  segments: [
    { i: 0, speaker: 'A', start: 0, end: 4, text: 'Tell me what happened with the land.', role: '', lang: 'en' },
    { i: 1, speaker: 'B', start: 4, end: 9, text: 'Sir, the tahsildar cancelled my patta.', role: '', lang: 'en' },
  ],
  speakers: [{ label: 'A', role: 'advocate', confidence: 0.9, name: 'Hemanth', name_confidence: 0.9 }, { label: 'B', role: 'client', confidence: 0.85 }],
  summary: 'A patta was cancelled.', extraction: { fields: [], facts: [] }, match: null, gaps: [], matter: '', languages: ['en'], audio: [{ file: 'a', seconds: 540 }], files: [], source: '', error: '',
  ...p,
});

beforeEach(() => {
  h.db = { matters: { m1: MATTER } };
  h.list = () => [];
  h.osApi.mockReset();
  h.push.mockReset();
  h.back.mockReset();
  h.toast.mockReset(); h.toast.success.mockReset(); h.toast.error.mockReset();
  h.recorder = { onChunk: null, stops: 0 };
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  box.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('stop asks first', () => {
  function Starter() {
    const l = useListening()!;
    return <div><span data-testid="phase">{l.phase}</span><button type="button" onClick={() => void l.start()}>go</button></div>;
  }

  const startRecording = async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ segments_added: 1 }), { status: 200 })));
    h.osApi.mockImplementation(async (path: string) => (path === '/conversations' ? { id: 'c1' } : { ok: true }));
    await mount(<ListeningProvider><Starter /></ListeningProvider>);
    await click(/^go$/);
  };

  it('keep_recording_closes_the_question_and_recording_goes_on', async () => {
    await startRecording();
    await click(/^Stop$/);
    expect(text()).toContain('Stop listening?');
    expect(button(/^Send to Nyaya Setu$/)).toBeTruthy();
    expect(button(/^Discard$/)).toBeTruthy();
    await click(/^Keep recording$/);
    expect(text()).not.toContain('Stop listening?');
    expect(h.recorder.stops).toBe(0);
    expect(box.querySelector('[data-testid=phase]')!.textContent).toBe('recording');
  });

  it('discard_asks_again_cancel_goes_back_and_discard_sends_the_pieces_then_sets_it_aside', async () => {
    await startRecording();
    await act(async () => { h.recorder.onChunk!(new Blob(['a'], { type: 'audio/wav' }), 0, false); });
    await click(/^Stop$/);
    await click(/^Discard$/);
    expect(text()).toContain('Discard this recording?');
    expect(text()).toContain('It moves to Recently discarded. You can restore it for 24 hours.');
    await click(/^Cancel$/);
    expect(text()).toContain('Stop listening?');
    await click(/^Discard$/);
    await click(/^Discard$/);
    await flush();
    expect(h.recorder.stops).toBe(1);
    expect(calls('/conversations/c1').map(([, i]) => i.json)).toEqual([{ action: 'discard' }]);
    expect(calls('/conversations/c1/process')).toHaveLength(0);
    expect(h.toast).toHaveBeenCalledWith('Moved to Recently discarded', expect.anything());
    expect(box.querySelector('[data-testid=phase]')!.textContent).toBe('idle');
  });
});

describe('quiet listening bar', () => {
  const bar = (phase: any, queue: any, ending: any = null) => (
    <RecordingBar phase={phase} ending={ending} seconds={5} level={0.2} queue={queue} conversationId="c1" onPause={() => {}} onResume={() => {}} onStop={() => {}} />
  );

  it('says_listening_from_the_start_and_shows_uploads_only_when_pieces_wait', async () => {
    await mount(bar('starting', Q(0, 0)));
    expect(text()).toContain('Listening');
    expect(text()).not.toMatch(/sending|Starting|waiting/i);
    await mount(bar('recording', Q(2, 3)));
    expect(text()).not.toContain('waiting to send');
    await mount(bar('recording', Q(1, 3)));
    expect(text()).toContain('2 waiting to send');
    await mount(bar('recording', Q(3, 3, false)));
    expect(text()).toContain('Offline. Recording continues');
  });

  it('after_send_asks_to_keep_the_app_open_with_the_count', async () => {
    await mount(bar('saving', Q(3, 7), 'send'));
    expect(text()).toContain('Sending recording');
    expect(text()).toContain('Keep Nyaya Setu open until your recording is sent');
    expect(text()).toContain('3 of 7 pieces sent');
  });
});

describe('after processing', () => {
  it('processing_shows_the_stage_and_time_left_and_that_the_lawyer_can_leave', async () => {
    h.db.conversations = { c1: conv({ status: 'processing', progress: { stage: 'understanding', pct: 40, eta_seconds: 110, updated: new Date(NOW - 10_000).toISOString() } }) };
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Understanding the conversation');
    expect(text()).toContain('About 2 min left');
    expect(text()).toContain('You can leave this screen. Nyaya Setu will notify you when it is done.');
    expect(box.querySelector('[role=progressbar]')!.getAttribute('aria-valuenow')).toBe('40');
  });

  it('ready_without_a_match_pins_open_matter_which_takes_the_lawyer_to_the_empty_field', async () => {
    h.db.conversations = { c1: conv() };
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Nyaya Setu is done');
    expect(text()).toContain('Review what it found, then open the case.'); // the India site says case
    const dock = box.querySelector('[data-testid=dock]')!;
    expect(dock.textContent).toContain('Open case');
    expect(dock.textContent).toContain('Not now');
    expect(dock.textContent).toContain('What did I miss?');
    await act(async () => { [...dock.querySelectorAll('button')].find((b) => b.textContent === 'Open case')!.click(); });
    expect(document.activeElement?.id).toBe('nm-client_name');
    expect(h.osApi).not.toHaveBeenCalled();
    await act(async () => { [...dock.querySelectorAll('button')].find((b) => b.textContent === 'Not now')!.click(); });
    expect(h.push).toHaveBeenCalledWith('/conversations');
  });

  it('filed_says_where_and_pins_open_matter', async () => {
    h.db.conversations = { c1: conv({ status: 'filed', matter: 'm1' }) };
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Filed to Reddy v. State, WP 1234/2026');
    expect(box.querySelector('[data-testid=dock] a')!.getAttribute('href')).toBe('/matters/m1');
  });

  it('failed_says_why_and_pins_try_again', async () => {
    h.db.conversations = { c1: conv({ status: 'failed', error: 'Transcription timed out' }) };
    h.osApi.mockResolvedValue({});
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Transcription timed out');
    await click(/^Try again$/);
    expect(calls('/conversations/c1/process')).toHaveLength(1);
  });

  it('a_ready_recording_can_be_discarded_with_the_same_confirm', async () => {
    h.db.conversations = { c1: conv() };
    h.osApi.mockResolvedValue({ ok: true });
    await mount(<ConversationView id="c1" />);
    await click(/^Discard$/);
    expect(text()).toContain('Discard this recording?');
    const confirm = [...document.body.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent === 'Discard') as HTMLButtonElement;
    await act(async () => { confirm.click(); });
    expect(calls('/conversations/c1')[0][1].json).toEqual({ action: 'discard' });
  });

  it('a_discarded_recording_offers_restore_while_the_window_is_open', async () => {
    h.db.conversations = { c1: conv({ status: 'discarded', discarded_at: pbDateString(NOW - 3 * 3600_000) }) };
    h.osApi.mockResolvedValue({ ok: true, status: 'ready' });
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Restorable for 21 h');
    await click(/^Restore$/);
    expect(calls('/conversations/c1')[0][1].json).toEqual({ action: 'restore' });
    expect(h.toast.success).toHaveBeenCalledWith('Recording restored');
  });

  it('a_restored_recording_can_be_sent_to_lisa', async () => {
    h.db.conversations = { c1: conv({ status: 'recording', prev_status: 'recording', discarded_at: pbDateString(NOW - 3600_000), updated: pbDateString(NOW - 1000) }) };
    h.osApi.mockResolvedValue({});
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('This recording was stopped before it was sent.');
    await click(/^Send to Nyaya Setu$/);
    expect(calls('/conversations/c1/process')).toHaveLength(1);
  });
});

describe('recordings', () => {
  const rows = [
    conv({ id: 'r1', status: 'ready', extraction: { client_name: 'Devi Supriya' } }),
    conv({ id: 'r2', status: 'filed', matter: 'm1', expand: { matter: MATTER } }),
    conv({ id: 'r3', status: 'processing', segments: [] }),
  ];

  it('lists_my_recordings_with_status_and_links_recently_discarded_when_any', async () => {
    const seen: string[] = [];
    h.list = (_c, o) => { seen.push(o.filter); return o.filter.includes('"discarded" &&') ? [conv({ id: 't1', status: 'discarded' })] : o.filter.includes('status != "discarded"') ? rows : []; };
    await mount(<RecordingsView />);
    expect(seen).toContain('started_by = "u1" && status != "discarded"');
    expect(text()).toContain('Recently discarded');
    expect(text()).toContain('Devi Supriya');
    expect(text()).toContain('Ready to file');
    expect(text()).toContain('Filed to Reddy v. State');
    expect(text()).toContain('Nyaya Setu is working');
    expect(text()).toContain('No transcript yet');
    expect(text()).toContain('9 min');
    expect(box.querySelector('a[href="/conversations/r1"]')).toBeTruthy();
  });

  it('recently_discarded_lists_rows_with_hours_left_and_restores', async () => {
    h.list = (_c, o) => (o.filter.includes('"discarded" &&') ? [conv({ id: 't1', status: 'discarded', discarded_at: pbDateString(NOW - 5 * 3600_000) }), conv({ id: 't2', status: 'discarded', discarded_at: pbDateString(NOW - 25 * 3600_000), segments: [] })] : []);
    h.osApi.mockResolvedValue({ ok: true, status: 'ready' });
    await mount(<TrashView />);
    expect(text()).toContain('Recently discarded');
    expect(text()).toContain('Restorable for 19 h');
    expect(text()).toContain('Tell me what happened with the land.');
    // Past the window: off the list.
    expect(box.querySelectorAll('li')).toHaveLength(1);
    await click(/^Restore$/);
    expect(h.osApi).toHaveBeenCalledWith('/conversations/t1', { method: 'POST', json: { action: 'restore' } });
    expect(h.toast.success).toHaveBeenCalledWith('Recording restored', expect.anything());
    expect(text()).toContain('Nothing here');
  });

  it('today_shows_each_ready_recording_under_needs_you', async () => {
    h.list = (_c, o) => (o.filter === 'started_by = "u1" && status = "ready"' ? [rows[0]] : []);
    await mount(<ReadyRecordings />);
    expect(text()).toContain('Needs you');
    expect(text()).toContain('Recording ready to file');
    expect(box.querySelector('a')!.getAttribute('href')).toBe('/conversations/r1');
    h.list = () => [];
    await mount(<ReadyRecordings key="none" />);
    expect(text()).toBe('');
  });
});

describe('what did I miss', () => {
  function Harness({ stored }: { stored?: any[] }) {
    const m = useMissed('c1', stored);
    return (
      <div>
        <button type="button" onClick={() => void m.ask()}>ask</button>
        <QuestionCards items={m.items} loading={m.loading} failed={m.failed} onMark={m.mark} />
      </div>
    );
  }

  it('asks_lisa_shows_cards_and_marks_asked_or_dismissed', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      const b = JSON.parse(init.body);
      bodies.push([url, b]);
      if (b.action === 'mark') return new Response('{"ok":true}', { status: 200 });
      return new Response(JSON.stringify({ questions: [
        { id: 'q1', question: 'When was the order served?', why: 'Limitation runs from it.' },
        { id: 'q2', question: 'Was there an earlier appeal?', why: '' },
      ] }), { status: 200 });
    }));
    await mount(<Harness stored={[{ id: 'q0', question: 'Already dismissed?', why: '', state: 'dismissed' }]} />);
    await click(/^ask$/);
    await flush();
    expect(bodies[0][0]).toBe('/api/os/conversations/c1/suggest');
    expect(text()).toContain('When was the order served?');
    expect(text()).toContain('Limitation runs from it.');
    expect(text()).not.toContain('Already dismissed?');
    await act(async () => { [...document.body.querySelectorAll('button')].find((b) => b.textContent === 'Asked')!.click(); });
    await click(/^Dismiss: Was there an earlier appeal\?$/);
    await flush();
    expect(bodies.slice(1).map(([, b]) => b)).toEqual([{ action: 'mark', id: 'q1', state: 'asked' }, { action: 'mark', id: 'q2', state: 'dismissed' }]);
  });

  it('says_nothing_is_missing_quietly_when_the_route_is_not_there', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"Not found"}', { status: 404 })));
    await mount(<Harness />);
    await click(/^ask$/);
    await flush();
    expect(text()).toContain('Nothing obvious is missing yet.');
    expect(text()).not.toContain('could not check');
  });
});
