/**
 * One source of truth for the OpenAI Realtime transcription session shape.
 *
 * The same object is sent twice: once server-side when minting the ephemeral
 * client secret (app/api/ai/realtime-token), and once client-side as the
 * `session.update` that configures the open socket. Keeping it here stops the
 * two from drifting — a mismatch shows up as a socket that connects but never
 * emits transcripts, which is miserable to debug.
 */

/** Sample rate the worklet resamples to and the API expects for `audio/pcm`. */
export const REALTIME_SAMPLE_RATE = 24_000

/** Ephemeral token lifetime. Long enough for a session, short enough to be dull if leaked. */
export const REALTIME_TOKEN_TTL_SECONDS = 600

/**
 * Hard ceiling on a single recording. A realtime socket bills for wall-clock
 * time the mic is open, not just speech, so an abandoned tab must not run up a
 * bill. The UI warns at 30s remaining and auto-commits at zero.
 */
export const MAX_RECORDING_SECONDS = 300

/** Shape of a transcription `session.update` payload — kept loose on `languages`. */
export interface RealtimeTranscriptionSession {
  type: 'transcription'
  audio: {
    input: {
      format: { type: 'audio/pcm'; rate: number }
      transcription: {
        model: string
        /** Biases recognition toward these languages; the model still auto-detects per utterance. */
        languages: readonly string[]
        delay?: string
      }
      // Must be null: `gpt-live-transcribe` rejects any turn_detection config
      // ("Turn detection is not supported for this transcription model") — it
      // segments internally and emits delta/completed events as it goes.
      turn_detection: null
    }
  }
}

/** Shared skeleton — every session variant below keeps this exact shape. */
function transcriptionSession(languages: string[]): RealtimeTranscriptionSession {
  return {
    type: 'transcription',
    audio: {
      input: {
        format: { type: 'audio/pcm', rate: REALTIME_SAMPLE_RATE },
        transcription: {
          model: 'gpt-live-transcribe',
          languages,
          delay: 'low',
        },
        turn_detection: null,
      },
    },
  }
}

/**
 * `languages` *biases* the model rather than locking it, so Telugu/English
 * code-switching mid-sentence ("ఈ contract లో indemnity clause") transcribes
 * verbatim in whichever script was actually spoken. No translation pass.
 */
export const REALTIME_TRANSCRIPTION_SESSION: RealtimeTranscriptionSession =
  transcriptionSession(['te', 'en'])

/**
 * Intake "AI live transcription" mode: auto-detect across English, Hindi, and
 * Telugu so a mixed-language client call needs no manual language picker. The
 * user opted into paid AI mode in Settings when this is used — otherwise the
 * intake page records its preview with the free browser Web Speech API and
 * this session shape is never minted.
 */
export const REALTIME_TRANSCRIPTION_SESSION_MULTILINGUAL: RealtimeTranscriptionSession =
  transcriptionSession(['en', 'hi', 'te'])

/**
 * Flat estimate charged to the user's usage meter per Realtime session mint
 * (socket sessions are capped at MAX_RECORDING_SECONDS). OpenAI bills live
 * transcription per wall-clock minute; until a published rate exists for
 * `gpt-live-transcribe` this stays a deliberately conservative guess — tune it
 * here once real pricing is known. Sessions shorter than the cap are slightly
 * over-charged; sessions are rare enough that precision doesn't matter yet.
 */
export const REALTIME_SESSION_EST_COST_USD = 0.02

/** Browsers can't set WebSocket headers, so the token rides as a subprotocol. */
export const REALTIME_WS_URL = 'wss://api.openai.com/v1/realtime?intent=transcription'
