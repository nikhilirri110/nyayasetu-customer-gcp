'use client'

import React from 'react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Activity, CheckCircle2, AlertTriangle, PlayCircle } from 'lucide-react'

export type StatusEvent = {
  stage: 'start' | 'success' | 'error'
  label: string
  message: string
  timestamp?: string
  args?: unknown
  resultSummary?: string
  error?: string
}

interface LiveStatusFeedProps {
  events: StatusEvent[]
  className?: string
  maxItems?: number
  collapsed?: boolean
}

export function LiveStatusFeed({ events, className, maxItems = 10, collapsed = false }: LiveStatusFeedProps) {
  const visible = events.slice(-maxItems).reverse()

  const colorByStage = (stage: StatusEvent['stage']) => {
    switch (stage) {
      case 'start':
        return 'bg-blue-50 text-blue-700 border-blue-200'
      case 'success':
        return 'bg-green-50 text-green-700 border-green-200'
      case 'error':
        return 'bg-red-50 text-red-700 border-red-200'
      default:
        return 'bg-muted text-foreground'
    }
  }

  const iconByStage = (stage: StatusEvent['stage']) => {
    switch (stage) {
      case 'start':
        return <PlayCircle className="h-3 w-3" />
      case 'success':
        return <CheckCircle2 className="h-3 w-3" />
      case 'error':
        return <AlertTriangle className="h-3 w-3" />
      default:
        return <Activity className="h-3 w-3" />
    }
  }

  return (
    <Card className={cn('p-2 bg-background/70 border-border/60', className)}>
      <div className="flex items-center gap-2 mb-2">
        <Activity className="h-4 w-4" />
        <span className="text-xs font-medium">Live status</span>
        <Badge variant="secondary" className="ml-auto text-[10px]">{events.length}</Badge>
      </div>
      {visible.length === 0 ? (
        <div className="text-xs text-muted-foreground flex items-center gap-2 py-2">
          <Activity className="h-3 w-3" />
          Waiting for activity…
        </div>
      ) : (
        <div className={cn('space-y-1', collapsed && 'max-h-24 overflow-y-auto pr-1')}>
          {visible.map((e, idx) => (
            <div key={idx} className={cn('text-xs rounded-md px-2 py-1 border flex items-start gap-2', colorByStage(e.stage))}>
              <div className="mt-0.5">{iconByStage(e.stage)}</div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium truncate">{e.label}</span>
                  {e.timestamp && (
                    <span className="text-[10px] opacity-70">{new Date(e.timestamp).toLocaleTimeString()}</span>
                  )}
                </div>
                <div className="truncate">{e.message}</div>
                {e.resultSummary && (
                  <div className="text-[10px] opacity-80 truncate">{e.resultSummary}</div>
                )}
                {e.error && (
                  <div className="text-[10px] opacity-80 truncate">{e.error}</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}


