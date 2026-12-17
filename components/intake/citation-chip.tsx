"use client"

import { Quote } from "lucide-react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Citation } from "@/lib/types/intake"

function formatTs(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, "0")}`
}

/**
 * A small "jump to source" affordance rendered next to a citable summary /
 * action item. Clicking it asks the page to scroll the transcript (and seek
 * audio) to the cited moment. Renders nothing when there's no citation.
 */
export function CitationChip({ citation, onJump }: { citation?: Citation | null; onJump?: (c: Citation) => void }) {
  if (!citation?.quote) return null
  const hasLocation = citation.segmentIndex !== undefined
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          disabled={!onJump}
          onClick={() => onJump?.(citation)}
          className="ml-1 inline-flex shrink-0 items-center gap-0.5 rounded border border-border/70 bg-muted/50 px-1 py-0.5 align-middle text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted enabled:hover:text-foreground disabled:cursor-default"
          aria-label="Show transcript source"
        >
          <Quote className="size-2.5" />
          {citation.timestamp !== undefined ? formatTs(citation.timestamp) : "source"}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-xs">
        <span className="italic">&ldquo;{citation.quote}&rdquo;</span>
        {hasLocation && onJump && <span className="mt-1 block text-muted-foreground">Click to jump to the transcript</span>}
      </TooltipContent>
    </Tooltip>
  )
}
