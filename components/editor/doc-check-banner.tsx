"use client"

// Proactive Haiku doc check (unified-docs spec §4): fires once per
// content-version when a doc opens, then renders a dismissible "LISA noticed
// N issues" banner expanding into the issue list. Dismissal is remembered per
// (doc, content hash) for the session, so reopening an unchanged doc stays
// quiet.

import * as React from "react"
import { AlertTriangle, ChevronDown, Sparkles, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { awaitRunCompletion } from "@/lib/agent-run-wait"
import pb from "@/lib/pocketbase"
import { cn } from "@/lib/utils"

export interface DocCheckIssue {
  severity: "high" | "medium" | "low"
  title: string
  detail: string
  quote: string
}

const SEVERITY_STYLE: Record<DocCheckIssue["severity"], string> = {
  high: "bg-destructive",
  medium: "bg-amber-500",
  low: "bg-muted-foreground",
}

interface DocCheckBannerProps {
  docId: string
  /** Cheap hash of the doc content at load — the check dedupe key. */
  contentHash: string
  /** Prefill the Ask-LISA bar with a fix instruction for this issue. */
  onFix?: (issue: DocCheckIssue) => void
}

export function DocCheckBanner({ docId, contentHash, onFix }: DocCheckBannerProps) {
  const [issues, setIssues] = React.useState<DocCheckIssue[] | null>(null)
  const [expanded, setExpanded] = React.useState(false)
  const [dismissed, setDismissed] = React.useState(false)
  const startedRef = React.useRef<string | null>(null)

  const dismissKey = `doc-check-dismissed:${docId}:${contentHash}`

  React.useEffect(() => {
    if (!docId || !contentHash) return
    if (startedRef.current === contentHash) return
    startedRef.current = contentHash
    setIssues(null)
    setDismissed(typeof sessionStorage !== "undefined" && sessionStorage.getItem(dismissKey) === "1")

    const aborter = new AbortController()
    void (async () => {
      try {
        // Two attempts: the route dedupes onto an already-active check, which
        // may be for OLDER content. If the awaited result's hash doesn't
        // match ours, that stale run has now finished — ask once more so the
        // current content actually gets checked (previously it silently never
        // was until the next edit).
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = await fetch("/api/docs/check", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${pb.authStore.token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ docId, contentHash }),
          })
          if (!res.ok) return
          const data = await res.json()
          if (aborter.signal.aborted) return
          if (data.cached?.issues) {
            setIssues(data.cached.issues as DocCheckIssue[])
            return
          }
          if (!data.runId) return
          const outcome = await awaitRunCompletion(pb, data.runId, { signal: aborter.signal })
          if (aborter.signal.aborted || outcome.status !== "completed") return
          const content = outcome.contentJson as { issues?: DocCheckIssue[]; contentHash?: string } | null
          if (!content?.issues) return
          if (!content.contentHash || content.contentHash === contentHash) {
            setIssues(content.issues)
            return
          }
          // Hash mismatch → loop for one retry against current content.
        }
      } catch {
        // proactive check is best-effort — never bother the user with failures
      }
    })()
    return () => {
      aborter.abort()
    }
  }, [docId, contentHash, dismissKey])

  if (dismissed || !issues?.length) return null

  return (
    <div className="shrink-0 border-b bg-amber-500/8 px-3 py-1.5 text-xs">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium"
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="truncate">
            LISA noticed {issues.length} {issues.length === 1 ? "issue" : "issues"} in this document
          </span>
          <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", expanded && "rotate-180")} />
        </button>
        <Button
          variant="ghost"
          size="icon"
          className="size-5 shrink-0"
          aria-label="Dismiss issues"
          onClick={() => {
            setDismissed(true)
            try {
              sessionStorage.setItem(dismissKey, "1")
            } catch {
              // storage unavailable — dismissal just won't persist
            }
          }}
        >
          <X className="size-3" />
        </Button>
      </div>
      {expanded && (
        <ul className="mt-1.5 space-y-1.5 pb-1">
          {issues.map((issue, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", SEVERITY_STYLE[issue.severity])} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{issue.title}</p>
                {issue.detail && <p className="text-muted-foreground">{issue.detail}</p>}
                {issue.quote && <p className="mt-0.5 truncate italic text-muted-foreground">&ldquo;{issue.quote}&rdquo;</p>}
              </div>
              {onFix && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 shrink-0 gap-1 px-1.5 text-[11px]"
                  onClick={() => onFix(issue)}
                >
                  <Sparkles className="size-3" />
                  Fix with LISA
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
