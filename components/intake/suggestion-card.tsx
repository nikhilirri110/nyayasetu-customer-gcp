"use client"

import { X, AlertTriangle, Info, MessageSquare, Flag } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { SuggestionCard as SuggestionCardType, CardType } from '@/lib/types/intake'
import { CARD_TYPE_CONFIG } from '@/lib/types/intake'

interface SuggestionCardProps {
  card: SuggestionCardType
  onDismiss?: (id: string) => void
  compact?: boolean
}

const CARD_ICONS: Record<CardType, React.ReactNode> = {
  missing_info: <Info className="h-4 w-4" />,
  legal_issue: <AlertTriangle className="h-4 w-4" />,
  follow_up: <MessageSquare className="h-4 w-4" />,
  red_flag: <Flag className="h-4 w-4" />,
}

export function SuggestionCard({ card, onDismiss, compact }: SuggestionCardProps) {
  const config = CARD_TYPE_CONFIG[card.type]
  const isDismissed = card.status === 'dismissed'

  return (
    <div
      className={cn(
        'rounded-lg border p-3 transition-all',
        config.bgColor,
        config.borderColor,
        isDismissed && 'opacity-50'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <span className={cn('mt-0.5 shrink-0', config.color)}>
            {CARD_ICONS[card.type]}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className={cn('text-xs font-medium', config.color)}>
                {config.label}
              </span>
            </div>
            <p className="text-sm font-medium leading-tight">{card.title}</p>
            {!compact && <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{card.body}</p>}
          </div>
        </div>
        {!isDismissed && onDismiss && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 opacity-60 hover:opacity-100"
            onClick={() => onDismiss(card.id)}
          >
            <X className="h-3 w-3" />
          </Button>
        )}
      </div>
    </div>
  )
}
