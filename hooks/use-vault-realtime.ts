"use client"

/**
 * Keep a vault view honest while someone else is changing it.
 *
 * Both the files drawer and the vault page used to fetch once and then go stale:
 * a folder the assistant created, or a file a collaborator uploaded, stayed
 * invisible until the view was closed and reopened. This subscribes to the
 * `documents` collection for one case and drives the caller's OWN refetch.
 *
 * Refetching through the caller's existing load path — rather than patching rows
 * in place — is deliberate. The vault table carries selection, sorting and
 * optimistic-delete state that surgical row patching would fight with, and the
 * debounce means an agent moving five files costs about one refetch, not five.
 */

import { useEffect, useRef, useState } from "react"
import pb from "@/lib/pocketbase"

/** How long a changed row stays highlighted. */
const HIGHLIGHT_MS = 1600

/** Coalescing window for bursts of writes (an agent moving a batch of files). */
const DEBOUNCE_MS = 250

export function useVaultRealtime(
  caseId: string | undefined,
  onChange: () => void,
  opts: { enabled?: boolean } = {}
): Set<string> {
  const enabled = opts.enabled ?? true
  const [changedIds, setChangedIds] = useState<Set<string>>(() => new Set())

  // Held in a ref so callers don't have to memoize their refetch to avoid
  // tearing down and re-establishing the subscription on every render.
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (!enabled || !caseId) return

    let cancelled = false
    let unsubscribe: (() => void) | null = null
    let debounce: ReturnType<typeof setTimeout> | null = null
    const expiries: Array<ReturnType<typeof setTimeout>> = []

    pb.collection("documents")
      .subscribe(
        "*",
        (event: { action: string; record?: { id?: string } }) => {
          if (cancelled) return
          const id = event.record?.id
          if (!id) return

          setChangedIds((prev) => {
            const next = new Set(prev)
            next.add(id)
            return next
          })
          expiries.push(
            setTimeout(() => {
              if (cancelled) return
              setChangedIds((prev) => {
                if (!prev.has(id)) return prev
                const next = new Set(prev)
                next.delete(id)
                return next
              })
            }, HIGHLIGHT_MS)
          )

          if (debounce) clearTimeout(debounce)
          debounce = setTimeout(() => {
            if (!cancelled) onChangeRef.current()
          }, DEBOUNCE_MS)
        },
        { filter: `caseId="${caseId}"` }
      )
      .then((unsub) => {
        // subscribe() resolves asynchronously — if the effect was already torn
        // down we'd otherwise leak a live subscription for a case nobody is
        // looking at.
        if (cancelled) unsub()
        else unsubscribe = unsub
      })
      .catch((error) => console.error("Failed to subscribe to vault changes:", error))

    return () => {
      cancelled = true
      if (debounce) clearTimeout(debounce)
      expiries.forEach(clearTimeout)
      unsubscribe?.()
    }
  }, [caseId, enabled])

  return changedIds
}
