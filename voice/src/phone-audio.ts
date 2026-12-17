// The phone network carries 8 kHz mu-law. Gemini Live takes 16 kHz PCM and
// returns 24 kHz PCM. Filters keep their state across chunks: resetting per
// chunk clicks, and decimating without a low-pass aliases sibilants into hiss.

const MULAW_DECODE = Int16Array.from({ length: 256 }, (_, index) => {
  const value = ~index & 0xff;
  const magnitude = ((((value & 0x0f) << 3) + 0x84) << ((value & 0x70) >> 4)) - 0x84;
  return value & 0x80 ? -magnitude : magnitude;
});

export function mulawToPcm16(input: Uint8Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = MULAW_DECODE[input[i]];
  return out;
}

export function pcm16ToMulaw(input: Int16Array): Uint8Array {
  const out = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const sample = input[i];
    const sign = sample < 0 ? 0x80 : 0;
    const magnitude = Math.min(32635, Math.abs(sample)) + 0x84;
    const exponent = Math.max(0, 31 - Math.clz32(magnitude) - 7);
    const mantissa = (magnitude >> (exponent + 3)) & 0x0f;
    out[i] = ~(sign | (exponent << 4) | mantissa) & 0xff;
  }
  return out;
}

/** 8 kHz to 16 kHz by linear interpolation, carrying the last sample across chunks. */
export function createUpsampler() {
  let last = 0;
  return (input: Int16Array): Int16Array => {
    const out = new Int16Array(input.length * 2);
    for (let i = 0; i < input.length; i++) {
      out[i * 2] = (last + input[i]) >> 1;
      out[i * 2 + 1] = input[i];
      last = input[i];
    }
    return out;
  };
}

// Windowed-sinc low-pass at 3.4 kHz for 24 kHz input (31 taps, Hamming).
const TAPS = (() => {
  const count = 31;
  const cutoff = 3400 / 24000;
  const raw = Array.from({ length: count }, (_, index) => {
    const n = index - (count - 1) / 2;
    const sinc = n === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * n) / (Math.PI * n);
    return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * index) / (count - 1)));
  });
  const sum = raw.reduce((total, value) => total + value, 0);
  return raw.map((value) => value / sum);
})();

/** 24 kHz to 8 kHz, keeping filter history and phase across chunks. */
export function createDownsampler() {
  const history = new Float64Array(TAPS.length);
  let pos = 0;
  let phase = 0;
  return (input: Int16Array): Int16Array => {
    const out: number[] = [];
    for (let i = 0; i < input.length; i++) {
      history[pos] = input[i];
      pos = (pos + 1) % TAPS.length;
      phase = (phase + 1) % 3;
      if (phase !== 0) continue;
      let value = 0;
      // Oldest sample first, matching the tap order.
      for (let k = 0; k < TAPS.length; k++) value += TAPS[k] * history[(pos + k) % TAPS.length];
      out.push(Math.max(-32768, Math.min(32767, Math.round(value))));
    }
    return Int16Array.from(out);
  };
}
