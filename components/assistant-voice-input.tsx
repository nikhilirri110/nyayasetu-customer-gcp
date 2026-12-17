"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { useLiveTranscription } from '@/hooks/use-live-transcription'
import { MicrophoneWaveform } from '@/components/ui/waveform'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/**
 * Resolve a CSS custom property (e.g. `--destructive`) to its concrete color so
 * it can be handed to a `<canvas>` fill (which can't resolve `var(...)`).
 * Re-reads when the `.dark` class toggles so the waveform stays theme-correct.
 */
function useCssVarColor(varName: string, fallback: string): string {
  const [color, setColor] = useState(fallback)
  useEffect(() => {
    const read = () => {
      const value = getComputedStyle(document.documentElement)
        .getPropertyValue(varName)
        .trim()
      if (value) setColor(value)
    }
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    return () => observer.disconnect()
  }, [varName])
  return color
}

/** Commit/cancel handed up to the parent once the bar is ready — see onControlsReady. */
export interface VoiceControls {
  /** Stop recording, hand the transcript to the parent, and close the bar. */
  commit: () => void
  /** Dismiss without keeping anything. */
  cancel: () => void
}

interface VoiceRecordingBarProps {
  /** Called with the transcribed text once the user confirms a recording. */
  onTranscript: (text: string) => void
  /** Called when the bar should be dismissed (cancel, error, or after transcript). */
  onClose: () => void
  /**
   * Reports live mic amplitude (0..1) so the parent can drive the composer's
   * glow. Called on every audio frame — the parent should write it straight to
   * a CSS variable rather than into React state.
   */
  onAmplitude?: (level: number) => void
  /**
   * The bar has no buttons of its own — cancel/confirm live in the composer's
   * footer, in the same spot as the mic/send buttons they replace. This hands
   * up the callbacks for those buttons once the recording session exists.
   */
  onControlsReady?: (controls: VoiceControls) => void
  /** Connecting/stopping, so the parent's footer buttons show the right disabled/spinner state. */
  onStatusChange?: (status: { isConnecting: boolean; isStopping: boolean }) => void
}

/**
 * Inline live voice-input bar shown in place of the chat textarea.
 *
 * Streams microphone audio to OpenAI's Realtime transcription model
 * (`gpt-live-transcribe`) and renders the text as it arrives — finalized
 * utterances in normal weight, the in-flight one trailing in muted italic.
 * Telugu and English are both biased in the session config, so a speaker can
 * switch mid-sentence and each part stays in its own script.
 *
 * Purely a timer + live transcript display — cancel/confirm are rendered by
 * the parent in the footer (see onControlsReady) so they sit exactly where
 * the mic/send buttons normally do, instead of a second row of buttons here.
 *
 * Confirming hands the accumulated text to the parent for review before send;
 * it never sends on the user's behalf.
 */
export function VoiceRecordingBar({ onTranscript, onClose, onAmplitude, onControlsReady, onStatusChange }: VoiceRecordingBarProps) {
  const {
    status,
    finalText,
    partialText,
    duration,
    amplitude,
    error,
    stream,
    secondsRemaining,
    start,
    stop,
    cancel,
  } = useLiveTranscription()

  // Monochrome bars, not red. A red waveform next to a red dot next to a glow
  // reads as an alarm rather than "we're listening".
  const waveColor = useCssVarColor('--muted-foreground', '#8b8b93')
  const closedRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Begin capturing as soon as the bar appears (the parent mounts it on click,
  // which satisfies the browser's user-gesture requirement for the mic).
  // Deliberately restartable rather than guarded by a "did I already start"
  // ref: StrictMode mounts effects twice in dev, and a one-shot guard would
  // skip the second start after the first was torn down, leaving a dead mic.
  // The hook supersedes the abandoned run internally.
  useEffect(() => {
    void start()
    return () => cancel()
  }, [start, cancel])

  // Mirror amplitude up to the composer glow.
  useEffect(() => { onAmplitude?.(amplitude) }, [amplitude, onAmplitude])

  // Mic denied, token mint failed, socket dropped — surface it and bail.
  useEffect(() => {
    if (!error || closedRef.current) return
    closedRef.current = true
    toast.error(error)
    onClose()
  }, [error, onClose])

  // Keep the newest words in view as the transcript grows past the bar.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [finalText, partialText])

  const commit = useCallback(async () => {
    if (closedRef.current) return
    closedRef.current = true
    const text = (await stop()).trim()
    if (text) {
      onTranscript(text)
    } else {
      toast.error("Couldn't catch that — please try again.")
    }
    onClose()
  }, [stop, onTranscript, onClose])

  const handleCancel = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    // The unmount cleanup calls cancel() — just dismiss and let it tear down.
    onClose()
  }, [onClose])

  // Hard cap: an abandoned tab must not hold a metered socket open forever.
  // Commit what we have rather than discarding the user's words.
  useEffect(() => {
    if (status === 'listening' && secondsRemaining === 0) {
      toast.info('Voice input reached its 5-minute limit — transcript saved.')
      void commit()
    }
  }, [status, secondsRemaining, commit])

  const isConnecting = status === 'connecting'
  const isStopping = status === 'stopping'
  const hasText = Boolean(finalText || partialText)

  useEffect(() => {
    onControlsReady?.({ commit, cancel: handleCancel })
  }, [commit, handleCancel, onControlsReady])

  useEffect(() => {
    onStatusChange?.({ isConnecting, isStopping })
  }, [isConnecting, isStopping, onStatusChange])

  return (
    <div className="flex items-start gap-3 w-full px-3 py-3 min-h-16">
      <div className="flex items-center gap-1.5 shrink-0 mt-2.5">
        <span
          className={cn(
            'size-2 rounded-full',
            isConnecting ? 'bg-muted-foreground animate-pulse' : 'bg-destructive animate-pulse',
          )}
        />
        <span
          className={cn(
            'text-sm font-medium tabular-nums',
            secondsRemaining <= 30 ? 'text-destructive' : 'text-foreground',
          )}
        >
          {formatDuration(duration)}
        </span>
      </div>

      {/* Middle slot: waveform until words arrive, then the live transcript.
          Swapping keeps the bar the same height either way. */}
      <div className="relative flex-1 min-w-0 self-stretch flex items-center">
        {isConnecting ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin shrink-0" />
            <span className="text-sm">Connecting…</span>
          </div>
        ) : hasText ? (
          <div
            ref={scrollRef}
            aria-live="polite"
            className="max-h-24 w-full overflow-y-auto text-sm leading-relaxed py-1"
          >
            <span className="text-foreground">{finalText}</span>
            {partialText && (
              <span className="text-muted-foreground italic">
                {finalText ? ' ' : ''}
                {partialText}
              </span>
            )}
          </div>
        ) : (
          <div className="relative w-full flex items-center overflow-hidden rounded-xl">
            <MicrophoneWaveform
              active={status === 'listening'}
              stream={stream}
              height={36}
              barWidth={3}
              barGap={1}
              barRadius={1.5}
              barColor={waveColor}
              sensitivity={1.2}
              smoothingTimeConstant={0.75}
              className="relative z-10 w-full"
              onError={(err) =>
                console.warn('[voice-waveform]', err instanceof Error ? err.message : err)
              }
            />
          </div>
        )}
      </div>
    </div>
  )
}
