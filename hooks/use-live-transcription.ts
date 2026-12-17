"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import pb from '@/lib/pocketbase'
import {
  MAX_RECORDING_SECONDS,
  REALTIME_SAMPLE_RATE,
  REALTIME_TRANSCRIPTION_SESSION,
  REALTIME_WS_URL,
  type RealtimeTranscriptionSession,
} from '@/lib/voice/realtime-config'

export type LiveTranscriptionStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'stopping'
  | 'error'

interface LiveTranscriptionState {
  status: LiveTranscriptionStatus
  /** Utterances the model has finalized. Safe to commit to the composer. */
  finalText: string
  /** The in-flight utterance — still changing, shown muted in the UI. */
  partialText: string
  duration: number
  /** Smoothed 0..1 mic amplitude, for the glow intensity. */
  amplitude: number
  error: string | null
  /** The single shared mic stream, so the waveform doesn't open a second one. */
  stream: MediaStream | null
}

const INITIAL: LiveTranscriptionState = {
  status: 'idle',
  finalText: '',
  partialText: '',
  duration: 0,
  amplitude: 0,
  error: null,
  stream: null,
}

export interface LiveTranscriptionOptions {
  /**
   * Override the transcription session shape. Defaults to the assistant
   * composer's config (Telugu + English); intake's AI mode passes the
   * English/Hindi/Telugu auto-detect session instead.
   */
  transcriptionSession?: RealtimeTranscriptionSession
  /**
   * Per-utterance mode: when supplied, every finalized utterance is handed to
   * this callback (the intake transcript accumulates its own segments with
   * session timestamps). In this mode `stop()` returns ONLY the trailing
   * in-flight partial — not the whole merged transcript — so callers can't
   * double-count utterances. Without it, `stop()` returns the full merged
   * transcript, which is what the composer's one-shot commit wants.
   */
  onUtteranceCompleted?: (utterance: string) => void
}

