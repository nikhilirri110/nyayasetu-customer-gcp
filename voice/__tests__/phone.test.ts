import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { createHmac } from 'node:crypto';
import { createDownsampler, createUpsampler, mulawToPcm16, pcm16ToMulaw } from '../src/phone-audio.js';
import { PhoneSession, verifyPhoneTicket } from '../src/phone.js';
import type { LiveEvent, LiveProvider, LiveSetup } from '../src/provider.js';

describe('phone audio', () => {
  it('mu-law round trips within its quantisation error', () => {
    const samples = Int16Array.from([0, 100, -100, 1000, -1000, 12000, -12000, 32000, -32000]);
    const back = mulawToPcm16(pcm16ToMulaw(samples));
    samples.forEach((s, i) => expect(Math.abs(back[i] - s)).toBeLessThanOrEqual(Math.max(16, Math.abs(s) * 0.04)));
  });

  it('8 kHz becomes 16 kHz and 24 kHz becomes 8 kHz, keeping a tone\'s level across chunks', () => {
    expect(createUpsampler()(new Int16Array(160)).length).toBe(320);
    const down = createDownsampler();
    const tone = Int16Array.from({ length: 2400 }, (_, n) => Math.round(10000 * Math.sin((2 * Math.PI * 1000 * n) / 24000)));
    const out = [down(tone.subarray(0, 1000)), down(tone.subarray(1000, 1001)), down(tone.subarray(1001))];
    expect(out.reduce((sum, c) => sum + c.length, 0)).toBe(800);
    const peak = Math.max(...out.flatMap((c) => [...c]).slice(100));
    expect(peak).toBeGreaterThan(9000);
    expect(peak).toBeLessThan(11000);
  });

  it('filters a tone above the phone band instead of aliasing it', () => {
    const tone = Int16Array.from({ length: 2400 }, (_, n) => Math.round(10000 * Math.sin((2 * Math.PI * 7000 * n) / 24000)));
    const peak = Math.max(...[...createDownsampler()(tone)].slice(100).map(Math.abs));
    expect(peak).toBeLessThan(1500);
  });
});

const sign = (payload: object, secret = 's1') => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
};

describe('phone stream tickets', () => {
  it('are single use, signed and short lived', () => {
    const t = sign({ k: 'phone', call: 'c1', nonce: 'n-unique-1', exp: Date.now() + 30_000 });
    expect(verifyPhoneTicket(t, 'other')).toBeNull();
    expect(verifyPhoneTicket(t, 's1')).toEqual({ call: 'c1' });
    expect(verifyPhoneTicket(t, 's1')).toBeNull(); // replay
    expect(verifyPhoneTicket(sign({ k: 'phone', call: 'c1', nonce: 'n2', exp: Date.now() - 1 }), 's1')).toBeNull();
    // A browser voice ticket is not a phone ticket.
    expect(verifyPhoneTicket(sign({ u: 'u1', f: 'f1', nonce: 'n3', exp: Date.now() + 30_000 }), 's1')).toBeNull();
  });
});

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: any[] = [];
  closed = false;
  send(d: string) { this.sent.push(JSON.parse(d)); }
  close() { this.closed = true; this.readyState = 3; }
}

