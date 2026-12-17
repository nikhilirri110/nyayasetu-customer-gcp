import { describe, expect, it } from 'vitest'
import {
  MAX_RECORDING_SECONDS,
  REALTIME_SAMPLE_RATE,
  REALTIME_SESSION_EST_COST_USD,
  REALTIME_TRANSCRIPTION_SESSION,
  REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL,
  REALTIME_WS_URL,
} from '@/lib/voice/realtime-config'
import { CAPABILITY_DEFINITIONS, sanitizeCapabilities } from '@/lib/capabilities/capabilities'

/**
 * These assertions encode constraints the live OpenAI API actually enforces —
 * verified against https://api.openai.com/v1/realtime/client_secrets. Breaking
 * one produces a session that either 400s at mint time or connects but never
 * emits a transcript, both of which are painful to diagnose from the UI.
 */
describe('realtime transcription session config', () => {
  it('rejects turn_detection, which gpt-live-transcribe does not support', () => {
    // The API returns 400 "Turn detection is not supported for this
    // transcription model" for any non-null value. The model segments itself.
    expect(REALTIME_TRANSCRIPTION_SESSION.audio.input.turn_detection).toBeNull()
  })

  it('biases both Telugu and English so code-switching stays verbatim', () => {
    const { languages } = REALTIME_TRANSCRIPTION_SESSION.audio.input.transcription
    expect(languages).toContain('te')
    expect(languages).toContain('en')
  })

  it('uses the live-transcribe model and a matching PCM rate', () => {
    expect(REALTIME_TRANSCRIPTION_SESSION.audio.input.transcription.model).toBe(
      'gpt-live-transcribe',
    )
    // The AudioContext is constructed at this rate so no resampling is needed;
    // a mismatch here silently produces chipmunk audio and garbage transcripts.
    expect(REALTIME_TRANSCRIPTION_SESSION.audio.input.format.rate).toBe(REALTIME_SAMPLE_RATE)
    expect(REALTIME_TRANSCRIPTION_SESSION.audio.input.format.type).toBe('audio/pcm')
  })

  it('connects with the transcription intent', () => {
    // Without ?intent=transcription the socket opens a full conversation
    // session and bills for model responses nobody asked for.
    expect(REALTIME_WS_URL).toContain('intent=transcription')
  })

  it('caps a single recording so an abandoned tab cannot bill forever', () => {
    expect(MAX_RECORDING_SECONDS).toBeGreaterThan(0)
    expect(MAX_RECORDING_SECONDS).toBeLessThanOrEqual(600)
  })
})

describe('intake multilingual transcription session config', () => {
  it('biases English, Hindi, and Telugu so intake needs no manual language picker', () => {
    const { languages } = REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL.audio.input.transcription
    expect(languages).toEqual(expect.arrayContaining(['en', 'hi', 'te']))
  })

  it('keeps the constraints the live API enforces', () => {
    expect(REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL.audio.input.turn_detection).toBeNull()
    expect(REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL.audio.input.transcription.model).toBe(
      'gpt-live-transcribe',
    )
    expect(REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL.audio.input.format.rate).toBe(REALTIME_SAMPLE_RATE)
    expect(REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL.audio.input.format.type).toBe('audio/pcm')
    // The assistant session stays untouched — its consumers rely on te+en.
    expect(REALTIME_TRANSCRIPTION_SESSION.audio.input.transcription.languages).toEqual(['te', 'en'])
  })

  it('carries a small positive flat per-session cost estimate', () => {
    expect(REALTIME_SESSION_EST_COST_USD).toBeGreaterThan(0)
    expect(REALTIME_SESSION_EST_COST_USD).toBeLessThan(1)
  })
})

describe('voice_access capability', () => {
  it('is admin-toggleable rather than force-disabled', () => {
    // `coming_soon` capabilities are hard-forced to false by
    // sanitizeCapabilities, which is exactly what hid the mic button. Voice is
    // shipped now, so an admin must be able to turn it on.
    const definition = CAPABILITY_DEFINITIONS.find((c) => c.id === 'voice_access')
    expect(definition?.status).toBe('implemented')
    expect(sanitizeCapabilities({ voice_access: true }).voice_access).toBe(true)
    expect(sanitizeCapabilities({ voice_access: false }).voice_access).toBe(false)
  })
})
