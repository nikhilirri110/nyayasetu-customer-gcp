"use client"

// Stacked live-presence avatars for the doc view (unified-docs spec §3):
// everyone with the doc open, from Yjs awareness. Tooltip shows name +
// whether they're actively editing (they have a cursor placed) or viewing.

import * as React from "react"
import type { HocuspocusProvider } from "@hocuspocus/provider"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

interface PresenceUser {
  id: string
  name: string
  color: string
  editing: boolean
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

export function PresenceAvatars({ provider, selfId }: { provider: HocuspocusProvider | null; selfId: string }) {
  const [users, setUsers] = React.useState<PresenceUser[]>([])

  React.useEffect(() => {
    if (!provider) {
      setUsers([])
      return
    }
    const awareness = provider.awareness
    if (!awareness) return
    const read = () => {
      const seen = new Map<string, PresenceUser>()
      for (const state of awareness.getStates().values()) {
        const u = (state as { user?: { id?: string; name?: string; color?: string }; cursor?: unknown }).user
        if (!u?.id) continue
        const existing = seen.get(u.id)
        const editing = !!(state as { cursor?: unknown }).cursor || !!existing?.editing
        seen.set(u.id, {
          id: u.id,
          name: u.name ?? "Someone",
          color: u.color ?? "#999999",
          editing,
        })
      }
      setUsers([...seen.values()])
    }
    read()
    awareness.on("change", read)
    return () => {
      awareness.off("change", read)
    }
  }, [provider])

  const others = users.filter((u) => u.id !== selfId)
  if (!others.length) return null

  return (
    <div className="flex items-center -space-x-1.5" aria-label={`${others.length} other people in this document`}>
      {others.slice(0, 5).map((u) => (
        <Tooltip key={u.id}>
          <TooltipTrigger asChild>
            <Avatar className="size-6 border-2 border-background" style={{ backgroundColor: u.color }}>
              <AvatarFallback className="bg-transparent text-[10px] font-semibold text-white">
                {initials(u.name)}
              </AvatarFallback>
            </Avatar>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            {u.name} · {u.editing ? "editing" : "viewing"}
          </TooltipContent>
        </Tooltip>
      ))}
      {others.length > 5 && (
        <span className="pl-2 text-xs text-muted-foreground">+{others.length - 5}</span>
      )}
    </div>
  )
}
