"use client"

import { useState, useRef, useEffect } from 'react'
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SuggestionCard } from './suggestion-card'
import type { SuggestionCard as SuggestionCardType } from '@/lib/types/intake'

interface CardPanelProps {
  cards: SuggestionCardType[]
  onDismiss?: (id: string) => void
  isGenerating?: boolean
  className?: string
}

export function CardPanel({ cards, onDismiss, isGenerating, className }: CardPanelProps) {
  const [showDismissed, setShowDismissed] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const prevCardCountRef = useRef(0)

  const activeCards = cards.filter(c => c.status === 'active')
  const dismissedCards = cards.filter(c => c.status === 'dismissed')

  // Auto-scroll when new cards arrive
  useEffect(() => {
    if (activeCards.length > prevCardCountRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
    prevCardCountRef.current = activeCards.length
  }, [activeCards.length])

  return (
    <div className={cn('flex flex-col h-full min-h-0', className)}>
      <div className="p-3 border-b flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">AI Suggestions</h3>
          {activeCards.length > 0 && (
            <span className="text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">
              {activeCards.length}
            </span>
          )}
        </div>
        {isGenerating && (
          <span className="text-xs text-muted-foreground animate-pulse">Analyzing...</span>
        )}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
        {activeCards.length === 0 && !isGenerating && (
          <div className="flex items-center justify-center h-24 text-muted-foreground text-sm text-center">
            AI suggestions will appear here as the conversation progresses.
          </div>
        )}

        {activeCards.map(card => (
          <SuggestionCard key={card.id} card={card} onDismiss={onDismiss} />
        ))}

        {dismissedCards.length > 0 && (
          <div className="pt-2">
            <button
              onClick={() => setShowDismissed(!showDismissed)}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
            >
              {showDismissed ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              Dismissed ({dismissedCards.length})
            </button>

            {showDismissed && (
              <div className="mt-2 space-y-2">
                {dismissedCards.map(card => (
                  <SuggestionCard key={card.id} card={card} compact />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