class FakeProvider implements LiveProvider {
  readonly name = 'fake';
  emit: (e: LiveEvent) => void = () => {};
  setup?: LiveSetup;
  audio = 0;
  texts: string[] = [];
  results: any[] = [];
  async connect(setup: LiveSetup, onEvent: (e: LiveEvent) => void) { this.setup = setup; this.emit = onEvent; }
  sendAudio() { this.audio++; }
  sendImage() {}
  sendText(t: string) { this.texts.push(t); }
  sendContext() {}
  sendToolResults(r: any[]) { this.results.push(...r); }
  close() {}
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('a phone call', () => {
  it('greets, relays audio both ways, runs tools in the app and reports cost on hang up', async () => {
    const plivo = new FakeSocket();
    const provider = new FakeProvider();
    const calls: any[] = [];
    const app = async (body: any) => {
      calls.push(body);
      if (body.action === 'start') return { name: 'Maya Chen', role: 'partner', firm: 'Hale', country: 'US', trusted: false, maxMs: 600_000, callback: null };
      if (body.action === 'tool') return { status: 'locked', message: 'PIN first.' };
      return { ok: true };
    };
    const lines: string[] = [];
    const s = new PhoneSession(plivo as any, 'call-1', () => provider, app, (l) => lines.push(l));
    await s.start();
    expect(provider.setup!.tools.map((t) => t.name)).toContain('unlock');

    provider.emit({ type: 'ready' });
    expect(provider.texts[0]).toMatch(/phone PIN/);

    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'start', start: { streamId: 'st1' } })), false);
    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'media', media: { payload: Buffer.alloc(160, 0xff).toString('base64') } })), false);
    expect(provider.audio).toBe(1);

    provider.emit({ type: 'audio', pcm24k: Buffer.alloc(960) });
    expect(plivo.sent.at(-1).event).toBe('playAudio');
    provider.emit({ type: 'interrupted' });
    expect(plivo.sent.at(-1)).toEqual({ event: 'clearAudio', streamId: 'st1' });

    provider.emit({ type: 'tool_call', calls: [{ id: 't1', name: 'get_status', args: {} }] });
    await tick();
    expect(provider.results[0]).toMatchObject({ id: 't1', response: { status: 'locked' } });

    provider.emit({ type: 'usage', usage: { promptTokens: 1000, responseTokens: 1000, totalTokens: 2000 } });
    provider.emit({ type: 'turn_complete' });
    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'stop' })), false);
    await tick();
    const ended = calls.find((c) => c.action === 'ended');
    expect(ended.modelUsd).toBeCloseTo(0.015, 6);
    // The caller hung up: no carrier hang up needed.
    expect(calls.some((c) => c.action === 'hangup')).toBe(false);
    // Logs carry counts, never content.
    expect(lines.join('\n')).not.toMatch(/PIN first|Maya/);
  });

  it('end_call waits for the goodbye to play, then hangs up at the carrier', async () => {
    const plivo = new FakeSocket();
    const provider = new FakeProvider();
    const calls: any[] = [];
    const app = async (body: any) => { calls.push(body); return body.action === 'start' ? { name: 'M', role: 'partner', firm: 'H', country: 'US', trusted: true, maxMs: 600_000, callback: null } : { ok: true }; };
    const s = new PhoneSession(plivo as any, 'call-2', () => provider, app, () => {});
    await s.start();
    provider.emit({ type: 'ready' });
    provider.emit({ type: 'tool_call', calls: [{ id: 't1', name: 'end_call', args: {} }] });
    await tick();
    expect(provider.results[0].response.status).toBe('ok');
    // Caller audio is no longer forwarded while ending.
    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'media', media: { payload: Buffer.alloc(160).toString('base64') } })), false);
    expect(provider.audio).toBe(0);
    provider.emit({ type: 'turn_complete' });
    await new Promise((r) => setTimeout(r, 800));
    expect(calls.some((c) => c.action === 'hangup')).toBe(true);
    expect(plivo.closed).toBe(true);
  });
});

describe('a locked inbound call', () => {
  it('greets without a name, then learns who is calling and what Nyaya Setu remembers only on unlock', async () => {
    const plivo = new FakeSocket();
    const providers: FakeProvider[] = [];
    const app = async (body: any) => {
      if (body.action === 'start') return { name: '', role: '', firm: '', country: 'US', trusted: false, maxMs: 600_000, callback: null, memory: '' };
      if (body.action === 'tool' && body.name === 'unlock') return { status: 'unlocked', message: 'PIN accepted.', caller: { name: 'Maya Chen', role: 'partner', firm: 'Hale', memory: 'Asked about the Acme consents' } };
      return { ok: true };
    };
    const s = new PhoneSession(plivo as any, 'call-5', () => { const p = new FakeProvider(); providers.push(p); return p; }, app, () => {});
    await s.start();
    providers[0].emit({ type: 'ready' });
    expect(providers[0].texts[0]).toMatch(/phone PIN/);
    expect(providers[0].texts[0]).not.toMatch(/Maya/);
    expect(providers[0].setup!.systemInstruction).not.toMatch(/Maya|Hale|Acme/);
    providers[0].emit({ type: 'tool_call', calls: [{ id: 'u1', name: 'unlock', args: { pin: '482193' } }] });
    await tick();
    expect(providers[0].results[0].response).toEqual({ status: 'unlocked', message: 'PIN accepted.' });
    // A reconnect after the PIN keeps who is calling and the memory.
    providers[0].emit({ type: 'go_away', timeLeftMs: 0 });
    await tick();
    expect(providers[1].setup!.systemInstruction).toMatch(/Maya Chen/);
    expect(providers[1].setup!.systemInstruction).toMatch(/Acme consents/);
    s.end('test', false);
  });

  it('a bad frame (stream error) ends the call instead of crashing the gateway', async () => {
    const plivo = new FakeSocket();
    const calls: any[] = [];
    const app = async (body: any) => { calls.push(body); return body.action === 'start' ? { name: '', role: '', firm: '', country: 'US', trusted: false, maxMs: 600_000, callback: null } : { ok: true }; };
    const s = new PhoneSession(plivo as any, 'call-6', () => new FakeProvider(), app, () => {});
    await s.start();
    expect(() => plivo.emit('error', new Error('Invalid WebSocket frame'))).not.toThrow();
    await tick();
    expect(plivo.closed).toBe(true);
    expect(calls.find((c) => c.action === 'ended')?.reason).toBe('stream_error');
  });
});

