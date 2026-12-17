'use client';
// Live recording for intake. The microphone is captured as 16 kHz mono PCM and
// cut into short WAV chunks at natural pauses, so each chunk can be transcribed
// while the call goes on and the transcript grows in near real time.
import * as React from 'react';

const RATE = 16_000;
const MIN_CHUNK = 6;     // seconds before a pause may end a chunk
const MAX_CHUNK = 22;    // seconds: cut even mid-sentence
const PAUSE_MS = 450;
const SILENCE_RMS = 0.012;

const WORKLET = `class C extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('cgpt-capture',C)`;

export function encodeWav(pcm: Float32Array, rate = RATE): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const s = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}

export type RecorderState = 'idle' | 'starting' | 'recording' | 'paused';

export function useLiveRecorder({ onChunk, maxSeconds = 90 * 60 }: { onChunk: (wav: Blob, seq: number, final: boolean) => void; maxSeconds?: number }) {
  const [state, setState] = React.useState<RecorderState>('idle');
  const [seconds, setSeconds] = React.useState(0);
  const [level, setLevel] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const r = React.useRef<{ ctx: AudioContext; stream: MediaStream; node: AudioWorkletNode; parts: Float32Array[]; len: number; quiet: number; total: number; seq: number; acc: number; carry: number; paused?: boolean } | null>(null);
  const cb = React.useRef(onChunk);
  cb.current = onChunk;

  const cut = React.useCallback((final: boolean) => {
    const s = r.current;
    if (!s || !s.len) return;
    const pcm = new Float32Array(s.len);
    let o = 0;
    for (const p of s.parts) { pcm.set(p, o); o += p.length; }
    s.parts = []; s.len = 0; s.quiet = 0;
    // Skip chunks that are all silence: nothing to transcribe, nothing to pay for.
    let e = 0;
    for (let i = 0; i < pcm.length; i += 4) e += pcm[i] * pcm[i];
    if (Math.sqrt(e / (pcm.length / 4)) < SILENCE_RMS * 0.6 && !final) return;
    cb.current(encodeWav(pcm), s.seq++, final);
  }, []);

  const stop = React.useCallback(async () => {
    const s = r.current;
    if (!s) return;
    cut(true);
    s.node.port.onmessage = null;
    s.stream.getTracks().forEach((t) => t.stop());
    await s.ctx.close().catch(() => {});
    r.current = null;
    setState('idle');
    setLevel(0);
  }, [cut]);

  // Pause sends what was said so far and stops listening until resume; the clock stops too.
  const pause = React.useCallback(async () => {
    const s = r.current;
    if (!s || s.paused) return;
    s.paused = true;
    cut(false);
    setLevel(0);
    setState('paused');
    await s.ctx.suspend().catch(() => {});
  }, [cut]);

  const resume = React.useCallback(async () => {
    const s = r.current;
    if (!s || !s.paused) return;
    await s.ctx.resume().catch(() => {});
    s.paused = false;
    s.quiet = 0;
    setState('recording');
  }, []);

  /** Resolves true once the microphone is live. */
  const start = React.useCallback(async (): Promise<boolean> => {
    if (r.current) return true;
    setError(null);
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'cgpt-capture');
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(node).connect(mute).connect(ctx.destination);
      const ratio = ctx.sampleRate / RATE;
      const s = { ctx, stream, node, parts: [] as Float32Array[], len: 0, quiet: 0, total: 0, seq: 0, acc: 0, carry: 0, paused: false };
      r.current = s;
      let meter = 0;
      node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        if (s.paused) return;
        const input = ev.data;
        // Box-filter downsample to 16 kHz (speech needs nothing above 8 kHz).
        const out = new Float32Array(Math.floor((input.length + s.carry) / ratio) + 1);
        let n = 0, sum = 0, cnt = 0, pos = s.carry;
        for (let i = 0; i < input.length; i++) {
          sum += input[i]; cnt++; pos += 1;
          if (pos >= ratio) { out[n++] = sum / cnt; sum = 0; cnt = 0; pos -= ratio; }
        }
        s.carry = pos;
        const frame = out.subarray(0, n);
        s.parts.push(frame.slice());
        s.len += n;
        s.total += n;
        let e = 0;
        for (let i = 0; i < n; i++) e += frame[i] * frame[i];
        const rms = n ? Math.sqrt(e / n) : 0;
        s.quiet = rms < SILENCE_RMS ? s.quiet + (n / RATE) * 1000 : 0;
        const len = s.len / RATE;
        if ((len >= MIN_CHUNK && s.quiet >= PAUSE_MS) || len >= MAX_CHUNK) cut(false);
        if (++meter % 6 === 0) { setLevel(Math.min(1, rms * 9)); setSeconds(Math.floor(s.total / RATE)); }
        if (s.total / RATE >= maxSeconds) void stop();
      };
      setState('recording');
      return true;
    } catch (err: any) {
      setState('idle');
      r.current = null;
      setError(err?.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in the browser’s site settings.' : err?.name === 'NotFoundError' ? 'No microphone was found.' : 'Could not start recording.');
      return false;
    }
  }, [cut, maxSeconds, stop]);

  React.useEffect(() => () => { void stop(); }, [stop]);
  return { state, seconds, level, error, start, stop, pause, resume };
}
