// The audio of a call Nyaya Setu placed to a client, kept for the matter (pilot rule:
// keep everything). Built here from the two streams the gateway already moves,
// so it does not depend on the carrier's recording plan.
//
// Timeline: 8 kHz. The client's audio arrives in real time and sets the clock.
// Nyaya Setu's audio arrives faster than real time and is queued at Plivo, so each
// piece is placed after the previous one, never before "now"; on barge-in the
// part Plivo dropped (never heard) is cut. The WAV is the two tracks mixed:
// 16-bit mono PCM, which any player opens.
const RATE = 8000;
const CHUNK = RATE; // one second per block

class Track {
  private blocks: Int16Array[] = [];
  /** Samples written so far (the end of the track). */
  end = 0;

  write(at: number, pcm: Int16Array, max: number) {
    for (let i = 0; i < pcm.length; i++) {
      const pos = at + i;
      if (pos >= max) break;
      const b = Math.floor(pos / CHUNK);
      while (this.blocks.length <= b) this.blocks.push(new Int16Array(CHUNK));
      this.blocks[b][pos % CHUNK] = pcm[i];
    }
    this.end = Math.min(max, Math.max(this.end, at + pcm.length));
  }

  /** Silence everything from `from` on (audio that was queued but never played). */
  cut(from: number) {
    for (let pos = from; pos < this.end; pos++) {
      const b = this.blocks[Math.floor(pos / CHUNK)];
      if (b) b[pos % CHUNK] = 0;
    }
    this.end = Math.min(this.end, from);
  }

  at(pos: number): number {
    const b = this.blocks[Math.floor(pos / CHUNK)];
    return b ? b[pos % CHUNK] : 0;
  }
}

export class CallRecorder {
  private caller = new Track();
  private lisa = new Track();
  /** The live position: how much of the client's audio has arrived. */
  private now = 0;
  private lisaNext = 0;
  private readonly max: number;

  constructor(maxMs = 15 * 60_000) {
    this.max = Math.floor((maxMs / 1000) * RATE);
  }

  /** 8 kHz PCM from the client (decoded from mu-law), in real time. */
  heard(pcm: Int16Array) {
    this.caller.write(this.now, pcm, this.max);
    this.now = Math.min(this.max, this.now + pcm.length);
  }

  /** 8 kHz PCM Nyaya Setu sent to the call. */
  spoke(pcm: Int16Array) {
    const at = Math.max(this.lisaNext, this.now);
    this.lisa.write(at, pcm, this.max);
    this.lisaNext = Math.min(this.max, at + pcm.length);
  }

  /** Barge-in: Plivo dropped what it had queued. */
  cleared() {
    this.lisa.cut(this.now);
    this.lisaNext = this.now;
  }

  get seconds(): number {
    return Math.max(this.caller.end, this.lisa.end) / RATE;
  }

  /** The mixed call as a WAV file, or null when nothing was heard or said. */
  wav(): Buffer | null {
    const n = Math.max(this.caller.end, this.lisa.end);
    if (!n) return null;
    const out = Buffer.alloc(44 + n * 2);
    out.write('RIFF', 0);
    out.writeUInt32LE(36 + n * 2, 4);
    out.write('WAVE', 8);
    out.write('fmt ', 12);
    out.writeUInt32LE(16, 16);
    out.writeUInt16LE(1, 20); // PCM
    out.writeUInt16LE(1, 22); // mono
    out.writeUInt32LE(RATE, 24);
    out.writeUInt32LE(RATE * 2, 28);
    out.writeUInt16LE(2, 32);
    out.writeUInt16LE(16, 34);
    out.write('data', 36);
    out.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, this.caller.at(i) + this.lisa.at(i))), 44 + i * 2);
    return out;
  }
}
