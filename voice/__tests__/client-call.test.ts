import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { PhoneSession } from '../src/phone.js';
import { CallRecorder } from '../src/call-recorder.js';
import type { LiveEvent, LiveProvider, LiveSetup } from '../src/provider.js';

// A call Nyaya Setu placed to a client: its own persona, tools and language, and the
// audio is recorded and uploaded before the end is reported. A fake Live provider
// and a fake Plivo socket; nothing leaves the process.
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
  texts: string[] = [];
  results: any[] = [];
  async connect(setup: LiveSetup, onEvent: (e: LiveEvent) => void) { this.setup = setup; this.emit = onEvent; }
  sendAudio() {}
  sendImage() {}
  sendText(t: string) { this.texts.push(t); }
  sendContext() {}
  sendToolResults(r: any[]) { this.results.push(...r); }
  close() {}
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const client = {
  client: 'Lakshmi Devi', advocate: 'Advocate Reddy', firm: 'Reddy and Associates', matter: 'Devi v. State (a writ matter)', language: 'te',
  gaps: [{ id: 'g1', question: 'On what date did the officer give the order?', why: 'Limitation.' }], now: '2026-10-20 10:30', zone: 'Asia/Kolkata', record: true,
};
const media = (bytes: number, value = 0x7f) => Buffer.from(JSON.stringify({ event: 'media', media: { payload: Buffer.alloc(bytes, value).toString('base64') } }));

describe('a call to a client', () => {
  it('uses the client persona and tools, follows the client language, records and uploads before reporting the end', async () => {
    const plivo = new FakeSocket();
    const provider = new FakeProvider();
    const order: string[] = [];
    const calls: any[] = [];
    let uploaded: Buffer | null = null;
    const app = async (body: any) => {
      calls.push(body);
      order.push(body.action);
      if (body.action === 'start') return { kind: 'client', name: '', role: '', firm: 'Reddy and Associates', country: 'IN', trusted: true, maxMs: 600_000, callback: null, memory: '', client };
      if (body.action === 'tool') return { status: 'ok', message: 'Saved. That was the last question.' };
      return { ok: true };
    };
    const upload = async (call: string, wav: Buffer) => { order.push(`upload:${call}`); uploaded = wav; };
    const lines: string[] = [];
    const s = new PhoneSession(plivo as any, 'cc-1', () => provider, app, (l) => lines.push(l), upload);
    await s.start();

    const setup = provider.setup!;
    expect(setup.tools.map((t) => t.name)).toEqual(['record_answer', 'reschedule_call', 'end_call']);
    expect(setup.systemInstruction).toContain("Namaste, this is Nyaya Setu, the automated assistant from Advocate Reddy's office.");
    expect(setup.systemInstruction).not.toMatch(/This call is recorded/);
    expect(setup.systemInstruction).toContain('Never claim to be a person');
    expect(setup.systemInstruction).not.toMatch(/phone PIN|ask_lisa|unlock/);
    expect(setup.languageHints[0]).toBe('te-IN');
    expect(setup.languageCode).toBeUndefined();

    provider.emit({ type: 'ready' });
    expect(provider.texts[0]).toMatch(/Someone just picked up/);
    expect(provider.texts[0]).not.toMatch(/This call is recorded/);
    expect(provider.texts[0]).toMatch(/whether you are speaking with Lakshmi Devi/);
    expect(provider.texts[0]).toMatch(/in Telugu/);

    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'start', start: { streamId: 'st1' } })), false);
    plivo.emit('message', media(8000), false); // one second of the client
    provider.emit({ type: 'audio', pcm24k: Buffer.alloc(4800) }); // 0.1 s of Nyaya Setu
    provider.emit({ type: 'input_transcript', text: 'Avunu' });
    provider.emit({ type: 'output_transcript', text: 'Thank you.' });
    provider.emit({ type: 'tool_call', calls: [{ id: 't1', name: 'record_answer', args: { gap_id: 'g1', answer: '12 September 2026', quote: '12 September' } }] });
    await tick();
    expect(provider.results[0]).toMatchObject({ id: 't1', name: 'record_answer', response: { status: 'ok' } });
    expect(calls.find((c) => c.action === 'tool')).toMatchObject({ name: 'record_answer', args: { gap_id: 'g1' } });

    provider.emit({ type: 'turn_complete' });
    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'stop' })), false);
    await tick(20);
    expect(order).toEqual(['start', 'tool', 'upload:cc-1', 'ended']);
    expect(uploaded!.subarray(0, 4).toString()).toBe('RIFF');
    expect(uploaded!.readUInt32LE(24)).toBe(8000);
    // One second of the client, then Nyaya Setu's tenth of a second after it.
    expect((uploaded!.length - 44) / 2).toBeGreaterThan(8000);
    expect((uploaded!.length - 44) / 2).toBeLessThanOrEqual(8800);
    const ended = calls.find((c) => c.action === 'ended');
    expect(ended.turns).toEqual([{ role: 'user', text: 'Avunu' }, { role: 'model', text: 'Thank you.' }]);
    // Logs carry counts and durations, never what was said.
    expect(lines.join('\n')).not.toMatch(/Avunu|September|Lakshmi/);
    expect(lines.join('\n')).toMatch(/cc-1 client start/);
  });

  it('reports the end even when the upload fails', async () => {
    const plivo = new FakeSocket();
    const provider = new FakeProvider();
    const calls: any[] = [];
    const app = async (body: any) => { calls.push(body); return body.action === 'start' ? { kind: 'client', country: 'IN', trusted: true, maxMs: 600_000, callback: null, name: '', role: '', firm: 'F', client } : { ok: true }; };
    const s = new PhoneSession(plivo as any, 'cc-2', () => provider, app, () => {}, async () => { throw new Error('app 500'); });
    await s.start();
    plivo.emit('message', media(800), false);
    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'stop' })), false);
    await tick(20);
    expect(calls.some((c) => c.action === 'ended')).toBe(true);
  });

  it('never records a lawyer phone-line call', async () => {
    const plivo = new FakeSocket();
    const provider = new FakeProvider();
    let uploads = 0;
    const app = async (body: any) => (body.action === 'start' ? { name: 'Maya', role: 'partner', firm: 'Hale', country: 'US', trusted: true, maxMs: 600_000, callback: null } : { ok: true });
    const s = new PhoneSession(plivo as any, 'call-3', () => provider, app, () => {}, async () => { uploads++; });
    await s.start();
    expect(provider.setup!.tools.map((t) => t.name)).toContain('unlock');
    plivo.emit('message', media(800), false);
    plivo.emit('message', Buffer.from(JSON.stringify({ event: 'stop' })), false);
    await tick(20);
    expect(uploads).toBe(0);
  });
});

