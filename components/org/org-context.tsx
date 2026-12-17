"use client"

import * as React from "react"
import { pb } from "@/lib/pocketbase"
import type { Organization, OrgMembership, OrgRole } from "@/lib/org/types"

/**
 * The caller's firm, loaded once and shared.
 *
 * `org: null` is the NORMAL state, not an error — every deployment that existed
 * before v4 has no organizations in it, and every surface that reads this has to
 * render the personal experience without complaining. Nothing here throws or
 * toasts on a missing firm.
 */

export interface SeatUsage {
  seats: number
  active: number
  invited: number
  available: number
}

export interface OrgBudget {
  spend: number
  budget: number | null
  period: string
  overBudget: boolean
}

interface OrgContextValue {
  org: Organization | null
  role: OrgRole | null
  membership: OrgMembership | null
  seats: SeatUsage | null
  budget: OrgBudget | null
  isAdmin: boolean
  loading: boolean
  refresh: () => Promise<void>
}

const OrgContext = React.createContext<OrgContextValue | null>(null)

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<Omit<OrgContextValue, "refresh">>({
    org: null,
    role: null,
    membership: null,
    seats: null,
    budget: null,
    isAdmin: false,
    loading: true,
  })

  const refresh = React.useCallback(async () => {
    if (!pb.authStore.isValid) {
      setState((s) => ({ ...s, loading: false }))
      return
    }
    try {
      const res = await fetch("/api/org", {
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) {
        setState((s) => ({ ...s, loading: false }))
        return
      }
      setState({
        org: data.org ?? null,
        role: data.role ?? null,
        membership: data.membership ?? null,
        seats: data.seats ?? null,
        budget: data.budget ?? null,
        isAdmin: Boolean(data.isAdmin),
        loading: false,
      })
    } catch {
      // A tenancy lookup failing must not break the app shell around it.
      setState((s) => ({ ...s, loading: false }))
    }
  }, [])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  const value = React.useMemo(() => ({ ...state, refresh }), [state, refresh])
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>
}

export function useOrg(): OrgContextValue {
  const ctx = React.useContext(OrgContext)
  if (!ctx) {
    // Rendered outside the provider (a standalone page, a test). Report "no
    // firm" rather than throwing — no caller of this needs a firm to function.
    return {
      org: null,
      role: null,
      membership: null,
      seats: null,
      budget: null,
      isAdmin: false,
      loading: false,
      refresh: async () => {},
    }
  }
  return ctx
}

/** Authenticated fetch to an /api/org route, with the JSON-error unwrapping every panel needs. */
export async function orgRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set("Authorization", `Bearer ${pb.authStore.token}`)
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json")
  const res = await fetch(path, { ...init, headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : `Request failed (${res.status})`)
  return data as T
}
