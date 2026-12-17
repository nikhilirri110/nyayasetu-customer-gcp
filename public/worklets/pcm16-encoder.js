/**
 * AudioWorklet: mono Float32 mic frames -> 16-bit little-endian PCM.
 *
 * The OpenAI Realtime transcription socket wants raw PCM16, which is why the
 * chat's existing MediaRecorder path (webm/opus) can't be reused for live
 * transcription. Runs on the audio thread, so the conversion never competes
 * with React renders for the main thread.
 *
 * Sample rate is NOT converted here — the AudioContext is constructed at the
 * target rate, so `sampleRate` in this scope is already 24kHz.
 *
 * Posts to the main thread:
 *   { pcm: ArrayBuffer, rms: number }
 * `rms` drives the waveform glow so the UI needs no second analyser.
 */

// Batch ~100ms per message. Smaller means more postMessage churn; larger adds
// visible lag between speaking and the transcript moving.
const FRAMES_PER_CHUNK = 2400

class PCM16Encoder extends AudioWorkletProcessor {
  constructor() {
    super()
    this._buffer = new Float32Array(FRAMES_PER_CHUNK)
    this._offset = 0
    this._stopped = false
    this.port.onmessage = (event) => {
      if (event.data === 'stop') this._stopped = true
    }
  }

  /** Flush the accumulated window as PCM16 + its RMS amplitude. */
  _flush() {
    const samples = this._buffer
    const pcm = new Int16Array(samples.length)
    let sumSquares = 0

    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]))
      // Asymmetric scale: int16 range is -32768..32767.
      pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
      sumSquares += clamped * clamped
    }

    const rms = Math.sqrt(sumSquares / samples.length)
    this.port.postMessage({ pcm: pcm.buffer, rms }, [pcm.buffer])
    this._offset = 0
  }

  process(inputs) {
    if (this._stopped) return false

    const channel = inputs[0] && inputs[0][0]
    // No input yet (or the track ended) — stay alive, just produce nothing.
    if (!channel) return true

    let read = 0
    while (read < channel.length) {
      const space = FRAMES_PER_CHUNK - this._offset
      const take = Math.min(space, channel.length - read)
      this._buffer.set(channel.subarray(read, read + take), this._offset)
      this._offset += take
      read += take
      if (this._offset === FRAMES_PER_CHUNK) this._flush()
    }

    return true
  }
}

registerProcessor('pcm16-encoder', PCM16Encoder)
