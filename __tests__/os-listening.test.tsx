// @vitest-environment jsdom
// India pilot web screens (WS4): listening mode, conversation review, client
// calls and the "Tell Nyaya Setu about it" box. The backend is mocked at the API
// boundary with the shapes from the plan's Contracts section.
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  db: {} as Record<string, Record<string, any>>,
  lists: {} as Record<string, any[]>,
  osApi: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  pathname: '/today',
  recorder: { onChunk: null as null | ((b: Blob, seq: number, final: boolean) => void), state: 'idle' as string, startOk: true, stops: 0 },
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
  useLiveList: (col: string) => ({ items: h.lists[col] || [], loading: false, error: null, reload: () => {} }),
  useNow: () => Date.parse('2026-10-19T10:00:00Z'),
  useUser: () => null,
  useDirectory: () => ({ users: [], byId: () => undefined }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push, replace: vi.fn(), back: h.back }), usePathname: () => h.pathname }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: any) => React.createElement('a', { href, ...p }, children) }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/components/os/lisa-markdown', () => ({ LisaMarkdown: ({ content }: { content: string }) => React.createElement('div', null, content) }));
vi.mock('@/components/os/onboarding/use-live-recorder', () => ({
  useLiveRecorder: ({ onChunk }: { onChunk: (b: Blob, seq: number, final: boolean) => void }) => {
    h.recorder.onChunk = onChunk;
    const [state, setState] = React.useState('idle');
    h.recorder.state = state;
    return {
      state, seconds: 65, level: 0.3, error: null,
      start: async () => { if (h.recorder.startOk) setState('recording'); return h.recorder.startOk; },
      stop: async () => { h.recorder.stops++; onChunk(new Blob(['last'], { type: 'audio/wav' }), 9, true); setState('idle'); },
      pause: async () => setState('paused'),
      resume: async () => setState('recording'),
    };
  },
}));

import { RecordingBar, CONSENT_TEXT } from '@/components/os/listening/recording-bar';
import { ListeningProvider, useListening } from '@/components/os/listening/listening-provider';
import { Transcript, nextRole, turns } from '@/components/os/listening/transcript';
import { ConversationView } from '@/components/os/listening/conversation-view';
import { ClientCallList } from '@/components/os/listening/client-call';
import { formRows, toFields } from '@/components/os/listening/file-conversation';
import { normalisePhone, isPhone } from '@/components/os/listening/api';
import { NarrativeBox } from '@/components/os/onboarding/narrative-box';
import { emptyDraft, type Draft } from '@/components/os/onboarding/draft';
import { CountryProvider } from '@/components/os/country';
import { mobileTarget } from '@/lib/os/mobile-links';
import type { ConversationRecord } from '@/lib/os/types-pilot';

