"use client"

/**
 * The user's notification inbox: initial load plus live updates.
 *
 * The `notifications` collection has existed (and been written to by
 * lib/doc-comments.ts) without anything ever reading it. This is the read side.
 *
 * Rows are patched in place rather than refetched — unlike the vault, the list
 * has no selection or sort state to fight with, and a refetch per incoming
 * notification would be wasteful for what is usually a single-row change.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import pb from "@/lib/pocketbase"
import {
  actionRequired,
  badgeCount,
  byNewest,
  dismissable,
  type NotificationRecord,
} from "@/lib/notifications/notification-selectors"

/** Enough to cover any realistic inbox without paginating the panel. */
const PAGE_SIZE = 50

export function useNotifications() {
  const [items, setItems] = useState<NotificationRecord[]>([])
  const [loading, setLoading] = useState(true)
  // Guards against a realtime event landing after unmount / auth change.
  const mounted = useRef(true)

  const userId = pb.authStore.record?.id

  const load = useCallback(async () => {
    if (!userId) {
      setItems([])
      setLoading(false)
      return
    }
    try {
      const list = await pb.collection("notifications").getList<NotificationRecord>(1, PAGE_SIZE, {
        filter: `user_id = "${userId}"`,
        sort: "-created",
      })
      if (mounted.current) setItems(list.items)
    } catch {
      // An unreachable PocketBase must not break the sidebar; the badge just
      // stays empty until the next load.
      if (mounted.current) setItems([])
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    mounted.current = true
    void load()
    return () => {
      mounted.current = false
    }
  }, [load])

  useEffect(() => {
    if (!userId) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false

    void pb
      .collection("notifications")
      .subscribe<NotificationRecord>("*", (e) => {
        if (!mounted.current) return
        setItems((prev) => {
          if (e.action === "delete") return prev.filter((n) => n.id !== e.record.id)
          const without = prev.filter((n) => n.id !== e.record.id)
          return [e.record, ...without].sort(byNewest).slice(0, PAGE_SIZE)
        })
      })
      .then((fn) => {
        if (cancelled) void fn()
        else unsubscribe = fn
      })
      .catch(() => {
        // Realtime is an enhancement — the initial load already populated the
        // panel, so a failed subscription degrades to "not live" rather than broken.
      })

    return () => {
      cancelled = true
      void unsubscribe?.()
    }
  }, [userId])

  /** "Got it" on a mandatory notice. Also marks it read, so it stops counting. */
  const acknowledge = useCallback(async (id: string) => {
    const now = new Date().toISOString()
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, acknowledgedAt: now, readAt: n.readAt || now } : n)))
    try {
      await pb.collection("notifications").update(id, { acknowledgedAt: now, readAt: now })
    } catch {
      void load() // put the real state back if the write lost
    }
  }, [load])

  /** `×` on an ordinary notice — deletes it; the user owns their own inbox. */
  const dismiss = useCallback(async (id: string) => {
    const previous = items
    setItems((prev) => prev.filter((n) => n.id !== id))
    try {
      await pb.collection("notifications").delete(id)
    } catch {
      setItems(previous)
    }
  }, [items])

  /**
   * Called when the panel opens. Only touches ordinary unread notices —
   * mandatory ones must be acknowledged explicitly, so merely opening the
   * panel must not clear them.
   */
  const markVisibleRead = useCallback(async () => {
    const now = new Date().toISOString()
    const targets = items.filter((n) => !n.mandatory && !n.readAt)
    if (!targets.length) return
    setItems((prev) => prev.map((n) => (targets.some((t) => t.id === n.id) ? { ...n, readAt: now } : n)))
    await Promise.all(
      targets.map((n) => pb.collection("notifications").update(n.id, { readAt: now }).catch(() => {}))
    )
  }, [items])

  /**
   * Header "Clear all" — removes every dismissable notice in one action.
   * Mandatory (action-required) notices are untouched; they can only be
   * cleared by acknowledging them individually.
   */
  const clearAll = useCallback(async () => {
    const targets = dismissable(items)
    if (!targets.length) return
    const previous = items
    setItems((prev) => prev.filter((n) => !targets.some((t) => t.id === n.id)))
    try {
      await Promise.all(targets.map((n) => pb.collection("notifications").delete(n.id)))
    } catch {
      setItems(previous)
    }
  }, [items])

  return {
    items,
    loading,
    actionRequired: actionRequired(items),
    dismissable: dismissable(items),
    badgeCount: badgeCount(items),
    acknowledge,
    dismiss,
    clearAll,
    markVisibleRead,
    reload: load,
  }
}
