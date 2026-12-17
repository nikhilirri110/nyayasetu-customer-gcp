"use client"

// Actionable artifacts checklist for a completed intake session (intake
// citations + artifacts spec, 2026-07-17). Reads intake_items live (PB
// realtime), groups them by type, lets the team check items off, and jumps to
// the transcript citation behind each item.

import { useCallback, useEffect, useMemo, useState } from "react"
import { CalendarClock, CheckSquare, ListTodo, Loader2, Users } from "lucide-react"
import { toast } from "sonner"
import { Checkbox } from "@/components/ui/checkbox"
import { CitationChip } from "@/components/intake/citation-chip"
import { INTAKE_ITEM_GROUPS, type Citation, type IntakeItem, type IntakeItemType } from "@/lib/types/intake"
import pb from "@/lib/pocketbase"
import { cn } from "@/lib/utils"

const GROUP_ICON: Record<IntakeItemType, typeof CalendarClock> = {
  deadline: CalendarClock,
  follow_up: ListTodo,
  task: CheckSquare,
  party: Users,
}

function isNotSetUp(err: unknown): boolean {
  const status =
    (err as { status?: number; response?: { status?: number } } | null)?.status ??
    (err as { response?: { status?: number } } | null)?.response?.status
  return status === 404
}

function formatDue(raw: string): string {
  if (!raw) return ""
  // ISO (YYYY-MM-DD) → locale date; otherwise the verbatim phrase.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00`)
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
  }
  return raw
}

export function ActionItemsPanel({
  sessionId,
  onJump,
}: {
  sessionId: string
  onJump?: (citation: Citation) => void
}) {
  const [items, setItems] = useState<IntakeItem[] | null>(null)

  const load = useCallback(async () => {
    try {
      const rows = await pb.collection("intake_items").getFullList<IntakeItem>({
        filter: pb.filter("sessionId = {:sessionId}", { sessionId }),
        sort: "type,order",
      })
      setItems(rows)
    } catch (err) {
      setItems([])
      // A 404 just means intake_items isn't provisioned yet (pre setup:pb) —
      // expected, degrade silently. Only real failures are worth surfacing.
      if (!isNotSetUp(err)) {
        console.error("Failed to load action items:", err)
        toast.error("Couldn't load action items")
      }
    }
  }, [sessionId])

  useEffect(() => {
    load()
    let cancelled = false
    let unsub: (() => void) | undefined
    pb.collection("intake_items")
      .subscribe("*", (e) => {
        if ((e.record as { sessionId?: string }).sessionId === sessionId) load()
      })
      .then((u) => {
        // Unmounted before subscribe resolved — tear down, don't leak.
        if (cancelled) u()
        else unsub = u
      })
      .catch(() => {})
    return () => {
      cancelled = true
      unsub?.()
    }
  }, [sessionId, load])

  const toggle = useCallback(async (item: IntakeItem) => {
    const next = item.status === "done" ? "open" : "done"
    // Optimistic update; realtime/reload reconciles.
    setItems((prev) => prev?.map((i) => (i.id === item.id ? { ...i, status: next } : i)) ?? prev)
    try {
      await pb.collection("intake_items").update(item.id, { status: next })
    } catch (err) {
      console.error("Failed to update action item:", err)
      toast.error("Couldn't update item")
      load()
    }
  }, [load])

  const grouped = useMemo(() => {
    const map = new Map<IntakeItemType, IntakeItem[]>()
    for (const it of items ?? []) {
      map.set(it.type, [...(map.get(it.type) ?? []), it])
    }
    return map
  }, [items])

  const total = items?.length ?? 0
  const done = items?.filter((i) => i.status === "done").length ?? 0

  if (items === null) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (total === 0) return null

  return (
    <div>
      <div className="mb-2 flex items-center justify-between border-b pb-2">
        <h3 className="text-sm font-semibold">Action Items</h3>
        <span className="text-xs text-muted-foreground">{done}/{total} done</span>
      </div>
      <div className="space-y-4">
        {INTAKE_ITEM_GROUPS.map(({ type, label }) => {
          const group = grouped.get(type)
          if (!group?.length) return null
          const Icon = GROUP_ICON[type]
          return (
            <div key={type}>
              <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Icon className="size-3.5" />
                {label}
                <span className="text-muted-foreground/70">({group.length})</span>
              </h4>
              <ul className="space-y-1">
                {group.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-muted/50">
                    <Checkbox
                      checked={item.status === "done"}
                      onCheckedChange={() => toggle(item)}
                      className="mt-0.5 shrink-0"
                      aria-label={`Mark "${item.title}" ${item.status === "done" ? "open" : "done"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className={cn("text-sm", item.status === "done" && "text-muted-foreground line-through")}>
                          {item.title}
                        </span>
                        {item.type === "deadline" && item.dueDate && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            {formatDue(item.dueDate)}
                          </span>
                        )}
                        <CitationChip citation={item.citation} onJump={onJump} />
                      </div>
                      {item.detail && (
                        <p className={cn("text-xs text-muted-foreground", item.status === "done" && "line-through")}>
                          {item.detail}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </div>
  )
}
