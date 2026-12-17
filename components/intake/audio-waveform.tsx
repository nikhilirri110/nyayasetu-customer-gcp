"use client"

import { cn } from '@/lib/utils'
import { MicrophoneWaveform } from '@/components/ui/waveform'

interface AudioWaveformProps {
  isRecording: boolean
  isProcessing?: boolean
  className?: string
  /**
   * The mic stream already open for recording (from useAudioCapture). Passed
   * straight through so this visualization reuses it instead of opening a
   * second, independent getUserMedia() stream — two streams means two
   * separate things holding the mic open, and only one of them gets released
   * when recording stops.
   */
  stream?: MediaStream | null
}

export function AudioWaveform({ isRecording, isProcessing, className, stream }: AudioWaveformProps) {
  return (
    <div className={cn('w-full', className)}>
      <MicrophoneWaveform
        active={isRecording}
        processing={isProcessing}
        stream={stream}
        height={32}
        barWidth={3}
        barGap={1}
        barRadius={1.5}
        barColor="var(--destructive)"
        sensitivity={1.2}
        smoothingTimeConstant={0.75}
        onError={(err) => console.warn('[waveform]', err instanceof Error ? err.message : err)}
      />
    </div>
  )
}
