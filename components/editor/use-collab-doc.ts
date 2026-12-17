"use client"

// Client half of realtime co-editing (unified-docs spec §3): owns the Y.Doc +
// HocuspocusProvider lifecycle for one docId and reports connection state.
// When NEXT_PUBLIC_COLLAB_URL is unset — or auth/connection fails — the
// editor falls back to the legacy single-user autosave path, so collab is
// always an enhancement, never a requirement.

import { useEffect, useMemo, useState } from "react"
import * as Y from "yjs"
import { HocuspocusProvider } from "@hocuspocus/provider"
import pb from "@/lib/pocketbase"
import { useUser } from "@/components/user-context"

export type CollabStatus = "connecting" | "connected" | "offline" | "failed"

const COLLAB_URL = process.env.NEXT_PUBLIC_COLLAB_URL

export function collabEnabled(): boolean {
  return !!COLLAB_URL
}

const CURSOR_COLORS = [
  "#e8590c",
  "#0ca678",
  "#1971c2",
  "#9c36b5",
  "#e64980",
  "#2f9e44",
  "#f08c00",
  "#6741d9",
]

export function colorForUser(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length]
}

export interface CollabUser {
  id: string
  name: string
  color: string
}

export interface CollabState {
  provider: HocuspocusProvider | null
  status: CollabStatus
  user: CollabUser
}

export function useCollabDoc(docId: string | undefined): CollabState {
  const { user } = useUser()
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null)
  const [status, setStatus] = useState<CollabStatus>("connecting")

  const collabUser = useMemo<CollabUser>(() => {
    const id = user?.id ?? "anon"
    return { id, name: user?.name || user?.email || "Someone", color: colorForUser(id) }
  }, [user?.id, user?.name, user?.email])

  useEffect(() => {
    if (!docId || !COLLAB_URL) {
      setProvider(null)
      setStatus("failed")
      return
    }
    setStatus("connecting")
    const ydoc = new Y.Doc()
    // Until the provider has synced once, the local Y.Doc is EMPTY — binding
    // the editor to it would show a blank page over a doc that has content.
    // So a close before any successful sync (collab server down/unreachable)
    // is a permanent fallback to local autosave for this mount, not "offline".
    let syncedOnce = false
    const p = new HocuspocusProvider({
      url: COLLAB_URL,
      name: docId,
      document: ydoc,
      token: () => pb.authStore.token || "",
      onSynced: () => {
        syncedOnce = true
      },
      onStatus: ({ status: s }) => {
        setStatus((prev) => (prev === "failed" ? prev : s === "connected" ? "connected" : "offline"))
      },
      onAuthenticationFailed: () => {
        // Bad/expired token or no case access: permanently fall back to
        // local editing for this mount.
        setStatus("failed")
      },
      onClose: () => {
        setStatus((prev) => (prev === "failed" ? prev : syncedOnce ? "offline" : "failed"))
      },
    })
    setProvider(p)
    return () => {
      p.destroy()
      ydoc.destroy()
      setProvider(null)
    }
  }, [docId])

  // Broadcast who we are for cursors/presence.
  useEffect(() => {
    if (!provider) return
    provider.setAwarenessField("user", collabUser)
  }, [provider, collabUser])

  return { provider, status, user: collabUser }
}
