'use client'

import React, { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronDown, ChevronRight, Brain, LoaderCircleIcon } from 'lucide-react'
import { ShimmeringText } from './ui/shadcn-io/shimmering-text'

interface ThoughtsDisplayProps {
  thoughts: string
  isStreaming: boolean
  className?: string
}

export function ThoughtsDisplay({ thoughts, isStreaming, className }: ThoughtsDisplayProps) {
  const [isOpen, setIsOpen] = useState(false)

  // Debug logging
  console.log('ThoughtsDisplay render:', { thoughts, isStreaming, hasThoughts: !!thoughts?.trim() })

  // Auto-collapse when streaming ends and we have thoughts
  useEffect(() => {
    if (!isStreaming && thoughts && thoughts.trim()) {
      // Auto-collapse after a short delay
      const timer = setTimeout(() => {
        setIsOpen(false)
      }, 2000)
      return () => clearTimeout(timer)
    }
  }, [isStreaming, thoughts])

  // Don't render if no thoughts
  if (!thoughts || !thoughts.trim()) {
    console.log('ThoughtsDisplay: No thoughts to display')
    return null
  }

  return (
    <div className={cn("mt-3", className)}>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              "h-auto p-2 text-xs font-normal text-muted-foreground/70 hover:text-muted-foreground/90",
              "bg-muted/30 hover:bg-muted/50 transition-all duration-200",
              "flex items-center gap-2 rounded-md border border-border/50"
            )}
          >
            {isOpen ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
            {isStreaming ? (
              <>
              <LoaderCircleIcon className="h-3 w-3 animate-spin" />
              <ShimmeringText text="Thinking..." className="text-xs text-muted-foreground/80 leading-relaxed" />
              <div className="flex space-x-1">
                <div className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-pulse" />
                <div className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-pulse" style={{ animationDelay: '0.1s' }} />
                <div className="w-1.5 h-1.5 bg-muted-foreground/50 rounded-full animate-pulse" style={{ animationDelay: '0.2s' }} />
              </div>
              </>
            ):
            <>
            <Brain className="h-3 w-3" />
            <span>AI Thoughts</span>
            </>
            }
          </Button>
        </CollapsibleTrigger>
        
        <CollapsibleContent className="mt-2">
          <div className={cn(
            "text-xs text-muted-foreground/80 leading-relaxed",
            "bg-muted/20 border border-border/30 rounded-md p-3",
            "font-mono whitespace-pre-wrap break-words"
          )}>
            {thoughts}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