let root: Root;
let box: HTMLElement;
const mount = async (el: React.ReactElement) => { await act(async () => { root.render(<CountryProvider code="IN">{el}</CountryProvider>); }); };
const text = () => box.textContent || '';
const button = (label: RegExp) => {
  const b = [...document.body.querySelectorAll('button')].find((x) => label.test(x.textContent || '') || label.test(x.getAttribute('aria-label') || ''));
  if (!b) throw new Error(`no button ${label} in: ${text()}`);
  return b as HTMLButtonElement;
};
const click = async (label: RegExp) => { await act(async () => { button(label).click(); }); };
const flush = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
  await act(async () => { el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
};
const calls = (path: string) => h.osApi.mock.calls.filter(([p]) => p === path);

const Q = { sent: 0, total: 0, online: true };
const MATTER = { id: 'm1', name: 'Reddy v. State', number: 'WP 1234/2026', client: 'cl1', firm: 'f1' };
const conv = (p: Partial<ConversationRecord> = {}): ConversationRecord => ({
  id: 'c1', created: '2026-10-19 09:00:00.000Z', updated: '', firm: 'f1', started_by: 'u1', mode: 'listening', status: 'ready',
  segments: [
    { i: 0, speaker: 'A', start: 0, end: 4, text: 'Tell me what happened with the land.', role: '', lang: 'en' },
    { i: 1, speaker: 'B', start: 4, end: 9, text: 'Sir, the tahsildar cancelled my patta on 12 September.', role: '', lang: 'en' },
    { i: 2, speaker: 'B', start: 9, end: 12, text: 'I got the order last week.', role: '', lang: 'en' },
  ],
  speakers: [{ label: 'A', role: 'advocate', confidence: 0.9 }, { label: 'B', role: 'client', name: 'Ravi Kumar', confidence: 0.85 }],
  summary: 'Ravi Kumar wants to challenge the cancellation of his patta.',
  extraction: {
    reply: '', summary: '', parties: [], facts: [], dates: [], questions: [],
    fields: [
      { field: 'client_name', value: 'Ravi Kumar', confidence: 'high', source: 'conversation', quote: 'my name is Ravi Kumar' },
      { field: 'matter_name', value: 'Ravi Kumar v. Revenue Department', confidence: 'medium', source: 'conversation', quote: 'the tahsildar cancelled my patta' },
      { field: 'region', value: 'US', confidence: 'low', source: 'conversation', quote: '' },
    ],
    court: 'Telangana High Court', court_code: 'TSHC', case_numbers: ['WP/1234/2026'], client_phone: '+919876543210',
  },
  match: null, gaps: [], matter: '', languages: ['en', 'te'], audio: [], files: [], source: '', error: '',
  ...p,
});

beforeEach(() => {
  h.db = { matters: { m1: MATTER }, clients: { cl1: { id: 'cl1', name: 'Ravi Kumar', firm: 'f1' } } };
  h.lists = {};
  h.osApi.mockReset();
  h.push.mockReset();
  h.toast.mockReset(); h.toast.success.mockReset(); h.toast.error.mockReset(); h.toast.message.mockReset();
  h.pathname = '/today';
  h.recorder = { onChunk: null, state: 'idle', startOk: true, stops: 0 };
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  box.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('recording bar', () => {
  it('shows_the_consent_reminder_exactly_and_lets_it_be_dismissed', async () => {
    expect(CONSENT_TEXT).toBe("Remember to take your client's consent before recording.");
    await mount(<RecordingBar phase="recording" seconds={65} level={0.2} queue={Q} conversationId="c1" onPause={() => {}} onResume={() => {}} onStop={() => {}} />);
    expect(text()).toContain(CONSENT_TEXT);
    expect(text()).toContain('Listening');
    expect(text()).toContain('1:05');
    await click(/Dismiss reminder/);
    expect(text()).not.toContain(CONSENT_TEXT);
    // Never blocks: Pause and Stop work with or without it.
    expect(button(/Pause/).disabled).toBe(false);
    expect(button(/Stop/).disabled).toBe(false);
  });

  it('pause_and_stop_call_back_and_paused_offers_resume', async () => {
    const onPause = vi.fn(), onResume = vi.fn(), onStop = vi.fn();
    await mount(<RecordingBar phase="recording" seconds={3725} level={0} queue={Q} conversationId="c1" onPause={onPause} onResume={onResume} onStop={onStop} />);
    expect(text()).toContain('1:02:05');
    await click(/Pause/);
    await click(/Stop/);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledTimes(1);
    await mount(<RecordingBar phase="paused" seconds={10} level={0} queue={Q} conversationId="c1" onPause={onPause} onResume={onResume} onStop={onStop} />);
    expect(text()).toContain('Paused');
    await click(/Resume/);
    expect(onResume).toHaveBeenCalledTimes(1);
  });
});

describe('listening provider', () => {
  function Starter({ matter }: { matter?: string }) {
    const l = useListening()!;
    return (
      <div>
        <span data-testid="phase">{l.phase}</span>
        <button type="button" onClick={() => void l.start(matter ? { matter } : {})}>go</button>
      </div>
    );
  }

  it('starts_a_conversation_sends_pieces_in_order_and_processes_on_stop', async () => {
    const sent: string[] = [];
    const fetchMock = vi.fn(async (url: string, init: any) => {
      const fd = init.body as FormData;
      sent.push(`${url}|seq=${fd.get('seq')}|final=${fd.get('final') ?? ''}`);
      return new Response(JSON.stringify({ segments_added: 1 }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    h.osApi.mockImplementation(async (path: string) => (path === '/conversations' ? { id: 'c1' } : {}));

    await mount(<ListeningProvider><Starter matter="m1" /></ListeningProvider>);
    await click(/^go$/);
    expect(calls('/conversations')[0][1]).toMatchObject({ method: 'POST', json: { mode: 'listening', matter: 'm1' } });
    expect(h.push).toHaveBeenCalledWith('/conversations/c1');
    expect(text()).toContain("Remember to take your client's consent before recording.");

    await act(async () => {
      h.recorder.onChunk!(new Blob(['a'], { type: 'audio/wav' }), 0, false);
      h.recorder.onChunk!(new Blob(['b'], { type: 'audio/wav' }), 1, false);
    });
    await flush();
    await click(/Stop/);
    // Stop asks first; recording goes on until the lawyer chooses.
    expect(document.body.textContent).toContain('Stop listening?');
    expect(h.recorder.stops).toBe(0);
    await click(/^Send to Nyaya Setu$/);
    await flush();
    expect(sent).toEqual([
      '/api/os/conversations/c1/audio|seq=0|final=',
      '/api/os/conversations/c1/audio|seq=1|final=',
      '/api/os/conversations/c1/audio|seq=9|final=1',
    ]);
    // Nyaya Setu reads it only after the last piece is saved.
    expect(calls('/conversations/c1/process')).toHaveLength(1);
    const order = h.osApi.mock.invocationCallOrder[h.osApi.mock.calls.findIndex(([p]) => p === '/conversations/c1/process')];
    expect(order).toBeGreaterThan(fetchMock.mock.invocationCallOrder[2]);
    expect(h.push).toHaveBeenLastCalledWith('/conversations/c1');
    expect(box.querySelector('[data-testid=phase]')!.textContent).toBe('idle');
    expect(text()).not.toContain('consent');
  });

  it('sets_the_conversation_aside_when_the_microphone_does_not_start', async () => {
    h.recorder.startOk = false;
    h.osApi.mockImplementation(async (path: string) => (path === '/conversations' ? { id: 'c2' } : {}));
    await mount(<ListeningProvider><Starter /></ListeningProvider>);
    await click(/^go$/);
    expect(calls('/conversations')[0][1].json).toEqual({ mode: 'listening' });
    expect(calls('/conversations/c2')[0][1].json).toEqual({ action: 'discard' });
    expect(h.push).not.toHaveBeenCalled();
    expect(box.querySelector('[data-testid=phase]')!.textContent).toBe('idle');
  });
});

describe('transcript', () => {
  it('groups_turns_and_labels_speakers_by_role', async () => {
    expect(turns(conv().segments!)).toHaveLength(2);
    expect(nextRole('advocate')).toBe('client');
    expect(nextRole('other')).toBe('advocate');
    expect(nextRole(undefined)).toBe('advocate');
    await mount(<Transcript conversation={conv()} />);
    const chips = [...box.querySelectorAll('ol button')].map((b) => b.getAttribute('aria-label'));
    // Speaker B's name has no name_confidence (an older record, named only when said): shown over its role.
    expect(chips).toEqual(['Speaker A, Advocate. Change role or name', 'Ravi Kumar, Client. Change role or name']);
    // Each label has its own colour from the shared palette.
    const a = box.querySelector('ol [data-speaker="A"]') as HTMLElement, b = box.querySelector('ol [data-speaker="B"]') as HTMLElement;
    expect(a.style.getPropertyValue('--spk-bg')).toBe('#E3F0E8');
    expect(b.style.getPropertyValue('--spk-bg-dark')).toBe('#1E2D44');
    expect(text()).toContain('cancelled my patta on 12 September. I got the order last week.');
  });

  it('one_tap_changes_a_role_and_swap_exchanges_advocate_and_client', async () => {
    h.osApi.mockResolvedValue({});
    await mount(<Transcript conversation={conv()} />);
    await act(async () => { (box.querySelectorAll('ol button')[1] as HTMLButtonElement).click(); });
    // The editor: one tap on a role.
    await click(/^Other$/);
    expect(h.osApi).toHaveBeenLastCalledWith('/conversations/c1', { method: 'POST', json: { action: 'relabel', speaker: 'B', role: 'other' } });
    // Or type a name.
    await act(async () => { (box.querySelectorAll('ol button')[0] as HTMLButtonElement).click(); });
    await typeInto(document.getElementById('spk-name-A') as HTMLInputElement, 'Hemanth');
    await click(/^Save$/);
    expect(h.osApi).toHaveBeenLastCalledWith('/conversations/c1', { method: 'POST', json: { action: 'relabel', speaker: 'A', name: 'Hemanth' } });
    h.osApi.mockClear();
    await mount(<Transcript conversation={conv({ speakers: [{ label: 'A', role: 'advocate', confidence: 0.9 }, { label: 'B', role: 'client', confidence: 0.9 }] })} />);
    await click(/Swap Advocate and Client/);
    expect(h.osApi.mock.calls.map(([, i]) => i.json)).toEqual([
      { action: 'relabel', speaker: 'A', role: 'client' },
      { action: 'relabel', speaker: 'B', role: 'advocate' },
    ]);
  });
});

describe('conversation review', () => {
  it('offers_the_matched_matter_and_files_to_it', async () => {
    h.db.conversations = { c1: conv({ match: { matter: 'm1', score: 0.86, reasons: ['Same client: Ravi Kumar'] } }) };
    h.osApi.mockResolvedValue({ matter: 'm1' });
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('This sounds like Reddy v. State, WP 1234/2026. Add this conversation to it?');
    expect(text()).toContain('Same client: Ravi Kumar');
    expect(text()).toContain('Ravi Kumar wants to challenge');
    expect(text()).toContain('Nyaya Setu is done');
    expect(text()).toContain('Review what it found, then add it to Reddy v. State.');
    await click(/^Add to Reddy v\. State$/);
    expect(h.osApi).toHaveBeenCalledWith('/conversations/c1', { method: 'POST', json: { action: 'file', target: 'existing', matter: 'm1' } });
  });

  it('not_this_matter_shows_the_prefilled_form_with_quotes_and_opens_it', async () => {
    h.db.conversations = { c1: conv({ match: { matter: 'm1', score: 0.91, reasons: [] } }) };
    h.osApi.mockResolvedValue({ matter: 'm9' });
    await mount(<ConversationView id="c1" />);
    await click(/Not this case/); // the India site says case
    expect(text()).toContain('Open a new case with this?');
    expect(text()).toContain('my name is Ravi Kumar');
    expect((box.querySelector('#nm-client_name') as HTMLInputElement).value).toBe('Ravi Kumar');
    expect((box.querySelector('#nm-case_numbers') as HTMLInputElement).value).toBe('WP/1234/2026');
    expect(box.querySelector('#nm-region')).toBeNull();
    await typeInto(box.querySelector('#nm-matter_name') as HTMLInputElement, 'Ravi Kumar v. State of Telangana');
    await click(/Open case/);
    expect(h.osApi).toHaveBeenCalledWith('/conversations/c1', {
      method: 'POST',
      json: { action: 'file', target: 'new', fields: { client_name: 'Ravi Kumar', matter_name: 'Ravi Kumar v. State of Telangana', court_code: 'TSHC', case_numbers: ['WP/1234/2026'], client_phone: '+919876543210' } },
    });
  });

  it('offers_the_near_candidates_when_lisa_is_not_sure_and_files_to_one', async () => {
    h.db.conversations = { c1: conv({ extraction: { ...conv().extraction!, candidates: [
      { matter: 'm1', score: 0.84, reasons: ['Same client'], name: 'Reddy v. State', number: 'WP 1234/2026' },
      { matter: 'm2', score: 0.8, reasons: ['Same court'], name: 'Reddy v. Union', number: 'WP 99/2026' },
    ] } }) };
    h.osApi.mockResolvedValue({ matter: 'm2' });
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('It could be one of these');
    expect(text()).toContain('Reddy v. Union, WP 99/2026');
    expect(text()).toContain('Open a new case with this?');
    await act(async () => { (box.querySelectorAll('[aria-label="Possible cases"] button')[1] as HTMLButtonElement).click(); });
    expect(h.osApi).toHaveBeenCalledWith('/conversations/c1', { method: 'POST', json: { action: 'file', target: 'existing', matter: 'm2' } });
  });

  it('a_discarded_conversation_is_set_aside_and_offers_no_filing', async () => {
    h.db.conversations = { c1: conv({ status: 'discarded', match: { matter: 'm1', score: 0.91, reasons: [] } }) };
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Discarded');
    expect(text()).not.toContain('Open a new case with this?');
    expect(text()).not.toContain('This sounds like');
  });

  it('the_advocate_answers_a_gap_themselves', async () => {
    h.db.conversations = { c1: conv({ status: 'filed', matter: 'm1', gaps: [{ id: 'g1', field: 'order_date', question: 'What is the date of the order?', why: '', answered: false, question_client: '', answer: '', quote: '', source: '' }] }) };
    h.osApi.mockResolvedValue({ ok: true });
    await mount(<ConversationView id="c1" />);
    await click(/I know this/);
    await typeInto(box.querySelector('input[aria-label^="Answer:"]') as HTMLInputElement, '12 September 2026');
    await click(/^Save$/);
    expect(h.osApi).toHaveBeenCalledWith('/conversations/c1', { method: 'POST', json: { action: 'answer', gap: 'g1', answer: '12 September 2026' } });
  });

  it('a_weak_match_goes_straight_to_a_new_matter', async () => {
    h.db.conversations = { c1: conv({ match: { matter: 'm1', score: 0.62, reasons: [] } }) };
    await mount(<ConversationView id="c1" />);
    expect(text()).not.toContain('This sounds like');
    expect(text()).toContain('Open a new case with this?');
  });

  it('shows_processing_then_failure_with_retry', async () => {
    h.db.conversations = { c1: conv({ status: 'processing' }) };
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Nyaya Setu is reading the conversation');
    h.db.conversations = { c1: conv({ status: 'failed', error: 'Transcription timed out' }) };
    h.osApi.mockResolvedValue({});
    await mount(<ConversationView id="c1" key="again" />);
    expect(text()).toContain('Transcription timed out');
    await click(/Try again/);
    expect(calls('/conversations/c1/process')).toHaveLength(1);
  });

  it('lists_gaps_and_calls_the_client_after_saving_the_phone', async () => {
    h.db.conversations = { c1: conv({
      status: 'filed', matter: 'm1',
      extraction: { ...conv().extraction!, client_phone: '' },
      gaps: [
        { id: 'g1', field: 'order_date', question: 'What is the date of the order being challenged?', why: 'Limitation runs from it.', answered: false, question_client: '', answer: '', quote: '', source: '' },
        { id: 'g2', field: 'fir_no', question: 'Is there an FIR number?', why: 'Needed for the petition.', answered: false, question_client: '', answer: '', quote: '', source: '' },
        { id: 'g3', field: 'village', question: 'Which village is the land in?', why: 'For the cause title.', answered: true, answer: 'Kondapur', quote: 'it is in Kondapur', question_client: '', source: 'advocate' },
      ],
    }) };
    h.osApi.mockImplementation(async (path: string) => (path === '/client-calls' ? { id: 'cc1' } : {}));
    await mount(<ConversationView id="c1" />);
    expect(text()).toContain('Filed to Reddy v. State, WP 1234/2026');
    expect(text()).toContain('What is the date of the order being challenged?');
    expect(text()).toContain('Limitation runs from it.');
    expect(text()).toContain('Call the client to get these?');
    expect(text()).toContain('Kondapur');
    await typeInto(box.querySelector('#call-phone') as HTMLInputElement, '98765 43210');
    await typeInto(box.querySelector('#call-lang') as HTMLSelectElement, 'te');
    // Leave the FIR question out of the call.
    await act(async () => { (box.querySelectorAll('ul input[type=checkbox]')[1] as HTMLInputElement).click(); });
    await click(/Call client/);
    expect(h.osApi).toHaveBeenCalledWith('/clients/cl1', { method: 'PATCH', json: { phone: '+919876543210', language: 'te' } });
    expect(h.osApi).toHaveBeenLastCalledWith('/client-calls', { method: 'POST', json: { matter: 'm1', gaps: ['g1'], conversation: 'c1', client: 'cl1', phone: '+919876543210', language: 'te', notify: 'push' } });
  });

  it('refuses_a_number_that_is_not_a_phone', async () => {
    h.db.conversations = { c1: conv({ status: 'filed', matter: 'm1', extraction: { ...conv().extraction!, client_phone: '' }, gaps: [{ id: 'g1', field: 'x', question: 'Q?', why: '', answered: false, question_client: '', answer: '', quote: '', source: '' }] }) };
    await mount(<ConversationView id="c1" />);
    await typeInto(box.querySelector('#call-phone') as HTMLInputElement, '12');
    await click(/Call client/);
    expect(text()).toContain('Enter the client’s mobile number, for example +91 98765 43210.');
    expect(h.osApi).not.toHaveBeenCalled();
  });
});

describe('client calls', () => {
  it('shows_each_call_status_with_cancel_and_retry', async () => {
    h.lists.client_calls = [
      { id: 'a', created: '2026-10-19 09:50:00.000Z', matter: 'm1', status: 'completed', summary: 'Ravi confirmed the order date 12 Sept 2026.' },
      { id: 'b', created: '2026-10-19 09:40:00.000Z', matter: 'm1', status: 'no_answer', attempts: 2 },
      { id: 'c', created: '2026-10-19 09:30:00.000Z', matter: 'm1', status: 'rescheduled', scheduled_for: '2026-10-19 12:30:00.000Z' },
    ];
    h.osApi.mockResolvedValue({});
    await mount(<ClientCallList matterId="m1" />);
    expect(text()).toContain('Nyaya Setu spoke to the client');
    expect(text()).toContain('Ravi confirmed the order date 12 Sept 2026.');
    expect(text()).toContain('No answer, tried 2 times');
    expect(text()).toContain('Client asked to be called later');
    await click(/Try again/);
    expect(h.osApi).toHaveBeenCalledWith('/client-calls/b', { method: 'POST', json: { action: 'retry' } });
    await click(/Cancel call/);
    expect(h.osApi).toHaveBeenCalledWith('/client-calls/c', { method: 'POST', json: { action: 'cancel' } });
  });
});

describe('tell Nyaya Setu about it', () => {
  function Wizard() {
    const [d, setD] = React.useState<Draft>(emptyDraft);
    return (
      <div>
        <NarrativeBox d={d} setD={setD} dir={{ clients: [], users: [], playbooks: [] }} onMarks={() => {}} />
        <output data-testid="draft">{JSON.stringify({ clientMode: d.clientMode, clientName: d.clientName, name: d.name, number: d.number })}</output>
      </div>
    );
  }

  it('prefills_the_whole_form_from_one_paragraph', async () => {
    h.osApi.mockResolvedValue({
      reply: '', summary: 'A writ against the Revenue Department.', parties: [], facts: [], dates: [],
      questions: [{ question: 'What is the matter number?', why: 'Required to open the matter.' }],
      fields: [
        { field: 'client_name', value: 'Ravi Kumar', confidence: 'high', source: 'narrative', quote: 'Ravi Kumar wants' },
        { field: 'matter_name', value: 'Ravi Kumar v. Revenue Department', confidence: 'high', source: 'narrative', quote: 'challenge the order' },
      ],
      court: 'TSHC', case_numbers: [],
      match: { matter: 'm1', score: 0.83, reasons: [] },
    });
    await mount(<Wizard />);
    await typeInto(box.querySelector('#narrative') as HTMLTextAreaElement, 'Ravi Kumar wants to challenge the order cancelling his patta.');
    await click(/Fill the form/);
    expect(h.osApi).toHaveBeenCalledWith('/intake/narrative', { method: 'POST', json: { text: 'Ravi Kumar wants to challenge the order cancelling his patta.' } });
    expect(JSON.parse(box.querySelector('[data-testid=draft]')!.textContent!)).toEqual({ clientMode: 'new', clientName: 'Ravi Kumar', name: 'Ravi Kumar v. Revenue Department', number: '' });
    expect(text()).toContain('Nyaya Setu filled 2 fields.');
    expect(text()).toContain('What is the matter number?');
    expect(text()).toContain('Court: TSHC');
    expect(text()).toContain('This sounds like Reddy v. State, WP 1234/2026, which is already open.');
  });
});

describe('helpers', () => {
  it('normalises_indian_and_us_numbers', () => {
    expect(normalisePhone('98765 43210')).toBe('+919876543210');
    expect(normalisePhone('098765-43210')).toBe('+919876543210');
    expect(normalisePhone('+91 98765 43210')).toBe('+919876543210');
    expect(normalisePhone('(415) 555-0100', 'US')).toBe('+14155550100');
    expect(isPhone(normalisePhone('12'))).toBe(false);
  });

  it('form_rows_keep_quotes_skip_the_region_and_always_ask_client_and_matter', () => {
    const rows = formRows({ reply: '', summary: '', parties: [], facts: [], dates: [], questions: [], fields: [{ field: 'region', value: 'US', confidence: 'low', source: '', quote: '' }], case_type: 'Writ petition' });
    expect(rows.map((r) => r.key)).toEqual(['client_name', 'matter_name', 'matter_number', 'court_code', 'matter_type', 'client_language']);
    expect(rows.filter((r) => r.required).map((r) => r.key)).toEqual(['client_name', 'matter_name']);
    // The matter number is always there, optional: empty means the firm's next number.
    expect(rows.find((r) => r.key === 'matter_number')).toMatchObject({ value: '', required: false, hint: expect.stringMatching(/next number/) });
    expect(toFields(rows, { client_name: ' A ', matter_name: 'B' })).toEqual({ client_name: 'A', matter_name: 'B', matter_type: 'Writ petition' });
    // A value the lawyer cleared is left out.
    expect(toFields(rows, { client_name: 'A', matter_name: 'B', matter_type: '' })).toEqual({ client_name: 'A', matter_name: 'B' });
  });

  it('push_links_open_the_conversation_page', () => {
    expect(mobileTarget(['conversations', 'abc123'])).toEqual({ kind: 'url', url: '/conversations/abc123' });
    expect(mobileTarget(['conversations', '../x'])).toEqual({ kind: 'url', url: '/today' });
  });
});
