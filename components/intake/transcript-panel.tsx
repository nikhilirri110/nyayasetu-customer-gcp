"use client"

import { useRef, useEffect, useState, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Search } from 'lucide-react'
import type { TranscriptSegment } from '@/lib/types/intake'

interface TranscriptPanelProps {
  segments: TranscriptSegment[]
  interimText?: string
  isRecording: boolean
  searchable?: boolean
  className?: string
  currentTime?: number
  isPlaying?: boolean
  onSeek?: (time: number) => void
  /** Scroll to + briefly highlight this segment (citation jump). */
  focusSegmentIndex?: number
  /** Bump to re-trigger a focus on the same index. */
  focusNonce?: number
}

function formatTimestamp(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

export function TranscriptPanel({
  segments,
  interimText,
  isRecording,
  searchable = false,
  className,
  currentTime,
  isPlaying,
  onSeek,
  focusSegmentIndex,
  focusNonce,
}: TranscriptPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const segmentRefs = useRef<Map<number, HTMLDivElement>>(new Map())
  const [searchTerm, setSearchTerm] = useState('')
  const [autoScroll, setAutoScroll] = useState(true)
  const [flashIndex, setFlashIndex] = useState<number | null>(null)

  // Citation jump: clear any search filter (so the target segment is
  // rendered), then scroll + flash. The scroll happens in a SECOND effect,
  // after the cleared-search render has committed — scrolling in the same
  // pass would miss segments the active filter had removed from the DOM.
  const [pendingScroll, setPendingScroll] = useState<number | null>(null)
  useEffect(() => {
    if (focusSegmentIndex === undefined || focusSegmentIndex < 0) return
    setSearchTerm('')
    setAutoScroll(false)
    setPendingScroll(focusSegmentIndex)
    setFlashIndex(focusSegmentIndex)
    const t = setTimeout(() => setFlashIndex(null), 2200)
    return () => clearTimeout(t)
    // focusNonce lets the same index re-trigger a jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSegmentIndex, focusNonce])

  useEffect(() => {
    if (pendingScroll === null) return
    const el = segmentRefs.current.get(pendingScroll)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setPendingScroll(null)
  }, [pendingScroll])

  // Find active segment index based on currentTime.
  // Timestamps mark when the recognition finalized (end of speech), so each segment
  // covers the range [prev.timestamp, this.timestamp). We find which window currentTime falls in.
  const activeIndex = useMemo(() => {
    if (currentTime === undefined || segments.length === 0) return -1
    for (let i = 0; i < segments.length; i++) {
      const segEnd = segments[i].timestamp
      const segStart = i === 0 ? 0 : segments[i - 1].timestamp
      if (currentTime >= segStart && currentTime < segEnd) return i
    }
    // Past the last segment's end time — keep last segment highlighted
    if (currentTime >= segments[segments.length - 1].timestamp) return segments.length - 1
    return -1
  }, [currentTime, segments])

  // Auto-scroll to active segment while playing
  useEffect(() => {
    if (!isPlaying || activeIndex < 0) return
    const el = segmentRefs.current.get(activeIndex)
    if (el && scrollRef.current) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [activeIndex, isPlaying])

  // Auto-scroll to bottom when new recording segments arrive
  useEffect(() => {
    if (isPlaying) return
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [segments, interimText, autoScroll, isPlaying])

  const handleScroll = () => {
    if (!scrollRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 50)
  }

  const filteredSegments = searchTerm
    ? segments.filter(s => s.text.toLowerCase().includes(searchTerm.toLowerCase()))
    : segments

  const highlightMatch = (text: string) => {
    if (!searchTerm) return text
    const regex = new RegExp(`(${searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
    const parts = text.split(regex)
    return parts.map((part, i) =>
      regex.test(part) ? (
        <mark key={i} className="bg-yellow-200 dark:bg-yellow-800 rounded px-0.5">{part}</mark>
      ) : part
    )
  }

  return (
    <div className={cn('flex flex-col h-full min-h-0', className)}>
      {searchable && (
        <div className="p-3 border-b shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search transcript..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 h-8 text-sm"
            />
          </div>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0"
      >
        {segments.length === 0 && !interimText && (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            {isRecording ? 'Listening... start speaking.' : 'No transcript yet.'}
          </div>
        )}

        {filteredSegments.map((segment, i) => {
          const originalIndex = segments.indexOf(segment)
          const isActive = originalIndex === activeIndex
          return (
            <div
              key={`${segment.chunkIndex}-${i}`}
              ref={el => {
                if (el) segmentRefs.current.set(originalIndex, el)
                else segmentRefs.current.delete(originalIndex)
              }}
              onClick={() => onSeek?.(originalIndex === 0 ? 0 : segments[originalIndex - 1].timestamp)}
              className={cn(
                'flex gap-3 text-sm rounded-md px-2 py-1 -mx-2 transition-colors',
                isActive && 'bg-primary/10 border-l-2 border-primary pl-2',
                flashIndex === originalIndex && 'bg-amber-200/60 dark:bg-amber-500/25 ring-1 ring-amber-400/60',
                onSeek && 'cursor-pointer hover:bg-muted/60'
              )}
            >
              <span className={cn(
                'font-mono text-xs mt-0.5 shrink-0',
                isActive ? 'text-primary font-medium' : 'text-muted-foreground'
              )}>
                {formatTimestamp(segment.timestamp)}
              </span>
              <p className={cn('leading-relaxed', isActive && 'font-medium')}>
                {highlightMatch(segment.text)}
              </p>
            </div>
          )
        })}

        {/* Live interim text (what's being spoken right now) */}
        {interimText && (
          <div className="flex gap-3 text-sm">
            <span className="text-muted-foreground font-mono text-xs mt-0.5 shrink-0">
              &bull;&bull;
            </span>
            <p className="leading-relaxed text-muted-foreground italic">{interimText}</p>
          </div>
        )}
      </div>
    </div>
  )
}