describe('Nyaya Setu answering on a call', () => {
  function call(memory = '') {
    const plivo = new FakeSocket();
    const provider = new FakeProvider();
    const calls: any[] = [];
    let answer!: (v: any) => void;
    const app = async (body: any) => {
      calls.push(body);
      if (body.action === 'start') return { name: 'Maya Chen', role: 'partner', firm: 'Hale', country: 'US', trusted: true, maxMs: 600_000, callback: null, memory };
      if (body.action === 'tool' && body.name === 'ask_lisa') return new Promise((r) => { answer = r; });
      return { ok: true, callback: true };
    };
    const s = new PhoneSession(plivo as any, 'call-9', () => provider, app, () => {});
    return { plivo, provider, calls, s, answer: (v: any) => answer(v) };
  }

  it('says Nyaya Setu has started at once, then relays its answer even after the caller talked over the wait', async () => {
    const c = call();
    await c.s.start();
    c.provider.emit({ type: 'ready' });
    c.provider.emit({ type: 'turn_complete' });
    c.provider.emit({ type: 'tool_call', calls: [{ id: 't1', name: 'ask_lisa', args: { matter: 'Ticket', question: 'Where are we on the ticket?' } }] });
    await tick();
    expect(c.provider.results[0]).toMatchObject({ id: 't1', name: 'ask_lisa', response: { status: 'ok' } });
    expect(c.provider.results[0].response.message).toMatch(/has started/);
    // The caller says "hello?" and the model cancels the call: the answer still arrives.
    c.provider.emit({ type: 'input_transcript', text: 'hello?' });
    c.provider.emit({ type: 'tool_cancel', ids: ['t1'] });
    c.answer({ status: 'ok', message: 'The hearing is on 3 November; the fine is $333 (Notice, p.1).' });
    await tick();
    expect(c.provider.texts.at(-1)).toContain('The hearing is on 3 November');
    c.plivo.emit('message', Buffer.from(JSON.stringify({ event: 'stop' })), false);
    await tick();
    const ended = c.calls.find((x) => x.action === 'ended');
    expect(ended.asks).toMatchObject([{ question: 'Where are we on the ticket?', status: 'delivered' }]);
    expect(ended.turns).toContainEqual({ role: 'user', text: 'hello?' });
  });

  it('starts with what Nyaya Setu remembers from earlier calls', async () => {
    const c = call('Phone call, 3 hours ago:\n- Asked Nyaya Setu: "status of the ticket": NOT ANSWERED YET');
    await c.s.start();
    expect(c.provider.setup!.systemInstruction).toContain('status of the ticket');
  });

  it('calls back with the answer when the caller hung up before it was ready', async () => {
    const c = call();
    await c.s.start();
    c.provider.emit({ type: 'ready' });
    c.provider.emit({ type: 'tool_call', calls: [{ id: 't1', name: 'ask_lisa', args: { question: 'Summarise the ticket' } }] });
    await tick();
    c.plivo.emit('message', Buffer.from(JSON.stringify({ event: 'stop' })), false);
    await tick();
    c.answer({ status: 'ok', message: 'Two tickets, $333 in total.' });
    await tick();
    expect(c.calls.find((x) => x.action === 'late_answer')).toMatchObject({ call: 'call-9', question: 'Summarise the ticket', answer: 'Two tickets, $333 in total.', failed: false });
  });
});
