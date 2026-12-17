"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { JSONContent } from "@tiptap/react"
import { toast } from "sonner"
import pb from "@/lib/pocketbase"

export interface EditorDoc {
  id: string
  caseId: string
  userId: string
  title: string
  content: JSONContent
  snippet: string
  created: string
  updated: string
}

export type EditorDocStatus = "loading" | "ready" | "error"
export type EditorSaveState = "saved" | "saving" | "dirty" | "failed"

// The `editor_docs` collection isn't guaranteed to exist yet on every
// deployment (its creation rides the same pending one-time `setup:pb` run as
// the rest of Phase 2.5, see app/dashboard/[caseId]/editor/page.tsx) — every
// PB call here is wrapped so a missing collection fails gracefully.
const NOT_SET_UP_MESSAGE = "Editor isn't set up on this workspace yet"
const SAVE_DEBOUNCE_MS = 1500

function isNotSetUp(error: unknown): boolean {
  const status = (error as { status?: number; response?: { status?: number } } | null)?.status
    ?? (error as { response?: { status?: number } } | null)?.response?.status
  return status === 404
}

export function deriveSnippet(plainText: string): string {
  const trimmed = plainText.trim().replace(/\s+/g, " ")
  return trimmed.length > 160 ? `${trimmed.slice(0, 160)}…` : trimmed
}

/**
 * Loads a single `editor_docs` record and exposes a debounced autosave path
 * for the tiptap editor page. Autosave writes ONLY `{ content, snippet }` —
 * title changes go through `setTitle` (immediate, since it's a deliberate
 * rename action, not a keystroke).
 */
