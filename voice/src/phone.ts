// One phone call: Plivo's audio stream <-> the live voice model.
//
// Plivo -> gateway (JSON): {event:'start', start:{streamId,callId}} | {event:'media', media:{payload}} | {event:'stop'}
// Gateway -> Plivo (JSON): {event:'playAudio', media:{contentType:'audio/x-mulaw', sampleRate:8000, payload}}
//                          {event:'clearAudio', streamId} (barge-in: drop what is queued)
//
// The call's identity, PIN state and every tool run live in the app (POST
// /api/os/phone/gateway, signed with VOICE_SECRET); this side only moves audio,
// keeps time and ends the call cleanly.
//
// A call Nyaya Setu placed to a client for an advocate (start answers kind 'client')
// gets its own narrow persona and tools (lib/os/client-call-voice.ts), and its
// audio is recorded here and uploaded to the app, which keeps it with the call
// for the matter. Lawyer phone-line calls are never recorded.
//
// Privacy: nothing said, heard or returned by a tool is logged. Log lines carry
// the call id, durations, counts, cost and tool names with their status.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type WebSocket from 'ws';
import { config } from './config.js';
import type { LiveProvider, LiveSetup, Usage } from './provider.js';
import { createDownsampler, createUpsampler, mulawToPcm16, pcm16ToMulaw } from './phone-audio.js';
import { autoHints } from '../../lib/os/voice-tools.js';
import { LINE_NOTICE, PHONE_TOOLS, phoneInstruction } from '../../lib/os/phone-tools.js';
import { CLIENT_CALL_TOOLS, clientCallGreeting, clientCallHints, clientCallInstruction, type ClientCallContext } from '../../lib/os/client-call-voice.js';
import { CallRecorder } from './call-recorder.js';
import { MAX_NUDGES, NUDGE_EVERY_MS, answerNote, duplicateResult, failedNote, progressNote, sameQuestion, startedResult, stillWorkingTurn, type AskJob } from './asks.js';

// ── tickets: minted by the app's answer webhook, single use, 30 seconds ─────

const usedNonces = new Map<string, number>();

export function verifyPhoneTicket(raw: string, secret: string, now = Date.now()): { call: string } | null {
  const [body, sig] = String(raw || '').split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (t.k !== 'phone' || typeof t.call !== 'string' || !t.call || typeof t.exp !== 'number' || t.exp < now || typeof t.nonce !== 'string') return null;
    for (const [n, exp] of usedNonces) if (exp < now) usedNonces.delete(n);
    // A replayed stream URL finds its nonce already used.
    if (usedNonces.has(t.nonce)) return null;
    usedNonces.set(t.nonce, t.exp);
    return { call: t.call };
  } catch {
    return null;
  }
}

// ── the app ───────────────────────────────────────────────────────────────

export type AppCall = (body: Record<string, unknown>, timeoutMs?: number) => Promise<any>;

export function appClient(baseUrl = config.appUrl, secret = config.secret, path = '/api/os/phone/gateway'): AppCall {
  return async (body, timeoutMs = 20_000) => {
    const raw = JSON.stringify(body);
    const ts = String(Date.now());
    const sig = createHmac('sha256', secret).update(`${ts}.${raw}`).digest('base64url');
    const r = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gateway-ts': ts, 'x-gateway-sig': sig },
      body: raw,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`app ${r.status}: ${String((json as any)?.error || '').slice(0, 120)}`);
    return json;
  };
}

/** Uploads a client call's recording to the app, signed over the call id and the bytes. */
export type AudioUpload = (call: string, wav: Buffer) => Promise<void>;

