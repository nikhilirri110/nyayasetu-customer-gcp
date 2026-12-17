"use client"

/**
 * Live stage strip for an in-flight intake run. Mirrors the lookup the
 * intake page's stall detector uses (`kind = "intake" && ref_id = "{sessionId}"`)
 * and subscribes to the found run's realtime updates to reflect
 * `progress.stage` (written by agent-worker/src/jobs/intake.ts) as it moves
 * through transcribing/extracting -> summarizing -> merging -> done.
 *
 * Renders nothing when there's no active run, no readable stage, or on any
 * lookup error — the page's generic "Processing..." indicator is the
 * fallback in all of those cases. Once the run reaches a terminal status
 * this hides itself; the session's own realtime subscription is what flips
 * the page out of the processing state.
 */
import * as React from "react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import pb from "@/lib/pocketbase"

type IntakeStage =
  | "transcribing"
  | "extracting"
  | "summarizing"
  | "merging"
  | "done"

type IntakeRunRecord = {
  id: string
  status: string
  progress?: { stage?: IntakeStage }
}

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"])

interface RunStageIndicatorProps {
  sessionId: string
}

export function RunStageIndicator({ sessionId }: RunStageIndicatorProps) {
  const [stage, setStage] = React.useState<IntakeStage | null>(null)
  const [hidden, setHidden] = React.useState(false)
  // Remember whether step 1 was "transcribing" or "extracting" so its label
  // stays correct once the run has moved past that stage.
  const step1KindRef = React.useRef<"transcribing" | "extracting" | null>(
    null
  )

  React.useEffect(() => {
    let cancelled = false
    let unsub: (() => void) | null = null

    const rememberStep1Kind = (s: IntakeStage | null | undefined) => {
      if (s === "transcribing" || s === "extracting") {
        step1KindRef.current = s
      }
    }

    async function init() {
      try {
        const res = await pb.collection("agent_runs").getList<IntakeRunRecord>(
          1,
          1,
          {
            filter: `kind = "intake" && ref_id = "${sessionId}" && (status = "queued" || status = "running")`,
            sort: "-created",
          }
        )
        const run = res.items[0]
        if (cancelled) return
        if (!run) {
          setHidden(true)
          return
        }

        rememberStep1Kind(run.progress?.stage)
        setStage(run.progress?.stage ?? null)
        if (TERMINAL_STATUSES.has(run.status)) {
          setHidden(true)
        }

        unsub = await pb
          .collection("agent_runs")
          .subscribe<IntakeRunRecord>(run.id, (e) => {
            if (cancelled) return
            const rec = e.record
            if (TERMINAL_STATUSES.has(rec.status)) {
              setHidden(true)
              return
            }
            rememberStep1Kind(rec.progress?.stage)
            setStage(rec.progress?.stage ?? null)
          })
      } catch {
        if (!cancelled) setHidden(true)
      }
    }

    init()

    return () => {
      cancelled = true
      if (unsub) unsub()
    }
  }, [sessionId])

  if (hidden || !stage) return null

  const step1Label =
    step1KindRef.current === "transcribing"
      ? "Transcribing audio"
      : step1KindRef.current === "extracting"
        ? "Reading documents"
        : "Reading"

  const steps = [
    { key: "step1", label: step1Label },
    { key: "step2", label: "Summarizing" },
    { key: "step3", label: "Merging case summary" },
  ] as const

  // doneCount: how many steps (1-indexed) are fully complete.
  // activeIndex: 0-based index of the in-progress step, or -1 once all done.
  let doneCount = 0
  let activeIndex = 0
  switch (stage) {
    case "transcribing":
    case "extracting":
      doneCount = 0
      activeIndex = 0
      break
    case "summarizing":
      doneCount = 1
      activeIndex = 1
      break
    case "merging":
      doneCount = 2
      activeIndex = 2
      break
    case "done":
      doneCount = 3
      activeIndex = -1
      break
  }

  return (
    <div
      className="flex items-center gap-2"
      role="status"
      aria-live="polite"
    >
      {steps.map((step, i) => {
        const isDone = i < doneCount
        const isActive = i === activeIndex
        return (
          <React.Fragment key={step.key}>
            {i > 0 && (
              <div
                className={cn(
                  "h-px w-6 shrink-0",
                  i <= doneCount ? "bg-primary" : "bg-muted-foreground/30"
                )}
              />
            )}
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
                  isDone
                    ? "bg-primary ring-primary"
                    : isActive
                      ? "ring-primary"
                      : "ring-muted-foreground/30"
                )}
              >
                {isDone ? (
                  <Check className="h-2.5 w-2.5 text-primary-foreground" />
                ) : isActive ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                ) : null}
              </span>
              <span
                className={cn(
                  "text-xs whitespace-nowrap",
                  isDone
                    ? "text-foreground"
                    : isActive
                      ? "text-foreground font-medium"
                      : "text-muted-foreground"
                )}
              >
                {step.label}
              </span>
            </div>
          </React.Fragment>
        )
      })}
    </div>
  )
}
