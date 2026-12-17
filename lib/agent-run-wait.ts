// Await a background agent_runs record reaching a terminal status, via
// PocketBase realtime with a polling fallback. Used by the doc view's
// AI features (doc_check / doc_edit) whose results land in content_json.

import type PocketBase from "pocketbase"

export interface RunOutcome {
  status: string
  contentJson: unknown
  error?: string
}

const TERMINAL = new Set(["completed", "failed", "cancelled"])

export async function awaitRunCompletion(
  pb: PocketBase,
  runId: string,
  {
    timeoutMs = 240_000,
    pollMs = 5_000,
    signal,
  }: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal } = {}
): Promise<RunOutcome> {
  if (signal?.aborted) throw new Error("Aborted")
  const read = async (): Promise<RunOutcome | null> => {
    const rec = (await pb
      .collection("agent_runs")
      .getOne(runId, { fields: "id,status,content_json,error" })) as unknown as {
      status: string
      content_json: unknown
      error?: string
    }
    return TERMINAL.has(rec.status)
      ? { status: rec.status, contentJson: rec.content_json, error: rec.error }
      : null
  }

  const immediate = await read()
  if (immediate) return immediate

  return new Promise<RunOutcome>((resolve, reject) => {
    let done = false
    let unsubscribe: (() => void) | undefined
    let pollTimer: ReturnType<typeof setInterval> | undefined
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined

    const finish = (outcome: RunOutcome | Error) => {
      if (done) return
      done = true
      unsubscribe?.()
      if (pollTimer) clearInterval(pollTimer)
      if (timeoutTimer) clearTimeout(timeoutTimer)
      signal?.removeEventListener("abort", onAbort)
      if (outcome instanceof Error) reject(outcome)
      else resolve(outcome)
    }

    // Caller went away (component unmounted, doc switched): stop the realtime
    // subscription + poll immediately instead of running out the full timeout.
    const onAbort = () => finish(new Error("Aborted"))
    signal?.addEventListener("abort", onAbort, { once: true })

    pb.collection("agent_runs")
      .subscribe(runId, (e) => {
        const rec = e.record as unknown as { status: string; content_json: unknown; error?: string }
        if (TERMINAL.has(rec.status)) {
          finish({ status: rec.status, contentJson: rec.content_json, error: rec.error })
        }
      })
      .then((un) => {
        unsubscribe = un
        if (done) un()
      })
      .catch(() => {
        // realtime unavailable — polling below carries it
      })

    pollTimer = setInterval(async () => {
      try {
        const outcome = await read()
        if (outcome) finish(outcome)
      } catch {
        // transient read failure — keep polling
      }
    }, pollMs)

    timeoutTimer = setTimeout(() => finish(new Error("Timed out waiting for the run to finish")), timeoutMs)
  })
}