export function audioClient(baseUrl = config.appUrl, secret = config.secret): AudioUpload {
  return async (call, wav) => {
    const ts = String(Date.now());
    const sig = createHmac('sha256', secret).update(`${ts}.${call}.`).update(wav).digest('base64url');
    const r = await fetch(`${baseUrl}/api/os/phone/gateway/audio`, {
      method: 'POST',
      headers: { 'content-type': 'audio/wav', 'x-gateway-ts': ts, 'x-gateway-sig': sig, 'x-call': call },
      body: new Uint8Array(wav),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`app ${r.status}`);
  };
}

/** USD for one turn's tokens (Live re-bills retained context every turn). */
export function turnCost(u: Usage): number {
  return (u.promptTokens * config.phoneInputUsdPerM + u.responseTokens * config.phoneOutputUsdPerM) / 1_000_000;
}

type StartInfo = {
  name: string; role: string; firm: string; country: 'US' | 'IN'; trusted: boolean; maxMs: number;
  callback: { reason: string; answer: string } | null;
  /** What Nyaya Setu remembers from earlier calls and the firm (lib/os/conversations.ts). */
  memory?: string;
  /** A call Nyaya Setu placed to a client for an advocate: its own persona, tools and recording. */
  kind?: 'lawyer' | 'client';
  client?: ClientCallContext;
};
type Ask = { question: string; matter?: string; status: 'pending' | 'answered' | 'delivered' | 'failed'; answer?: string; at: string };
type Turn = { role: 'user' | 'model'; text: string };

const NOTICE = {
  warn: `${LINE_NOTICE} about one minute is left on this call (the time limit or the firm's AI budget). Tell the caller briefly, then carry on.`,
  final: `${LINE_NOTICE} the call is ending now because its time is up. In one short sentence, say goodbye. Do not ask anything.`,
};

export class PhoneSession {
  private provider: LiveProvider | null = null;
  private info: StartInfo | null = null;
  private streamId = '';
  private up = createUpsampler();
  private down = createDownsampler();
  private started = Date.now();
  private usd = 0;
  private turnUsage: Usage | null = null;
  private heardBytes = 0;
  private spokenBytes = 0;
  private interruptions = 0;
  private reconnects = 0;
  private toolsRun = 0;
  /** When audio already sent to Plivo finishes playing, so a goodbye is not cut off. */
  private playUntil = 0;
  private ending: { spokeAt: number; needsSpeech: boolean; cap: NodeJS.Timeout } | null = null;
  private timers: NodeJS.Timeout[] = [];
  private closed = false;
  private greeted = false;
  private turns: Turn[] = [];
  private partial: Turn | null = null;
  private pending = new Set<string>();
  private repeats = new Map<string, number>();
  /** Nyaya Setu's answers in the background (asks.ts), by job id. */
  private jobs = new Map<string, AskJob>();
  /** What was asked on this call and what happened to it: saved with the call. */
  private asks: Ask[] = [];
  /** The whole call, for the record Nyaya Setu reads next time (turns above is only the recent part). */
  private journal: Turn[] = [];
  /** Notes waiting for the model to finish speaking. */
  private notes: string[] = [];
  private generating = false;
  private lastHeardAt = 0;
  private jobSeq = 0;
  /** Client calls only: the call audio, kept for the matter. */
  private recorder: CallRecorder | null = null;

  constructor(
    private plivo: WebSocket,
    private callId: string,
    private makeProvider: () => LiveProvider,
    private app: AppCall = appClient(),
    private log: (line: string) => void = (l) => console.log(l),
    private uploadAudio: AudioUpload = audioClient(),
  ) {}

  private get client(): ClientCallContext | null {
    return this.info?.kind === 'client' && this.info.client ? this.info.client : null;
  }

  async start() {
    this.plivo.on('message', (data, isBinary) => { if (!isBinary) this.fromPlivo(data.toString()); });
    this.plivo.on('close', () => this.end('stream_closed', false));
    // A malformed or oversized frame emits 'error': end this call, never the process.
    this.plivo.on('error', (e) => { this.log(`[phone] call ${this.callId} stream error: ${String(e?.message || e).slice(0, 120)}`); this.end('stream_error'); });
    try {
      this.info = await this.app({ action: 'start', call: this.callId }) as StartInfo;
    } catch (err: any) {
      this.log(`[phone] call ${this.callId} start refused: ${String(err?.message || err).slice(0, 120)}`);
      return this.end('start_refused');
    }
    const limit = Math.max(60_000, Math.min(this.info.maxMs, config.phoneMaxCallMs));
    if (this.client?.record) this.recorder = new CallRecorder(limit + 30_000);
    this.timers.push(setTimeout(() => this.notice(NOTICE.warn), limit - 60_000));
    this.timers.push(setTimeout(() => this.finish(NOTICE.final), limit));
    this.timers.push(setTimeout(() => this.end('hard_limit'), limit + 25_000));
    this.log(`[phone] call ${this.callId} ${this.client ? 'client' : this.info.trusted ? 'outbound' : 'inbound'} start limit=${Math.round(limit / 60_000)}min`);
    await this.open();
  }

  private setup(recap?: Turn[]): LiveSetup {
    const info = this.info!;
    const client = this.client;
    if (client) {
      return {
        systemInstruction: clientCallInstruction(client),
        tools: CLIENT_CALL_TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters as Record<string, unknown> })),
        voice: config.voiceName,
        // Follow the client: the language is detected, the known one is hinted first.
        languageCode: undefined,
        languageHints: clientCallHints(client.language, info.country),
        triggerTokens: config.phoneTriggerTokens,
        targetTokens: config.phoneTargetTokens,
        recap,
      };
    }
    return {
      systemInstruction: phoneInstruction({ name: info.name, role: info.role, firm: info.firm, today: new Date().toISOString().slice(0, 10), country: info.country, trusted: info.trusted, memory: info.memory }),
      tools: PHONE_TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters as Record<string, unknown> })),
      voice: config.voiceName,
      languageCode: undefined,
      languageHints: autoHints(info.country),
      // Phone turns are short; a small window keeps every turn cheap.
      triggerTokens: config.phoneTriggerTokens,
      targetTokens: config.phoneTargetTokens,
      recap,
    };
  }

  private greeting(): string {
    const info = this.info!;
    if (this.client) return clientCallGreeting(this.client);
    if (info.callback?.answer) {
      return `You are calling ${JSON.stringify(info.name)} back with Nyaya Setu's answer to ${JSON.stringify(info.callback.reason)}. They just answered. Say hello, say it is Nyaya Setu from Council G P T calling back with the answer, check they can talk privately, then relay this answer briefly and faithfully, keeping every number, date and qualification exactly: ${info.callback.answer}`;
    }
    if (info.trusted) {
      return `You are calling ${JSON.stringify(info.name)} because they asked you to${info.callback?.reason ? `, about: ${JSON.stringify(info.callback.reason)}` : ''}. They just answered. Say hello, say it is Nyaya Setu from Council G P T calling as they asked, check they can talk privately, then go straight into what the call is about. If what you remember holds answers they have not heard yet, give them now, briefly and faithfully. Then ask what else they need.`;
    }
    // Inbound: caller ID can be spoofed, so no name until the PIN is accepted.
    return 'The caller just connected. In one or two short sentences: say hello, say this is Nyaya Setu, the Council G P T assistant, and ask for their phone PIN so you can get started. Do not use a name yet.';
  }

  private async open(recap?: Turn[]) {
    const p = this.makeProvider();
    this.provider = p;
    try {
      await p.connect(this.setup(recap), (e) => {
        if (p !== this.provider || this.closed) return;
        switch (e.type) {
          case 'ready':
            if (!this.greeted) { this.greeted = true; p.sendText(this.greeting()); } else this.flushNotes();
            break;
          case 'audio': this.generating = true; this.play(e.pcm24k); break;
          case 'interrupted': this.generating = false; this.interruptions++; this.clear(); break;
          case 'input_transcript': this.lastHeardAt = Date.now(); this.addText('user', e.text); break;
          case 'output_transcript': this.generating = true; this.addText('model', e.text); break;
          case 'turn_complete': this.generating = false; this.turnDone(); this.flushNotes(); break;
          case 'tool_call': for (const c of e.calls) void this.tool(c.id, c.name, c.args); break;
          case 'tool_cancel': for (const id of e.ids) this.pending.delete(id); break;
          case 'usage': this.turnUsage = e.usage; break;
          case 'go_away': void this.reconnect(); break;
          case 'error': this.log(`[phone] call ${this.callId} provider error: ${e.message.slice(0, 120)}`); break;
          case 'closed': if (e.code !== 1000) void this.reconnect(); break;
        }
      });
    } catch (err: any) {
      this.log(`[phone] call ${this.callId} connect failed: ${String(err?.message || err).slice(0, 160)}`);
      this.end('connect_failed');
    }
  }

  /** Sessions end about every 10 minutes (goAway). No resumption (ZDR): reopen with a short recap. */
  private async reconnect() {
    if (this.closed) return;
    if (this.reconnects >= 4) return this.end('reconnect_limit');
    this.reconnects++;
    this.countUsage();
    this.flushTurn();
    const old = this.provider;
    this.provider = null;
    old?.close();
    this.clear();
    this.pending.clear();
    this.generating = false;
    const recap: Turn[] = this.turns.slice(-8).map((t) => ({ role: t.role, text: t.text.slice(0, 400) }));
    // Nyaya Setu's work outlives the session: the new one is told it is still on it.
    if (this.jobs.size) recap.push({ role: 'user', text: stillWorkingTurn([...this.jobs.values()]) });
    await this.open(recap);
  }

  private fromPlivo(raw: string) {
    if (this.closed || raw.length > 64_000) return;
    let m: any;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.event === 'start') this.streamId = String(m.start?.streamId ?? m.streamId ?? '');
    if (m.event === 'media' && typeof m.media?.payload === 'string') {
      const mulaw = Buffer.from(m.media.payload, 'base64');
      this.heardBytes += mulaw.length;
      // Recorded as heard on the line, goodbye included.
      this.recorder?.heard(mulawToPcm16(mulaw));
      // Once hanging up, the goodbye must not be talked over and cut short.
      if (this.ending || !this.provider) return;
      const pcm = this.up(mulawToPcm16(mulaw));
      this.provider.sendAudio(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
    }
    if (m.event === 'stop') this.end('caller_hung_up', false);
  }

  private play(pcm24k: Buffer) {
    if (this.plivo.readyState !== 1) return;
    const pcm = this.down(new Int16Array(pcm24k.buffer, pcm24k.byteOffset, pcm24k.length >> 1));
    if (!pcm.length) return;
    this.spokenBytes += pcm.length;
    this.recorder?.spoke(pcm);
    // The model sends faster than real time and Plivo queues it: 8 samples a millisecond.
    this.playUntil = Math.max(Date.now(), this.playUntil) + pcm.length / 8;
    this.plivo.send(JSON.stringify({ event: 'playAudio', media: { contentType: 'audio/x-mulaw', sampleRate: 8000, payload: Buffer.from(pcm16ToMulaw(pcm)).toString('base64') } }));
  }

  /** Barge-in: drop what Plivo has queued so the caller is not talked over. */
  private clear() {
    this.playUntil = Date.now();
    this.recorder?.cleared();
    if (this.streamId && this.plivo.readyState === 1) this.plivo.send(JSON.stringify({ event: 'clearAudio', streamId: this.streamId }));
  }

  private turnDone() {
    this.countUsage();
    this.flushTurn();
    // At least 1.5 s of new speech, so the tail of a turn already playing is not taken for the goodbye.
    if (this.ending && (!this.ending.needsSpeech || this.spokenBytes - this.ending.spokeAt > 12_000)) {
      const wait = Math.max(0, this.playUntil - Date.now()) + 700;
      this.timers.push(setTimeout(() => this.end('goodbye'), wait));
    }
  }

  private notice(text: string) {
    if (!this.closed && !this.ending) this.provider?.sendText(text);
  }

  /** Hang up after the last words have played. With text, the model says it first. */
  private finish(text?: string) {
    if (this.closed || this.ending) return;
    this.ending = { spokeAt: this.spokenBytes, needsSpeech: !!text, cap: setTimeout(() => this.end('ending_cap'), text ? 20_000 : 12_000) };
    if (text) this.provider?.sendText(text);
  }

  private async tool(id: string, name: string, args: Record<string, unknown>) {
    const p = this.provider;
    const key = `${name} ${JSON.stringify(args)}`;
    const n = (this.repeats.get(key) || 0) + 1;
    this.repeats.set(key, n);
    if (n >= 3 && name !== 'unlock') {
      p?.sendToolResults([{ id, name, response: { status: 'error', message: `You already called ${name} with these arguments. Use the result you have and talk to the caller.` } }]);
      return;
    }
    if (name === 'ask_lisa' && args.call_back_when_ready !== true) { this.startAsk(id, args, p); return; }
    if (name === 'end_call') {
      p?.sendToolResults([{ id, name, response: { status: 'ok', message: 'The call is ending. If you have not said goodbye, say a very short one now.' } }]);
      this.finish();
      return;
    }
    this.pending.add(id);
    const at = Date.now();
    // ask_lisa can take up to about five minutes when the caller holds.
    const timeout = name === 'ask_lisa' && args.call_back_when_ready !== true ? 340_000 : 90_000;
    let response: Record<string, unknown>;
    try {
      const r = await this.app({ action: 'tool', call: this.callId, name, args }, timeout);
      // Unlocked: who is calling and what Nyaya Setu remembers, kept for a reconnect's setup.
      if (name === 'unlock' && r?.caller && this.info) this.info = { ...this.info, name: String(r.caller.name || ''), role: String(r.caller.role || ''), firm: String(r.caller.firm || ''), memory: String(r.caller.memory || '') };
      response = { status: String(r?.status || 'error'), message: String(r?.message || 'No answer came back. Say you could not get it and offer to try again. Do not guess.').slice(0, config.maxToolChars) };
    } catch (err: any) {
      response = { status: 'error', message: name === 'ask_lisa' ? "Nyaya Setu is still working on this answer. It will be in the matter's Nyaya Setu tab. Offer to call the lawyer back instead of asking again." : 'That did not work just now. Offer to try again.' };
    }
    this.toolsRun++;
    this.log(`[phone] call ${this.callId} tool ${name} ${response.status} ${Date.now() - at}ms`);
    if (!this.pending.delete(id) || p !== this.provider || this.closed) return;
    p?.sendToolResults([{ id, name, response }]);
  }

  /** ask_lisa: answer the model at once, run Nyaya Setu's answer in the background (asks.ts). */
  private startAsk(id: string, args: Record<string, unknown>, p: LiveProvider | null) {
    const question = String(args.question || '').trim();
    if (!question) { p?.sendToolResults([{ id, name: 'ask_lisa', response: { status: 'error', message: 'What is the question? Ask the caller.' } }]); return; }
    const running = [...this.jobs.values()].find((j) => sameQuestion(j.question, question));
    if (running) { p?.sendToolResults([{ id, name: 'ask_lisa', response: duplicateResult(running) }]); return; }
    const job: AskJob = { id: `ask${++this.jobSeq}`, question, matter: String(args.matter || ''), at: Date.now(), nudges: 0, timer: null };
    job.timer = setInterval(() => this.nudge(job), NUDGE_EVERY_MS);
    this.jobs.set(job.id, job);
    this.asks.push({ question, matter: job.matter || undefined, status: 'pending', at: new Date().toISOString() });
    p?.sendToolResults([{ id, name: 'ask_lisa', response: startedResult(job) }]);
    void this.runAsk(job, args);
  }

  private async runAsk(job: AskJob, args: Record<string, unknown>) {
    let status = 'error';
    let message = '';
    try {
      const r = await this.app({ action: 'tool', call: this.callId, name: 'ask_lisa', args: { ...args, call_back_when_ready: false } }, 340_000);
      status = String(r?.status || 'error');
      message = String(r?.message || '');
    } catch (err: any) {
      message = /abort|timeout/i.test(String(err?.name || '') + String(err?.message || '')) ? "This one is taking longer than usual. The answer will be in the matter's Nyaya Setu tab." : 'It did not go through just now.';
    }
    if (job.timer) clearInterval(job.timer);
    this.jobs.delete(job.id);
    this.toolsRun++;
    const ok = status !== 'error' && !!message.trim();
    this.log(`[phone] call ${this.callId} lisa answer ${ok ? 'ok' : 'error'} ${Date.now() - job.at}ms${this.closed || this.ending ? ' after hang-up' : ''}`);
    const ask = this.asks.find((a) => a.question === job.question && a.status === 'pending');
    if (this.closed || this.ending) {
      // The caller hung up (or is saying goodbye) first: keep the answer and call them back with it.
      void this.app({ action: 'late_answer', call: this.callId, question: job.question, answer: ok ? message : '', matter: job.matter || undefined, failed: !ok })
        .then((r) => this.log(`[phone] call ${this.callId} late answer kept, call back ${r?.callback ? 'scheduled' : 'not scheduled'}`))
        .catch((err) => this.log(`[phone] call ${this.callId} late answer lost: ${String(err?.message || err).slice(0, 120)}`));
      return;
    }
    if (ask) { ask.status = ok ? 'delivered' : 'failed'; ask.answer = ok ? message.slice(0, 4000) : undefined; }
    this.queueNote(ok ? answerNote(job, message.slice(0, config.maxToolChars)) : failedNote(job, message || 'no answer came back.'));
  }

  /** A quiet wait gets a short "still reading" note so the caller is not left in silence. */
  private nudge(job: AskJob) {
    if (this.closed || this.ending || !this.jobs.has(job.id) || job.nudges >= MAX_NUDGES) return;
    // Not while Nyaya Setu is speaking or the caller just spoke: the next tick will do.
    if (this.generating || Date.now() - this.lastHeardAt < 6_000 || this.notes.length) return;
    job.nudges++;
    this.queueNote(progressNote(job));
  }

  private queueNote(text: string) {
    this.notes.push(text);
    if (this.notes.length > 6) this.notes.splice(0, this.notes.length - 6);
    this.flushNotes();
  }

  /** One note at a time, only when the model is quiet and no tool call is open (that would make it drop the call). */
  private flushNotes() {
    if (this.closed || this.ending || this.generating || this.pending.size || !this.provider || !this.notes.length) return;
    this.provider.sendText(this.notes.shift()!);
  }

  private countUsage() {
    if (!this.turnUsage) return;
    this.usd += turnCost(this.turnUsage);
    this.turnUsage = null;
  }

  private addText(role: Turn['role'], text: string) {
    if (this.partial && this.partial.role !== role) this.flushTurn();
    this.partial = this.partial ? { role, text: this.partial.text + text } : { role, text };
    if (role === 'user') this.repeats.clear();
  }

  private flushTurn() {
    if (this.partial?.text.trim()) {
      const t = { role: this.partial.role, text: this.partial.text.trim() };
      this.turns.push(t);
      this.journal.push(t);
      // A client call keeps its whole conversation: it becomes the matter's record of the call.
      const keep = this.client ? 150 : 60;
      if (this.journal.length > keep) this.journal.splice(0, this.journal.length - keep);
    }
    this.partial = null;
    if (this.turns.length > 16) this.turns.splice(0, this.turns.length - 16);
  }

  /** Release everything once. hangup=false when the caller or carrier already ended the call. */
  end(reason: string, hangup = true) {
    if (this.closed) return;
    this.closed = true;
    this.countUsage();
    this.flushTurn();
    for (const t of this.timers) clearTimeout(t);
    if (this.ending) clearTimeout(this.ending.cap);
    // Jobs keep running: an answer that arrives now becomes a call back (runAsk).
    for (const j of this.jobs.values()) if (j.timer) clearInterval(j.timer);
    this.provider?.close();
    this.provider = null;
    const journal = this.journal.splice(0);
    const asks = this.asks.map((a) => ({ ...a }));
    this.turns = [];
    this.notes = [];
    this.partial = null;
    try { this.plivo.close(1000, reason); } catch { /* ignore */ }
    const secs = Math.round((Date.now() - this.started) / 1000);
    this.log(`[phone] call ${this.callId} end reason=${reason} ${secs}s heard=${(this.heardBytes / 8000).toFixed(1)}s spoke=${(this.spokenBytes / 8000).toFixed(1)}s interruptions=${this.interruptions} tools=${this.toolsRun} reconnects=${this.reconnects} usd=${this.usd.toFixed(4)}`);
    // Closing our socket does not end the phone call (keepCallAlive): end it at the carrier.
    if (hangup) void this.app({ action: 'hangup', call: this.callId }).catch(() => {});
    const report = () => this.app({ action: 'ended', call: this.callId, modelUsd: Math.round(this.usd * 1e6) / 1e6, reason, turns: journal, asks }).catch((err) => this.log(`[phone] call ${this.callId} cost not recorded: ${String(err?.message || err).slice(0, 120)}`));
    // The recording goes first, so the matter's record of the call can point to it.
    const wav = this.recorder?.wav() || null;
    this.recorder = null;
    if (!wav) { void report(); return; }
    void this.uploadAudio(this.callId, wav)
      .then(() => this.log(`[phone] call ${this.callId} audio kept ${(wav.length / 16_000).toFixed(1)}s`))
      .catch((err) => this.log(`[phone] call ${this.callId} audio not kept: ${String(err?.message || err).slice(0, 120)}`))
      .finally(() => void report());
  }
}
