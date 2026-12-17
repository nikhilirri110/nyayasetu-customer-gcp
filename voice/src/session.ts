// One Nyaya Setu pet conversation: browser socket <-> LiveProvider.
//
// Browser -> gateway: binary = mic PCM16 16 kHz mono; JSON
//   {type:'tool_result', id, name, response} | {type:'note', text} | {type:'text', text}
//   {type:'image', data (base64 jpeg)} | {type:'context', text} (silent screen state)
//   {type:'history', text} (recap of the previous conversation, silent) | {type:'end'}
// Gateway -> browser: binary = speech PCM16 24 kHz mono; JSON
//   {type:'ready'} | {type:'transcript', role, text} | {type:'interrupted'} | {type:'turn_complete'}
//   {type:'tool_call', id, name, args} | {type:'tool_cancel', ids} | {type:'reconnecting'}
//   {type:'mode', mode: voice|text} | {type:'ended', reason} | {type:'error', message}
//
// Privacy: nothing said, heard or returned by a tool is logged. The only log
// lines are session start/end with durations and token counts, and tool names
// with their outcome and timing.
import type WebSocket from 'ws';
import { config } from './config.js';
import type { LiveProvider, LiveSetup, Usage } from './provider.js';
import type { Ticket } from './ticket.js';
import { VOICE_LANGUAGES, VOICE_TOOLS, autoHints, siteNow, voiceInstruction, type VoiceLanguage } from '../../lib/os/voice-tools.js';
import { MAX_NUDGES, NUDGE_EVERY_MS, answerNote, duplicateResult, failedNote, progressNote, sameQuestion, startedResult, stillWorkingTurn, type AskJob } from './asks.js';
import { appClient, type AppCall } from './phone.js';

type Turn = { role: 'user' | 'model'; text: string };
type Ask = { question: string; matter?: string; status: 'pending' | 'answered' | 'delivered' | 'failed'; answer?: string; at: string };

export function clipResult(response: unknown, max: number): Record<string, unknown> {
  const r = (response && typeof response === 'object' ? response : { message: String(response ?? '') }) as Record<string, unknown>;
  const message = String(r.message ?? '').trim();
  // No answer is an error, never an empty success the voice model could fill in.
  if (r.status === 'error' || !message) {
    return { status: 'error', retryable: !!r.retryable, message: (message || 'No answer came back. Tell the lawyer you could not get the answer and offer to try again. Do not guess.').slice(0, max) };
  }
  return { status: 'ok', retryable: false, message: message.slice(0, max) };
}

export class VoiceSession {
  private provider: LiveProvider | null = null;
  private turns: Turn[] = [];
  private partial: Turn | null = null;
  private pending = new Map<string, { name: string; timer: NodeJS.Timeout; at: number }>();
  private usage: Usage = { promptTokens: 0, responseTokens: 0, totalTokens: 0 };
  private turnUsage: Usage | null = null;
  private started = Date.now();
  private lastActivity = Date.now();
  private timers: NodeJS.Timeout[] = [];
  private closed = false;
  private reconnects = 0;
  /** Reply in the mode the lawyer used last: speech gets speech, typing gets text. */
  private replyMode: 'voice' | 'text' = 'voice';
  /** True while Nyaya Setu is producing a turn; screen context waits so it cannot cut it off. */
  private generating = false;
  private heldContext: string | null = null;
  private lastContext = '';
  /** Recap of the lawyer's previous conversation, kept through reconnects. */
  private history = '';
  /** Loop breaker: tool calls since the lawyer last spoke or typed, by name and arguments. */
  private sinceLawyer = new Map<string, number>();
  private callsSinceLawyer = 0;
  /** Notes that arrived while a tool call was open (sending them then makes the model drop the call). */
  private heldNotes: string[] = [];
  /** Nyaya Setu's answers in the background (asks.ts), keyed by the tool call id the browser answers. */
  private jobs = new Map<string, AskJob & { backstop: NodeJS.Timeout }>();
  private asks: Ask[] = [];
  private journal: Turn[] = [];
  private lastHeardAt = 0;
  /** What Nyaya Setu remembers from earlier conversations and the firm, loaded at start. */
  private memory = '';

  constructor(
    private browser: WebSocket,
    private ticket: Ticket,
    private makeProvider: () => LiveProvider,
    private log: (line: string) => void = (l) => console.log(l),
    private app: AppCall | null = appClient(undefined, undefined, '/api/os/voice/gateway'),
  ) {}

