import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { signTicket, verifyTicket, type Ticket } from '../src/ticket.js';
import { VoiceSession, clipResult } from '../src/session.js';
import type { LiveEvent, LiveProvider, LiveSetup } from '../src/provider.js';
import { VOICE_TOOLS, voiceInstruction } from '../../lib/os/voice-tools.js';

const T: Ticket = { u: 'u1', n: 'Maya Chen', r: 'partner', f: 'f1', fn: 'Hale & Rowe', lang: 'auto', page: 'Today', exp: Date.now() + 60_000 };

describe('tickets', () => {
  it('round-trips and rejects forgery and expiry', () => {
    const t = signTicket(T, 's1');
    expect(verifyTicket(t, 's1')?.u).toBe('u1');
    expect(verifyTicket(t, 'other-secret')).toBeNull();
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...T, u: 'admin' })).toString('base64url');
    expect(verifyTicket(`${forged}.${sig}`, 's1')).toBeNull();
    expect(verifyTicket(`${body}.${sig}`, 's1', T.exp + 1)).toBeNull();
    expect(verifyTicket('garbage', 's1')).toBeNull();
  });
  it('are single use: a replayed socket URL is refused', () => {
    const t = signTicket({ ...T, page: 'Matters' }, 's1');
    expect(verifyTicket(t, 's1')?.u).toBe('u1');
    expect(verifyTicket(t, 's1')).toBeNull();
  });
});

describe('tool results to the voice model', () => {
  it('are clipped and reduced to status, retryable and message', () => {
    expect(clipResult({ status: 'ok' }, 100).status).toBe('error'); // empty answer is never a success
    expect(clipResult(undefined, 100).status).toBe('error');
    const r = clipResult({ status: 'ok', message: 'x'.repeat(5000), secret: 'do not pass' }, 100);
    expect(r).toEqual({ status: 'ok', retryable: false, message: 'x'.repeat(100) });
    expect(clipResult({ status: 'error', retryable: true, message: 'no' }, 100).status).toBe('error');
    expect(clipResult('plain', 100).message).toBe('plain');
  });
});

describe('system instruction', () => {
  it('keeps the voice model out of legal reasoning and approvals', () => {
    const s = voiceInstruction({ name: 'Maya', role: 'partner', firm: 'Hale', today: '2026-09-29', page: 'Today', language: 'te-IN' });
    expect(s).toMatch(/call ask_lisa/);
    expect(s).toMatch(/cannot approve, sign, send, file or delete/);
    expect(s).toMatch(/RESPOND IN/);
    expect(s).not.toMatch(/—/); // house style: no em dashes
  });
  it('declares unique tool names with object parameters', () => {
    const names = VOICE_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of VOICE_TOOLS) expect((t.parameters as any).type).toBe('object');
  });
});

class FakeProvider implements LiveProvider {
  name = 'fake';
  setup!: LiveSetup;
  emit!: (e: LiveEvent) => void;
  audio: Buffer[] = [];
  results: any[] = [];
  texts: string[] = [];
  contexts: string[] = [];
  closed = false;
  async connect(setup: LiveSetup, onEvent: (e: LiveEvent) => void) { this.setup = setup; this.emit = onEvent; onEvent({ type: 'ready' }); }
  sendAudio(b: Buffer) { this.audio.push(b); }
  sendImage() {}
  sendText(t: string) { this.texts.push(t); }
  sendContext(t: string) { this.contexts.push(t); }
  sendToolResults(r: any[]) { this.results.push(...r); }
  close() { this.closed = true; }
}

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  send(d: any) { this.sent.push(typeof d === 'string' ? JSON.parse(d) : d); }
  close() { this.readyState = 3; }
  json() { return this.sent.filter((s) => !Buffer.isBuffer(s)); }
}

async function start(memory = '') {
  const ws = new FakeSocket();
  const p = new FakeProvider();
  const logs: string[] = [];
  const calls: any[] = [];
  const app = async (body: any) => { calls.push(body); return body.action === 'memory' ? { memory } : { ok: true }; };
  const s = new VoiceSession(ws as any, T, () => p, (l) => logs.push(l), app);
  await s.start();
  return { ws, p, s, logs, calls };
}

