'use client'

import React, { useState } from 'react'
import { cn } from '@/lib/utils'
import { 
  Brain, 
  ChevronDown,
  ChevronRight
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

interface MessageDetailsPanelProps {
  thoughts?: string
  isStreaming?: boolean
  timestamp?: Date
  statusEvents?: Array<{
    stage: 'start' | 'success' | 'error'
    label: string
    message: string
    timestamp?: string
  }>
  className?: string
}

export function MessageDetailsPanel({
  thoughts,
  isStreaming = false,
  statusEvents = [],
  className
}: MessageDetailsPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false)

  // Auto-expand when streaming
  React.useEffect(() => {
    if (isStreaming && (thoughts || statusEvents.length > 0)) {
      setIsExpanded(true)
    }
  }, [isStreaming, thoughts, statusEvents.length])

  const hasThoughts = thoughts && thoughts.trim()

  // Don't render if no content (after hooks to avoid hook order issues)
  if (!thoughts && statusEvents.length === 0) {
    return null
  }

  // Get the current active status (last status event)
  // const currentStatus = statusEvents.length > 0 ? statusEvents[statusEvents.length - 1] : null

  // Get icon for current status
  // const StatusIcon = currentStatus?.stage === 'success' ? Check : 
  //                    currentStatus?.stage === 'error' ? AlertCircle : 
  //                    Loader2

  return (
    <div className={cn("mt-3", className)}>
      {/* Status removed - only show thoughts */}

      {/* Collapsible thoughts section */}
      {hasThoughts && (
        <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 px-2 text-xs w-full justify-start",
                "hover:bg-muted/50 text-muted-foreground hover:text-foreground",
                "transition-all duration-200"
              )}
            >
              {isExpanded ? (
                <ChevronDown className="h-3 w-3 mr-1.5" />
              ) : (
                <ChevronRight className="h-3 w-3 mr-1.5" />
              )}
              <Brain className="h-3 w-3 mr-1.5" />
              <span className="text-[11px]">
                {isExpanded ? 'Hide' : 'Show'} AI reasoning
              </span>
            </Button>
          </CollapsibleTrigger>

          <CollapsibleContent className="mt-2">
            <div className={cn(
              "p-3 rounded-md border border-border/30 bg-muted/20"
            )}>
              <div className={cn(
                "text-[11px] leading-relaxed text-foreground/80",
                "whitespace-pre-wrap break-words"
              )}>
                {thoughts}
                {isStreaming && (
                  <span className="inline-block w-1 h-3 ml-1 bg-primary animate-pulse" />
                )}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