export function useEditorDoc(docId: string | undefined) {
  const [doc, setDoc] = useState<EditorDoc | null>(null)
  const [status, setStatus] = useState<EditorDocStatus>("loading")
  const [saveState, setSaveState] = useState<EditorSaveState>("saved")

  const docIdRef = useRef(docId)
  docIdRef.current = docId

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Bound to the doc it targets at `scheduleSave` time — this is what lets a
  // pending edit survive a docId change (dynamic-route navigation, same
  // hook instance) without ever landing on the wrong record: `flush()`
  // always PATCHes `pending.docId`, never "whatever doc is current now".
  const pendingRef = useRef<{ docId: string; content: JSONContent; snippet: string } | null>(null)
  const savingRef = useRef(false)
  // The promise of whatever save is currently in flight (if any). `flush`
  // awaits this instead of no-op'ing when a save is already running, so a
  // caller doing `await flushSave()` before navigation truly blocks until
  // the in-flight PATCH (and any work it drains afterward) has settled.
  const inFlightRef = useRef<Promise<void> | null>(null)
  // Tracks whether the *current* run of consecutive failures has already
  // toasted, so a stuck save doesn't spam a toast on every retry.
  const failedOnceRef = useRef(false)
  const saveStateRef = useRef(saveState)
  saveStateRef.current = saveState

  const load = useCallback(async () => {
    if (!docId) return
    setStatus("loading")
    try {
      const rec = await pb.collection("editor_docs").getOne<EditorDoc>(docId)
      setDoc(rec)
      setStatus("ready")
      setSaveState("saved")
    } catch (err) {
      console.error("Failed to load editor doc:", err)
      setStatus("error")
      // A 404 here is ambiguous: PocketBase returns the same status whether
      // the `editor_docs` collection itself doesn't exist yet (see the
      // module comment) or the collection exists but this specific record
      // is gone (e.g. deleted in another tab). The list page's `isNotSetUp`
      // can't tell those apart either — it's a bare status check — so
      // rather than guess, use a message that's true either way.
      toast.error(isNotSetUp(err) ? NOT_SET_UP_MESSAGE : "Couldn't load this document")
    }
  }, [docId])

  // Performs the actual PATCH for one pending edit. Split out of `flush` so
  // `flush` can store this call's promise in `inFlightRef` — that's what lets
  // a concurrent `flush()` invocation await the same in-flight save instead
  // of treating `savingRef.current` as "nothing to do here."
  const doSave = useCallback(async (pending: { docId: string; content: JSONContent; snippet: string }) => {
    savingRef.current = true
    setSaveState("saving")
    let failed = false
    try {
      await pb.collection("editor_docs").update(pending.docId, {
        content: pending.content,
        snippet: pending.snippet,
      })
      failedOnceRef.current = false
      setSaveState((prev) => (pendingRef.current ? prev : "saved"))
    } catch (err) {
      failed = true
      console.error("Failed to save editor doc:", err)
      if (!failedOnceRef.current) {
        failedOnceRef.current = true
        toast.error(isNotSetUp(err) ? NOT_SET_UP_MESSAGE : "Failed to save document")
      }
      // Re-queue so a manual retry (or the next edit, via scheduleSave) can
      // pick this back up — but do NOT auto-reschedule a retry. Rescheduling
      // every 1.5s turned one failure into a toast-spamming retry storm; the
      // 'failed' state is now surfaced honestly in the UI instead, and the
      // very next keystroke's scheduleSave() naturally retries.
      if (!pendingRef.current) pendingRef.current = pending
      setSaveState("failed")
    } finally {
      savingRef.current = false
      // Only auto-reschedule the "user kept typing while this save was
      // in-flight, and the debounce timer fired into this no-op window"
      // case — NOT a genuine failure (handled, and intentionally not
      // retried, above).
      if (!failed && pendingRef.current) {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
        saveTimerRef.current = setTimeout(() => { flush() }, SAVE_DEBOUNCE_MS)
      }
    }
  }, [])

  const flush = useCallback(async () => {
    // A save is already running (started by a prior scheduleSave timer or an
    // overlapping flush() call) — wait for it to settle rather than no-op'ing.
    // Without this, `await flushSave()` before navigation could return while
    // the real PATCH was still in flight, racing the navigation against the
    // save it was supposed to guarantee.
    if (inFlightRef.current) {
      await inFlightRef.current
    }

    const pending = pendingRef.current
    if (!pending || savingRef.current) return

    pendingRef.current = null
    const promise = doSave(pending)
    inFlightRef.current = promise
    try {
      await promise
    } finally {
      if (inFlightRef.current === promise) inFlightRef.current = null
    }

    // Drain: more work may have queued up in pendingRef while we awaited
    // above. Two distinct cases land here:
    //  - doSave failed and re-queued the SAME `pending` object (see doSave's
    //    catch block) — that's a genuine failure, and doSave's own policy is
    //    to NOT auto-retry it (avoids a toast-spamming retry storm), so skip.
    //  - scheduleSave() queued a NEW edit (different object) while we were
    //    awaiting — that's fresh work a navigation-triggered flush() must
    //    still capture, so drain it with one more pass.
    if (pendingRef.current && pendingRef.current !== pending && !savingRef.current) {
      await flush()
    }
  }, [doSave])

  useEffect(() => {
    // docId just changed (or this is the first mount). Any edit still
    // sitting in pendingRef belongs to the OLD doc — it carries its own
    // docId, so it's safe to flush fire-and-forget here even though we're
    // about to swap `doc`/`status` out from under it.
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (pendingRef.current) {
      flush()
    }
    pendingRef.current = null
    failedOnceRef.current = false
    setSaveState("saved")
    load()
  }, [load, flush])

  const scheduleSave = useCallback((contentJson: JSONContent, plainText: string) => {
    const id = docIdRef.current
    if (!id) return
    pendingRef.current = { docId: id, content: contentJson, snippet: deriveSnippet(plainText) }
    setSaveState("dirty")
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => { flush() }, SAVE_DEBOUNCE_MS)
  }, [flush])

  const setTitle = useCallback(async (title: string) => {
    const id = docIdRef.current
    if (!id) return
    setDoc((prev) => (prev ? { ...prev, title } : prev))
    try {
      await pb.collection("editor_docs").update(id, { title })
    } catch (err) {
      console.error("Failed to rename document:", err)
      toast.error(isNotSetUp(err) ? NOT_SET_UP_MESSAGE : "Failed to rename document")
      throw err
    }
  }, [])

  // Flush on unmount / tab close. A plain `pb` PATCH won't reliably complete
  // once the page starts unloading, so beforeunload fires a `fetch` with
  // `keepalive: true` directly at the PB REST endpoint (browsers keep
  // keepalive requests alive past unload; `navigator.sendBeacon` can't be
  // used here since it only issues POST and PB updates require PATCH). The
  // pending edit carries its own docId, so this can't fire at the wrong
  // record even if a navigation raced with the unload.
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const pending = pendingRef.current
      if (pending) {
        try {
          fetch(`${pb.baseURL}/api/collections/editor_docs/records/${pending.docId}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              ...(pb.authStore.token ? { Authorization: pb.authStore.token } : {}),
            },
            body: JSON.stringify({ content: pending.content, snippet: pending.snippet }),
            keepalive: true,
          })
        } catch {
          // best effort — nothing to do if this throws synchronously
        }
      }
      // Warn before closing if there's unsaved or unsuccessfully-saved work
      // — the keepalive fetch above is best-effort and the user should know
      // the tab isn't in a clean "saved" state before they leave.
      if (saveStateRef.current === "dirty" || saveStateRef.current === "failed") {
        e.preventDefault()
        e.returnValue = ""
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload)
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      flush()
    }
  }, [flush])

  return { doc, status, saveState, setTitle, scheduleSave, flush }
}
