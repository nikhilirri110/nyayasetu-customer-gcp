'use client';
// Audio plumbing for the Nyaya Setu pet.
//   MicStream: microphone -> 16 kHz mono PCM16, 100 ms frames (Gemini Live input).
//   SpeechPlayer: 24 kHz PCM16 chunks -> gapless playback, flushed on barge-in;
//   a soft two-note tone while Nyaya Setu works, so silence never looks like a hang.
// Both expose a 0..1 level for the orb, read every animation frame.

const IN_RATE = 16_000;
const OUT_RATE = 24_000;
const FRAME = IN_RATE / 10; // 100 ms

const WORKLET = `class C extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('lisa-voice-capture',C)`;

export class MicStream {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private buf = new Float32Array(FRAME);
  private fill = 0;
  private carry = 0;
  level = 0;
  muted = false;

  async start(onFrame: (pcm16: ArrayBuffer) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ctx = new AudioContext();
    this.ctx = ctx;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, 'lisa-voice-capture');
    this.node = node;
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(node).connect(mute).connect(ctx.destination);
    const ratio = ctx.sampleRate / IN_RATE;
    node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
      const input = ev.data;
      let sum = 0, cnt = 0, pos = this.carry, energy = 0, n = 0;
      for (let i = 0; i < input.length; i++) {
        sum += input[i]; cnt++; pos += 1;
        if (pos >= ratio) {
          const s = this.muted ? 0 : sum / cnt;
          this.buf[this.fill++] = s;
          energy += s * s; n++;
          sum = 0; cnt = 0; pos -= ratio;
          if (this.fill === FRAME) {
            const out = new Int16Array(FRAME);
            for (let j = 0; j < FRAME; j++) { const v = Math.max(-1, Math.min(1, this.buf[j])); out[j] = v < 0 ? v * 0x8000 : v * 0x7fff; }
            onFrame(out.buffer);
            this.fill = 0;
          }
        }
      }
      this.carry = pos;
      const rms = n ? Math.sqrt(energy / n) : 0;
      this.level = this.level * 0.6 + Math.min(1, rms * 10) * 0.4;
    };
  }

  async stop() {
    if (this.node) this.node.port.onmessage = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close().catch(() => {});
    this.ctx = null; this.stream = null; this.node = null; this.level = 0; this.fill = 0;
  }
}

export class SpeechPlayer {
  private ctx: AudioContext;
  private gain: GainNode;
  private analyser: AnalyserNode;
  private data: Uint8Array<ArrayBuffer>;
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.ctx = new AudioContext();
    this.gain = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.data = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    this.gain.connect(this.analyser).connect(this.ctx.destination);
  }

  /** Must be called from a click so the browser allows sound. */
  async resume() { if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {}); }

  get speaking() { return this.sources.size > 0; }

  play(chunk: ArrayBuffer) {
    const pcm = new Int16Array(chunk);
    if (!pcm.length) return;
    const audio = this.ctx.createBuffer(1, pcm.length, OUT_RATE);
    const ch = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = this.ctx.createBufferSource();
    src.buffer = audio;
    src.connect(this.gain);
    const at = Math.max(this.ctx.currentTime + 0.03, this.next);
    src.start(at);
    this.next = at + audio.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  /** A soft, low chime every few seconds while a tool runs. Never over speech, and kept out of the orb level. */
  setWaiting(on: boolean) {
    if (!on) { if (this.waitTimer) clearTimeout(this.waitTimer); this.waitTimer = null; return; }
    if (this.waitTimer) return;
    const tick = () => {
      if (!this.sources.size && this.ctx.state === 'running') {
        const t = this.ctx.currentTime + 0.02;
        this.chime(t, 523.25); // C5
        this.chime(t + 0.16, 659.25); // E5
      }
      this.waitTimer = setTimeout(tick, 2600);
    };
    this.waitTimer = setTimeout(tick, 1200);
  }

  private chime(at: number, freq: number) {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.045, at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    osc.connect(env).connect(this.ctx.destination);
    osc.start(at);
    osc.stop(at + 0.5);
  }

  /** Barge-in: the lawyer spoke, stop Nyaya Setu mid-sentence. */
  flush() {
    for (const s of this.sources) { try { s.stop(); } catch { /* already stopped */ } }
    this.sources.clear();
    this.next = 0;
  }

  get level(): number {
    if (!this.sources.size) return 0;
    this.analyser.getByteTimeDomainData(this.data);
    let e = 0;
    for (let i = 0; i < this.data.length; i++) { const v = (this.data[i] - 128) / 128; e += v * v; }
    return Math.min(1, Math.sqrt(e / this.data.length) * 4);
  }

  async close() { this.setWaiting(false); this.flush(); await this.ctx.close().catch(() => {}); }
}