/** Join finalized utterances into one sentence-ish string. */
function joinTranscript(previous: string, next: string): string {
  const a = previous.trim()
  const b = next.trim()
  if (!a) return b
  if (!b) return a
  return `${a} ${b}`
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  // Chunked to stay well under the argument-count limit on long frames.
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/**
 * Live speech-to-text against the OpenAI Realtime API (`gpt-live-transcribe`).
 *
 * Owns the whole pipeline: mint an ephemeral token from our server, open the
 * mic once, push PCM16 through a WebSocket, and surface transcripts as they
 * stream back. Telugu and English are both biased in the session config, so a
 * speaker can switch mid-sentence and each part stays in its own script.
 *
 * The returned `stream` is deliberately shared — `MicrophoneWaveform` accepts
 * it so the browser shows one mic indicator instead of two.
 */
export function useLiveTranscription(options: LiveTranscriptionOptions = {}) {
  const { transcriptionSession = REALTIME_TRANSCRIPTION_SESSION, onUtteranceCompleted } = options

  const [state, setState] = useState<LiveTranscriptionState>(INITIAL)

  // Session shape / utterance callback are read inside long-lived socket
  // handlers, so mirror them into refs to survive re-renders.
  const sessionRef = useRef(transcriptionSession)
  const onUtteranceCompletedRef = useRef(onUtteranceCompleted)
  useEffect(() => {
    sessionRef.current = transcriptionSession
    onUtteranceCompletedRef.current = onUtteranceCompleted
  }, [transcriptionSession, onUtteranceCompleted])

  const socketRef = useRef<WebSocket | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const workletRef = useRef<AudioWorkletNode | null>(null)
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startedAtRef = useRef(0)
  /**
   * Bumped on every start/teardown. `start()` awaits three async steps, and
   * React StrictMode mounts effects twice in dev — without a generation check,
   * a superseded run resumes mid-flight and overwrites the live session's refs,
   * leaving an orphaned mic and socket. Every await is followed by a check that
   * this run is still the current one.
   */
  const generationRef = useRef(0)
  // Mirror state text so `stop()` can read it without a stale closure.
  const finalTextRef = useRef('')
  const partialTextRef = useRef('')

  const teardown = useCallback(() => {
    // Invalidate any in-flight start() run and any late socket callbacks.
    generationRef.current += 1

    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    try {
      workletRef.current?.port.postMessage('stop')
      workletRef.current?.port.close()
      workletRef.current?.disconnect()
    } catch { /* already torn down */ }
    workletRef.current = null

    try { sourceRef.current?.disconnect() } catch { /* already torn down */ }
    sourceRef.current = null

    const socket = socketRef.current
    socketRef.current = null
    if (socket && socket.readyState <= WebSocket.OPEN) {
      try { socket.close() } catch { /* already closing */ }
    }

    const context = audioContextRef.current
    audioContextRef.current = null
    if (context && context.state !== 'closed') void context.close().catch(() => {})

    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  // Safety net: a user navigating away mid-recording must not leave the mic
  // hot or the metered socket open.
  useEffect(() => teardown, [teardown])

  const fail = useCallback((message: string) => {
    teardown()
    setState((prev) => ({ ...prev, status: 'error', error: message, stream: null }))
  }, [teardown])

  const start = useCallback(async () => {
    // Supersede any previous run, then claim this generation as the live one.
    generationRef.current += 1
    const generation = generationRef.current
    const superseded = () => generationRef.current !== generation

    finalTextRef.current = ''
    partialTextRef.current = ''
    setState({ ...INITIAL, status: 'connecting' })

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
    } catch (err: any) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
      fail(denied
        ? 'Microphone access was blocked. Allow it in your browser settings to use voice input.'
        : 'No microphone found.')
      return
    }
    if (superseded()) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    streamRef.current = stream

    // 1. Mint an ephemeral token from our server (never expose OPENAI_API_KEY).
    let token: string
    try {
      const res = await fetch('/api/ai/realtime-token', {
        method: 'POST',
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Could not start voice input')
      }
      token = (await res.json()).value
    } catch (err: any) {
      fail(err?.message || 'Could not start voice input')
      return
    }
    if (superseded()) return

    // 2. Mic -> AudioWorklet at the exact rate the API expects (no resampling).
    try {
      const context = new AudioContext({ sampleRate: REALTIME_SAMPLE_RATE })
      audioContextRef.current = context
      // Safari starts contexts suspended until a user gesture resumes them.
      if (context.state === 'suspended') await context.resume()
      await context.audioWorklet.addModule('/worklets/pcm16-encoder.js')
      if (superseded()) return

      const source = context.createMediaStreamSource(stream)
      const worklet = new AudioWorkletNode(context, 'pcm16-encoder')
      source.connect(worklet)
      // Intentionally NOT connected to context.destination — that would echo
      // the speaker's own voice back at them.
      sourceRef.current = source
      workletRef.current = worklet
    } catch (err) {
      console.error('[voice] audio worklet failed', err)
      fail('Could not start the microphone.')
      return
    }

    // 3. Open the transcription socket. The token rides as a subprotocol
    //    because browsers cannot set WebSocket headers.
    const socket = new WebSocket(REALTIME_WS_URL, [
      'realtime',
      `openai-insecure-api-key.${token}`,
    ])
    socketRef.current = socket

    socket.onopen = () => {
      if (superseded()) return
      socket.send(JSON.stringify({
        type: 'session.update',
        session: sessionRef.current,
      }))

      startedAtRef.current = Date.now()
      setState((prev) => ({ ...prev, status: 'listening', stream }))

      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000)
        setState((prev) => (prev.duration === elapsed ? prev : { ...prev, duration: elapsed }))
      }, 250)

      // Stream PCM only once the socket is actually up, so no frames are lost
      // to a not-yet-open socket.
      const worklet = workletRef.current
      if (!worklet) return
      worklet.port.onmessage = (event) => {
        const { pcm, rms } = event.data as { pcm: ArrayBuffer; rms: number }
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({
            type: 'input_audio_buffer.append',
            audio: toBase64(pcm),
          }))
        }
        // Perceptual boost + smoothing; raw RMS is tiny and jumpy.
        const level = Math.min(1, Math.sqrt(rms) * 2.2)
        setState((prev) => ({ ...prev, amplitude: prev.amplitude * 0.6 + level * 0.4 }))
      }
    }

    socket.onmessage = (event) => {
      if (superseded()) return
      let msg: any
      try { msg = JSON.parse(event.data) } catch { return }

      switch (msg.type) {
        case 'conversation.item.input_audio_transcription.delta':
          setState((prev) => {
            const partial = prev.partialText + (msg.delta || '')
            partialTextRef.current = partial
            return { ...prev, partialText: partial }
          })
          break
        case 'conversation.item.input_audio_transcription.completed': {
          const transcript: string = msg.transcript || ''
          partialTextRef.current = ''
          setState((prev) => {
            const merged = joinTranscript(prev.finalText, transcript)
            finalTextRef.current = merged
            return { ...prev, finalText: merged, partialText: '' }
          })
          onUtteranceCompletedRef.current?.(transcript)
          break
        }
        case 'error':
          console.error('[voice] realtime error', msg.error)
          fail(msg.error?.message || 'Voice input failed.')
          break
      }
    }

    socket.onerror = () => {
      if (superseded()) return
      fail('Lost connection to the transcription service.')
    }

    socket.onclose = (event) => {
      if (superseded()) return
      // 1000 is a clean close; anything else mid-recording is a real failure.
      if (event.code !== 1000) fail('Lost connection to the transcription service.')
    }
  }, [fail])

  /**
   * Stop capturing and return everything transcribed so far. Waits briefly for
   * a trailing `...completed` so the last few words aren't dropped.
   */
  const stop = useCallback(async (): Promise<string> => {
    if (!socketRef.current && !streamRef.current) return finalTextRef.current
    setState((prev) => ({ ...prev, status: 'stopping' }))

    // Detach the mic immediately — nothing spoken after ✓ should be billed.
    try { workletRef.current?.port.postMessage('stop') } catch { /* gone */ }
    try { sourceRef.current?.disconnect() } catch { /* gone */ }
    streamRef.current?.getTracks().forEach((track) => track.stop())

    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ type: 'input_audio_buffer.commit' }))
      } catch { /* socket died mid-commit */ }

      const before = finalTextRef.current
      await new Promise<void>((resolve) => {
        const done = () => { clearTimeout(timeout); resolve() }
        // Resolve as soon as a new final transcript lands...
        const poll = setInterval(() => {
          if (finalTextRef.current !== before) { clearInterval(poll); done() }
        }, 50)
        // ...but never hang the UI waiting for one.
        const timeout = setTimeout(() => { clearInterval(poll); resolve() }, 1500)
      })
    }

    // With per-utterance callbacks the finalized utterances were already
    // delivered — flush only the in-flight partial so the caller's last few
    // words aren't dropped. Without callbacks this is the composer's one-shot
    // commit: return everything.
    const text = onUtteranceCompletedRef.current
      ? partialTextRef.current
      : joinTranscript(finalTextRef.current, partialTextRef.current)
    teardown()
    finalTextRef.current = ''
    partialTextRef.current = ''
    setState(INITIAL)
    return text
  }, [teardown])

  /** Discard the recording without returning a transcript. */
  const cancel = useCallback(() => {
    teardown()
    finalTextRef.current = ''
    partialTextRef.current = ''
    setState(INITIAL)
  }, [teardown])

  return {
    ...state,
    start,
    stop,
    cancel,
    /** Seconds left before the hard cap; the UI warns and auto-commits at 0. */
    secondsRemaining: Math.max(0, MAX_RECORDING_SECONDS - state.duration),
  }
}