describe('the call recording', () => {
  it("places Nyaya Setu's audio after what is already queued and cuts what barge-in dropped", () => {
    const r = new CallRecorder(60_000);
    expect(r.wav()).toBeNull();
    r.heard(new Int16Array(800).fill(100)); // 0.1 s of the client
    r.spoke(new Int16Array(1600).fill(1000)); // 0.2 s of Nyaya Setu, queued from 0.1 s
    r.heard(new Int16Array(800).fill(0)); // the client is quiet for 0.1 s
    r.cleared(); // barge-in at 0.2 s: the last 0.1 s of Nyaya Setu never played
    const wav = r.wav()!;
    const at = (i: number) => wav.readInt16LE(44 + i * 2);
    expect(r.seconds).toBeCloseTo(0.2, 5);
    expect(wav.length).toBe(44 + 1600 * 2);
    expect(at(10)).toBe(100); // client only
    expect(at(900)).toBe(1000); // Nyaya Setu, heard
    // Nyaya Setu's next words start at the live position, not where the dropped audio ended.
    r.spoke(new Int16Array(10).fill(500));
    expect(r.wav()!.readInt16LE(44 + 1600 * 2)).toBe(500);
  });

  it('mixes the two tracks and stops at the limit', () => {
    const r = new CallRecorder(1000); // one second
    r.heard(new Int16Array(4000).fill(30000));
    r.spoke(new Int16Array(4000).fill(30000));
    r.heard(new Int16Array(8000).fill(1));
    const wav = r.wav()!;
    expect(wav.readInt16LE(44)).toBe(30000); // Nyaya Setu starts after the client's 0.5 s
    expect(wav.readInt16LE(44 + 5000 * 2)).toBe(30001);
    expect(wav.length).toBe(44 + 8000 * 2);
  });
});