describe('VoiceSession', () => {
  it('a bad frame (socket error) ends this session instead of crashing the gateway', async () => {
    const { ws, p, logs } = await start();
    expect(() => ws.emit('error', new Error('Max payload size exceeded'))).not.toThrow();
    expect(p.closed).toBe(true);
    expect(logs.join(' ')).toMatch(/socket error/);
  });

  it('sends the tools and a small sliding window at setup, without resumption', async () => {
    const { p, s } = await start();
    expect(p.setup.tools.map((t) => t.name)).toContain('ask_lisa');
    expect(p.setup.triggerTokens).toBeLessThanOrEqual(16000);
    expect(p.setup.targetTokens).toBeLessThan(p.setup.triggerTokens);
    expect(JSON.stringify(p.setup)).not.toMatch(/resumption/i);
    s.end('test');
  });

  it('relays tool calls to the page and clipped results back', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'c1', name: 'navigate', args: { page: 'matters' } }] });
    expect(ws.json()).toContainEqual({ type: 'tool_call', id: 'c1', name: 'navigate', args: { page: 'matters' } });
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'c1', name: 'navigate', response: { status: 'ok', message: 'Opened Matters', extra: 'x' } })), false);
    expect(p.results).toEqual([{ id: 'c1', name: 'navigate', response: { status: 'ok', retryable: false, message: 'Opened Matters' } }]);
    // A second result for the same call is ignored.
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'c1', name: 'navigate', response: { status: 'ok' } })), false);
    expect(p.results).toHaveLength(1);
    s.end('test');
  });

  it('forgets cancelled calls', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'c2', name: 'get_matter', args: { matter: 'm' } }] });
    p.emit({ type: 'tool_cancel', ids: ['c2'] });
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'c2', name: 'get_matter', response: { status: 'ok', message: 'x' } })), false);
    expect(p.results).toHaveLength(0);
    s.end('test');
  });

  it('runs ask_lisa in the background: answers the model at once and survives a cancel', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'a1', name: 'ask_lisa', args: { matter: 'm1', question: 'When is the hearing?' } }] });
    // The model hears at once that Nyaya Setu has started; the page runs the real question.
    expect(p.results).toHaveLength(1);
    expect(p.results[0]).toMatchObject({ id: 'a1', name: 'ask_lisa', response: { status: 'ok' } });
    expect(p.results[0].response.message).toMatch(/has started/);
    expect(ws.json()).toContainEqual({ type: 'tool_call', id: 'a1', name: 'ask_lisa', args: { matter: 'm1', question: 'When is the hearing?' } });
    // The lawyer talks over the wait and the model cancels: Nyaya Setu keeps working.
    p.emit({ type: 'tool_cancel', ids: ['a1'] });
    expect(ws.json().filter((m: any) => m.type === 'tool_cancel')).toHaveLength(0);
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'a1', name: 'ask_lisa', response: { status: 'ok', message: 'The hearing is on 3 November (Notice, p.1).' } })), false);
    const note = p.texts.at(-1)!;
    expect(note.startsWith('[Nyaya Setu note] Nyaya Setu\'s answer to "When is the hearing?" is ready')).toBe(true);
    expect(note).toContain('The hearing is on 3 November (Notice, p.1).');
    s.end('test');
  });

  it('"call me when it is done": the app phones them, the panel only mentions it', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'a1', name: 'ask_lisa', args: { question: 'Prepare the citation summary' } }] });
    p.emit({ type: 'tool_call', calls: [{ id: 'c1', name: 'call_when_ready', args: {} }] });
    expect(ws.json()).toContainEqual({ type: 'tool_call', id: 'c1', name: 'call_when_ready', args: {} });
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'c1', name: 'call_when_ready', response: { status: 'ok', message: 'Done.' } })), false);
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'a1', name: 'ask_lisa', response: { status: 'ok', message: 'Summary ready.' } })), false);
    p.emit({ type: 'turn_complete' });
    expect(p.texts.at(-1)).toMatch(/Nyaya Setu is phoning them with it now, as they asked/);
    s.end('test');
  });

  it('does not start the same question twice while Nyaya Setu is on it', async () => {
    const { p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'a1', name: 'ask_lisa', args: { question: 'Summarise the ticket' } }] });
    p.emit({ type: 'input_transcript', text: 'hello?' });
    p.emit({ type: 'tool_call', calls: [{ id: 'a2', name: 'ask_lisa', args: { question: 'summarise the ticket.' } }] });
    expect(p.results[1].response.message).toMatch(/already working on this question/);
    s.end('test');
  });

  it('holds the answer while Nyaya Setu is speaking, then says it', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'a1', name: 'ask_lisa', args: { question: 'q1' } }] });
    p.emit({ type: 'audio', pcm24k: Buffer.alloc(10) });
    const before = p.texts.length;
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'a1', name: 'ask_lisa', response: { status: 'ok', message: 'Answer one.' } })), false);
    expect(p.texts.length).toBe(before);
    p.emit({ type: 'turn_complete' });
    expect(p.texts.at(-1)).toContain('Answer one.');
    s.end('test');
  });

  it('keeps Nyaya Setu working through a reconnect and tells the new session', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'a1', name: 'ask_lisa', args: { question: 'q1' } }] });
    p.emit({ type: 'go_away', timeLeftMs: 1000 });
    await new Promise((r) => setTimeout(r, 10));
    expect(JSON.stringify(p.setup.recap)).toMatch(/still working on: \\"q1\\"/);
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'a1', name: 'ask_lisa', response: { status: 'ok', message: 'Answer after reconnect.' } })), false);
    expect(p.texts.at(-1)).toContain('Answer after reconnect.');
    s.end('test');
  });

  it('starts with what Nyaya Setu remembers and keeps the conversation at the end', async () => {
    const { p, s, calls } = await start('Phone call, 2 hours ago:\n- Asked Nyaya Setu: "status of the traffic ticket": NOT ANSWERED YET');
    expect(calls[0]).toEqual({ action: 'memory', user: T.u });
    expect(p.setup.systemInstruction).toContain('status of the traffic ticket');
    p.emit({ type: 'tool_call', calls: [{ id: 'a1', name: 'ask_lisa', args: { question: 'q1' } }] });
    p.emit({ type: 'input_transcript', text: 'what about the ticket' });
    p.emit({ type: 'turn_complete' });
    s.end('test');
    const j = calls.find((c) => c.action === 'journal');
    expect(j).toMatchObject({ user: T.u, turns: [{ role: 'user', text: 'what about the ticket' }], asks: [{ question: 'q1', status: 'pending' }] });
  });

  it('forwards mic audio and drops oversized frames', async () => {
    const { ws, p, s } = await start();
    ws.emit('message', Buffer.alloc(3200), true);
    ws.emit('message', Buffer.alloc(64_000), true);
    expect(p.audio).toHaveLength(1);
    s.end('test');
  });

  it('never logs what was said', async () => {
    const { p, s, logs } = await start();
    p.emit({ type: 'input_transcript', text: 'the client is Meridian Holdings' });
    p.emit({ type: 'output_transcript', text: 'Opening the Meridian matter' });
    p.emit({ type: 'turn_complete' });
    s.end('test');
    expect(logs.join('\n')).not.toMatch(/Meridian/);
    expect(p.closed).toBe(true);
  });

  it('replies in text to typing and in speech to speaking', async () => {
    const { ws, p, s } = await start();
    const audioOut = () => ws.sent.filter((x) => Buffer.isBuffer(x)).length;
    p.emit({ type: 'audio', pcm24k: Buffer.alloc(10) });
    expect(audioOut()).toBe(1);
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'text', text: 'hi' })), false);
    expect(p.texts).toContain('hi');
    expect(ws.json()).toContainEqual({ type: 'mode', mode: 'text' });
    p.emit({ type: 'audio', pcm24k: Buffer.alloc(10) });
    p.emit({ type: 'output_transcript', text: 'Hello' });
    expect(audioOut()).toBe(1); // typed turn: no speech sent
    expect(ws.json()).toContainEqual({ type: 'transcript', role: 'lisa', text: 'Hello' });
    p.emit({ type: 'input_transcript', text: 'open matters' });
    p.emit({ type: 'audio', pcm24k: Buffer.alloc(10) });
    expect(audioOut()).toBe(2); // spoke again: speech resumes
    expect(ws.json()).toContainEqual({ type: 'mode', mode: 'voice' });
    s.end('test');
  });

  it('adds screen state silently, never over Nyaya Setu speaking, latest wins, no repeats', async () => {
    const { ws, p, s } = await start();
    const ctx = (text: string) => ws.emit('message', Buffer.from(JSON.stringify({ type: 'context', text })), false);
    ctx('Page: Today');
    expect(p.contexts).toEqual(['[screen] Page: Today']);
    ctx('Page: Today');
    expect(p.contexts).toHaveLength(1); // unchanged state is not re-sent
    p.emit({ type: 'audio', pcm24k: Buffer.alloc(10) }); // Nyaya Setu is speaking
    ctx('Page: New matter, step 1');
    ctx('Page: New matter, step 2');
    expect(p.contexts).toHaveLength(1); // held while it speaks
    p.emit({ type: 'turn_complete' });
    expect(p.contexts).toEqual(['[screen] Page: Today', '[screen] Page: New matter, step 2']);
    expect(p.texts).toHaveLength(0); // context never triggers a reply
    s.end('test');
  });

  it('seeds the previous conversation once, silently and capped', async () => {
    const { ws, p, s } = await start();
    const hist = (text: string) => ws.emit('message', Buffer.from(JSON.stringify({ type: 'history', text })), false);
    hist('lawyer: open a matter for Northwind. lisa: done. ' + 'x'.repeat(5000));
    hist('a second recap is ignored');
    expect(p.contexts).toHaveLength(1);
    expect(p.contexts[0].startsWith('[earlier conversation] lawyer: open a matter')).toBe(true);
    expect(p.contexts[0].length).toBeLessThanOrEqual(2023);
    expect(p.texts).toHaveLength(0);
    s.end('test');
  });

  it('breaks a loop of identical tool calls until the lawyer speaks', async () => {
    const { ws, p, s, logs } = await start();
    const call = (id: string, args: Record<string, unknown> = { action: 'status' }) => p.emit({ type: 'tool_call', calls: [{ id, name: 'new_matter_step', args }] });
    const answer = (id: string) => ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id, name: 'new_matter_step', response: { status: 'ok', message: 'The matter is being opened.' } })), false);
    call('a'); answer('a');
    call('b'); answer('b');
    call('c', { confirmed: undefined, action: 'status' }); // same arguments, other key order
    const forwarded = ws.json().filter((m: any) => m.type === 'tool_call').map((m: any) => m.id);
    expect(forwarded).toEqual(['a', 'b']); // the third never reaches the page
    expect(p.results.at(-1)).toMatchObject({ id: 'c', response: { status: 'error' } });
    expect(p.results.at(-1).response.message).toMatch(/Do not call it again/);
    expect(logs.join(' ')).toMatch(/refused \(loop\) new_matter_step/);
    p.emit({ type: 'input_transcript', text: 'is it open yet' });
    call('d');
    expect(ws.json().filter((m: any) => m.type === 'tool_call').map((m: any) => m.id)).toContain('d');
    s.end('test');
  });

  it('caps a long run of actions without the lawyer', async () => {
    const { ws, p, s } = await start();
    for (let i = 0; i < 9; i++) {
      p.emit({ type: 'tool_call', calls: [{ id: `n${i}`, name: 'navigate', args: { page: i % 2 ? 'today' : 'matters', tab: String(i) } }] });
      ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: `n${i}`, name: 'navigate', response: { status: 'ok', message: 'ok' } })), false);
    }
    expect(p.results.at(-1)).toMatchObject({ id: 'n8', response: { status: 'error' } });
    s.end('test');
  });

  it('holds notes while a tool call is open, then sends them', async () => {
    const { ws, p, s } = await start();
    p.emit({ type: 'tool_call', calls: [{ id: 'sub', name: 'submit_new_matter', args: { confirmed: true } }] });
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'note', text: 'Northwind is open.' })), false);
    expect(p.texts).toHaveLength(0);
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'tool_result', id: 'sub', name: 'submit_new_matter', response: { status: 'ok', message: 'Northwind is open.' } })), false);
    expect(p.texts).toEqual(['[Nyaya Setu note] Northwind is open.']);
    s.end('test');
  });

  it('ends on request and tells the page', async () => {
    const { ws, s } = await start();
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'end' })), false);
    expect(ws.json()).toContainEqual({ type: 'ended', reason: 'user_ended' });
    s.end('again'); // idempotent
    expect(ws.json().filter((m: any) => m.type === 'ended')).toHaveLength(1);
  });
});

vi.setConfig({ testTimeout: 5000 });