  private language(): VoiceLanguage {
    return (this.ticket.lang in VOICE_LANGUAGES ? this.ticket.lang : 'auto') as VoiceLanguage;
  }

  private setup(recap?: Turn[]): LiveSetup {
    const lang = VOICE_LANGUAGES[this.language()];
    return {
      systemInstruction: voiceInstruction({
        name: this.ticket.n, role: this.ticket.r, firm: this.ticket.fn,
        today: new Date().toISOString().slice(0, 10), page: this.ticket.page || 'Today', language: this.language(), country: this.ticket.c === 'IN' ? 'IN' : 'US',
        memory: this.memory, now: siteNow(this.ticket.c === 'IN' ? 'IN' : 'US'),
      }),
      tools: VOICE_TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters as Record<string, unknown> })),
      voice: config.voiceName,
      languageCode: lang.code,
      languageHints: this.language() === 'auto' ? autoHints(this.ticket.c === 'IN' ? 'IN' : 'US') : [...lang.hints],
      triggerTokens: config.triggerTokens,
      targetTokens: config.targetTokens,
      recap,
    };
  }

  private send(obj: unknown) {
    if (this.browser.readyState === 1) this.browser.send(JSON.stringify(obj));
  }

  async start() {
    this.log(`[voice] session start user=${this.ticket.u} lang=${this.ticket.lang}`);
    this.timers.push(setTimeout(() => this.end('time_limit'), config.maxSessionMs));
    // Nyaya Setu working in the background counts as activity: the session waits for it.
    this.timers.push(setInterval(() => { if (!this.pending.size && !this.jobs.size && Date.now() - this.lastActivity > config.idleMs) this.end('idle'); }, 5000));
    this.browser.on('message', (data, isBinary) => this.fromBrowser(data as Buffer, isBinary));
    this.browser.on('close', () => this.end('browser_closed'));
    // A malformed or oversized frame emits 'error': end this session, never the process.
    this.browser.on('error', (e) => { this.log(`[voice] socket error: ${String(e?.message || e).slice(0, 120)}`); this.end('socket_error'); });
    await this.loadMemory();
    await this.open();
  }

  private async open(recap?: Turn[]) {
    const p = this.makeProvider();
    this.provider = p;
    try {
      await p.connect(this.setup(recap), (e) => {
        if (p !== this.provider) return; // an old session after a reconnect
        switch (e.type) {
          case 'ready': this.send({ type: 'ready' }); break;
          case 'audio': this.generating = true; if (this.replyMode === 'voice' && this.browser.readyState === 1) this.browser.send(e.pcm24k, { binary: true }); break;
          case 'input_transcript': this.lastActivity = Date.now(); this.lastHeardAt = Date.now(); this.lawyerSpoke(); this.setMode('voice'); this.addText('user', e.text); this.send({ type: 'transcript', role: 'user', text: e.text }); break;
          case 'output_transcript': this.generating = true; this.addText('model', e.text); this.send({ type: 'transcript', role: 'lisa', text: e.text }); break;
          case 'interrupted': this.generating = false; this.flushContext(); this.flushNotes(); this.send({ type: 'interrupted' }); break;
          case 'turn_complete': this.generating = false; this.flushContext(); this.countUsage(); this.flushTurn(); this.send({ type: 'turn_complete' }); this.flushNotes(); break;
          case 'tool_call':
            this.lastActivity = Date.now();
            for (const c of e.calls) {
              const loop = this.loopCheck(c.name, c.args);
              if (loop) {
                // Answered here, never run: the model was repeating itself instead of talking to the lawyer.
                this.log(`[voice] tool call refused (loop) ${c.name} user=${this.ticket.u}`);
                this.provider?.sendToolResults([{ id: c.id, name: c.name, response: { status: 'error', retryable: false, message: loop } }]);
                continue;
              }
              if (c.name === 'ask_lisa') { this.startAsk(c.id, c.args); continue; }
              // ask_lisa runs Nyaya Setu's full answer path with the accuracy check (one to four minutes). The app
              // answers first (330 s); this is the backstop. A late answer still lands in the Nyaya Setu tab, so never retry it.
              const slow = c.name === 'ask_lisa';
              const timer = setTimeout(() => this.toolResult(c.id, c.name, slow
                ? { status: 'error', retryable: false, message: "Nyaya Setu is still working on this answer. It will appear in the matter's Nyaya Setu tab when it is ready. Tell the lawyer that, offer to open the Nyaya Setu tab, and do not ask the same question again." }
                : { status: 'error', retryable: true, message: 'The app did not answer in time.' }), slow ? 345_000 : 90_000);
              this.pending.set(c.id, { name: c.name, timer, at: Date.now() });
              this.log(`[voice] tool call ${c.name} user=${this.ticket.u}`);
              this.send({ type: 'tool_call', id: c.id, name: c.name, args: c.args });
            }
            break;
          case 'tool_cancel':
            // Nyaya Setu's background jobs were answered already: a cancel must not stop its work in the browser.
            e.ids = e.ids.filter((id) => !this.jobs.has(id));
            if (!e.ids.length) break;
            for (const id of e.ids) {
              const p = this.pending.get(id);
              if (p) this.log(`[voice] tool cancelled by the model ${p.name} after=${Date.now() - p.at}ms`);
              clearTimeout(p?.timer); this.pending.delete(id);
            }
            this.send({ type: 'tool_cancel', ids: e.ids });
            this.flushContext();
            this.flushNotes();
            break;
          case 'go_away': void this.reconnect(); break;
          case 'usage': this.turnUsage = e.usage; break; // counted once per turn
          case 'error': this.send({ type: 'error', message: 'Voice service error' }); this.log(`[voice] provider error: ${e.message}`); break;
          case 'closed': if (!this.closed && e.code !== 1000) void this.reconnect(); break;
        }
      });
    } catch (err: any) {
      this.log(`[voice] connect failed: ${String(err?.message || err).slice(0, 200)}`);
      this.send({ type: 'error', message: 'Could not reach the voice service' });
      this.end('connect_failed');
    }
  }

  /** Sessions end about every 10 minutes (goAway). No resumption (ZDR): open a fresh one seeded with a short recap. */
  private async reconnect() {
    if (this.closed || this.reconnects >= 4) return this.end('reconnect_limit');
    this.reconnects++;
    this.flushTurn();
    const old = this.provider;
    this.provider = null;
    old?.close();
    this.send({ type: 'reconnecting' });
    // The new session never saw these calls: tell the browser they are gone (stops the waiting tone).
    if (this.pending.size) {
      const ids = [...this.pending.keys()];
      for (const p of this.pending.values()) clearTimeout(p.timer);
      this.pending.clear();
      this.send({ type: 'tool_cancel', ids });
    }
    const recap: Turn[] = this.turns.slice(-8).map((t) => ({ role: t.role, text: t.text.slice(0, 400) }));
    if (this.history) recap.unshift({ role: 'user', text: this.history });
    if (this.jobs.size) recap.push({ role: 'user', text: stillWorkingTurn([...this.jobs.values()]) });
    if (this.lastContext) recap.push({ role: 'user', text: this.lastContext });
    this.generating = false;
    this.sinceLawyer.clear();
    this.callsSinceLawyer = 0;
    await this.open(recap);
    this.flushNotes();
  }

  private lawyerSpoke() {
    this.sinceLawyer.clear();
    this.callsSinceLawyer = 0;
  }

  /** Why this call should not run (the model is looping), or null. */
  private loopCheck(name: string, args: Record<string, unknown>): string | null {
    const key = `${name} ${stableJson(args)}`;
    const n = (this.sinceLawyer.get(key) || 0) + 1;
    this.sinceLawyer.set(key, n);
    this.callsSinceLawyer++;
    if (n >= 3) return `You already called ${name} with these same arguments ${n - 1} times and have the result. Do not call it again. Tell the lawyer in one sentence where things stand and ask what they want next.`;
    if (this.callsSinceLawyer > 8) return 'Too many actions without the lawyer. Stop calling tools. Tell the lawyer in one sentence where things stand and wait for them.';
    return null;
  }

  /** Held notes go out when no tool call is open and Nyaya Setu is not mid-sentence; one at a time. */
  private flushNotes() {
    if (this.closed || this.pending.size || this.generating || !this.provider || !this.heldNotes.length) return;
    this.provider.sendText(this.heldNotes.shift()!);
  }

  private queueNote(text: string) {
    this.heldNotes.push(text);
    if (this.heldNotes.length > 6) this.heldNotes.shift();
    this.flushNotes();
  }

  private async loadMemory() {
    if (!this.app) return;
    try {
      const r = await this.app({ action: 'memory', user: this.ticket.u }, 4_000);
      this.memory = String(r?.memory || '').slice(0, 4_000);
    } catch (err: any) {
      this.log(`[voice] memory not loaded user=${this.ticket.u}: ${String(err?.message || err).slice(0, 100)}`);
    }
  }

  /** ask_lisa: tell the model at once, let the browser run it, deliver the answer as a note (asks.ts). */
  private startAsk(id: string, args: Record<string, unknown>) {
    const question = String(args.question || '').trim();
    const running = [...this.jobs.values()].find((j) => sameQuestion(j.question, question));
    if (!question || running) {
      this.provider?.sendToolResults([{ id, name: 'ask_lisa', response: running ? duplicateResult(running) : { status: 'error', message: 'What is the question? Ask the lawyer.' } }]);
      return;
    }
    const job = {
      id, question, matter: String(args.matter || ''), at: Date.now(), nudges: 0, timer: null as NodeJS.Timeout | null,
      // The browser runs it through the app (330 s cap); this is the backstop.
      backstop: setTimeout(() => this.finishAsk(id, { status: 'error', message: "It is taking longer than usual. The full answer will appear in the matter's Nyaya Setu tab." }), 345_000),
    };
    job.timer = setInterval(() => this.nudge(job), NUDGE_EVERY_MS);
    this.jobs.set(id, job);
    this.asks.push({ question, matter: job.matter || undefined, status: 'pending', at: new Date().toISOString() });
    this.provider?.sendToolResults([{ id, name: 'ask_lisa', response: startedResult(job) }]);
    this.log(`[voice] lisa asked in the background user=${this.ticket.u}`);
    this.send({ type: 'tool_call', id, name: 'ask_lisa', args });
  }

  private finishAsk(id: string, response: unknown) {
    const job = this.jobs.get(id);
    if (!job) return;
    clearTimeout(job.backstop);
    if (job.timer) clearInterval(job.timer);
    this.jobs.delete(id);
    const r = clipResult(response, config.maxToolChars);
    const ok = r.status !== 'error';
    this.log(`[voice] lisa answer ${ok ? 'ok' : 'error'} after=${Date.now() - job.at}ms user=${this.ticket.u}`);
    const ask = this.asks.find((a) => a.question === job.question && a.status === 'pending');
    if (ask) { ask.status = ok ? 'delivered' : 'failed'; ask.answer = ok ? String(r.message).slice(0, 4000) : undefined; }
    this.lastActivity = Date.now();
    this.queueNote(ok ? (job.callWhenReady ? answerNote(job, String(r.message), true) : answerNote(job, String(r.message))) : failedNote(job, String(r.message)));
  }

  /** A quiet wait gets a short "still reading" note so the lawyer is not left in silence. */
  private nudge(job: AskJob) {
    if (this.closed || !this.jobs.has(job.id) || job.nudges >= MAX_NUDGES) return;
    if (this.generating || this.pending.size || Date.now() - this.lastHeardAt < 6_000 || this.heldNotes.length) return;
    job.nudges++;
    this.queueNote(progressNote(job));
  }

  private countUsage() {
    if (!this.turnUsage) return;
    this.usage.promptTokens += this.turnUsage.promptTokens;
    this.usage.responseTokens += this.turnUsage.responseTokens;
    this.usage.totalTokens += this.turnUsage.totalTokens;
    this.turnUsage = null;
  }

  /** Send the latest held screen state (older ones are superseded). Never while a tool
   *  call is open: new content mid-call makes the model drop the call and its answer. */
  private flushContext() {
    if (this.pending.size || this.generating) return;
    const c = this.heldContext;
    this.heldContext = null;
    if (!c || c === this.lastContext) return;
    this.lastContext = c;
    this.provider?.sendContext(c);
  }

  private setMode(mode: 'voice' | 'text') {
    if (this.replyMode === mode) return;
    this.replyMode = mode;
    this.send({ type: 'mode', mode });
  }

  private addText(role: Turn['role'], text: string) {
    if (this.partial && this.partial.role !== role) this.flushTurn();
    this.partial = this.partial ? { role, text: this.partial.text + text } : { role, text };
  }

  private flushTurn() {
    if (this.partial?.text.trim()) {
      const t = { role: this.partial.role, text: this.partial.text.trim() };
      this.turns.push(t);
      this.journal.push(t);
      if (this.journal.length > 60) this.journal.splice(0, this.journal.length - 60);
    }
    this.partial = null;
    if (this.turns.length > 24) this.turns.splice(0, this.turns.length - 24);
  }

  private toolResult(id: string, name: string, response: unknown) {
    if (this.jobs.has(id)) return this.finishAsk(id, response);
    // The app phones them with the answer: the panel must not also read it out as if they were waiting.
    if (name === 'call_when_ready' && (response as any)?.status === 'ok') for (const j of this.jobs.values()) j.callWhenReady = true;
    const p = this.pending.get(id);
    if (!p) { this.log(`[voice] tool result dropped (call no longer open) ${name}`); return; }
    clearTimeout(p.timer);
    this.pending.delete(id);
    const r = response as any;
    this.log(`[voice] tool result ${p.name} status=${r?.status === 'error' ? 'error' : 'ok'} after=${Date.now() - p.at}ms`);
    this.provider?.sendToolResults([{ id, name: p.name || name, response: clipResult(response, config.maxToolChars) }]);
    this.flushNotes();
  }

  private fromBrowser(data: Buffer, isBinary: boolean) {
    if (this.closed) return;
    if (isBinary) {
      // Cap one frame at 1 s of audio (32 KB) to bound abuse.
      if (data.length > 0 && data.length <= 32_000) this.provider?.sendAudio(data);
      return;
    }
    let m: any;
    try { m = JSON.parse(data.toString()); } catch { return; }
    this.lastActivity = Date.now();
    switch (m?.type) {
      case 'tool_result': this.toolResult(String(m.id), String(m.name || ''), m.response); break;
      case 'note':
        if (typeof m.text === 'string') {
          this.heldNotes.push(`[Nyaya Setu note] ${m.text.slice(0, 1200)}`);
          if (this.heldNotes.length > 5) this.heldNotes.shift();
          this.flushNotes();
        }
        break;
      case 'text':
        if (typeof m.text === 'string') {
          this.lawyerSpoke();
          this.setMode('text');
          this.provider?.sendText(m.text.slice(0, 2000));
        }
        break;
      case 'image':
        if (typeof m.data === 'string' && m.data.length < 700_000) this.provider?.sendImage(Buffer.from(m.data, 'base64'));
        break;
      case 'context':
        if (typeof m.text === 'string' && m.text.trim()) {
          this.heldContext = `[screen] ${m.text.trim().slice(0, 800)}`;
          this.flushContext();
        }
        break;
      case 'history':
        // Once per session, before the conversation starts: silent, never answered on its own.
        if (typeof m.text === 'string' && m.text.trim() && !this.history) {
          this.history = `[earlier conversation] ${m.text.trim().slice(0, 2000)}`;
          this.provider?.sendContext(this.history);
        }
        break;
      case 'end': this.end('user_ended'); break;
    }
  }

  end(reason: string) {
    if (this.closed) return;
    this.closed = true;
    this.countUsage();
    this.flushTurn();
    for (const t of this.timers) { clearTimeout(t); clearInterval(t); }
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
    for (const j of this.jobs.values()) { clearTimeout(j.backstop); if (j.timer) clearInterval(j.timer); }
    this.jobs.clear();
    // Keep the conversation for next time: what was said, what was asked, what is still open.
    if (this.app && (this.journal.length || this.asks.length)) {
      void this.app({ action: 'journal', user: this.ticket.u, ref: `voice:${this.ticket.u}:${this.started}`, turns: this.journal.splice(0), asks: this.asks.map((a) => ({ ...a })) })
        .catch((err) => this.log(`[voice] conversation not kept user=${this.ticket.u}: ${String(err?.message || err).slice(0, 100)}`));
    }
    this.provider?.close();
    this.provider = null;
    this.send({ type: 'ended', reason });
    try { this.browser.close(1000, reason); } catch { /* ignore */ }
    const secs = Math.round((Date.now() - this.started) / 1000);
    this.log(`[voice] session end user=${this.ticket.u} reason=${reason} seconds=${secs} reconnects=${this.reconnects} tokens=${this.usage.totalTokens}`);
  }
}

/** JSON with sorted keys, so the same arguments in a different order count as the same call. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).filter((k) => (v as any)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as any)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
