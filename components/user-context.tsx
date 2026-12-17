'use client'

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { pb, authHelpers } from '@/lib/pocketbase'
import { DEFAULT_LIMITS, LIMITS_GLOBAL_ID, currentPeriodKey, periodKeyOf } from '@/lib/usage-limits'

interface User {
  id: string
  name: string
  email: string
  avatar: string
  requests: number
  /** Lifetime cumulative spend in USD. */
  usage: number
  /** Current-period (this calendar month) spend in USD — what the cap is enforced against. */
  usagePeriod: number
  /** ISO YYYY-MM-01 marking the stored period; used to lazily reset the display at month rollover. */
  usagePeriodStart: string
  /** Per-user monthly cap override in USD; null → use the global default. */
  monthlyCap: number | null
  /** Admin escape hatch: no cap enforced when true. */
  unlimited: boolean
}

interface UserContextType {
  user: User | null
  refreshUser: () => Promise<void>
  isRefreshing: boolean
  /** This month's spend (lazily reset to 0 at the month boundary for display). */
  periodSpend: number
  /** Resolved monthly cap in USD (Infinity when unlimited). */
  effectiveLimit: number
  /** True when the user has reached their cap — composer is blocked. */
  isOverCap: boolean
}

/** Map a PocketBase user record onto the limit fields of our User shape. */
function readLimitFields(r: Record<string, any>): Pick<User, 'usagePeriod' | 'usagePeriodStart' | 'monthlyCap' | 'unlimited'> {
  return {
    usagePeriod: Number(r.usage_period) || 0,
    usagePeriodStart: (r.usage_period_start as string) || '',
    // PocketBase reports an unset number field as 0; treat 0/empty as "no
    // override" so the derived effectiveLimit falls back to the global default
    // (not a $0 cap that would instantly block every existing user).
    monthlyCap: typeof r.monthly_cap === 'number' && r.monthly_cap > 0 ? r.monthly_cap : null,
    unlimited: r.unlimited === true,
  }
}

const UserContext = createContext<UserContextType | undefined>(undefined)

export function useUser() {
  const context = useContext(UserContext)
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider')
  }
  return context
}

interface UserProviderProps {
  children: React.ReactNode
}

export function UserProvider({ children }: UserProviderProps) {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)
  // System-default monthly cap (global/limits), used when a user has no override.
  const [globalCap, setGlobalCap] = useState(DEFAULT_LIMITS.monthlyCapUsd)

  const refreshUser = useCallback(async () => {
    if (!pb.authStore.isValid) {
      setUser(null)
      return
    }

    setIsRefreshing(true)
    try {
      const result = await authHelpers.refreshCurrentUser()
      if (result.success && result.user) {
        setUser({
          id: result.user.id,
          name: (result.user.name as string) || (result.user.fullName as string) || (result.user.username as string) || ((result.user.email as string | undefined)?.split("@")[0]) || "User",
          email: result.user.email || "",
          avatar: result.user.avatar
            ? pb.files.getURL(
                result.user as Parameters<typeof pb.files.getUrl>[0],
                result.user.avatar as string
              )
            : "",
          requests: result.user.requests || 0,
          usage: result.user.usage || 0,
          ...readLimitFields(result.user),
        })
      } else if (!pb.authStore.isValid) {
        // Genuinely signed out (a 401 cleared the store). A refresh that merely
        // failed — offline, aborted by a reload, rate limited — must NOT drop
        // the user: `user` gates every permission check, so nulling it here
        // made create buttons vanish across the app.
        setUser(null)
      }
    } catch (error) {
      console.error('Error refreshing user:', error)
      if (!pb.authStore.isValid) setUser(null)
    } finally {
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    // Validate auth on mount
    const validateAuthOnMount = async () => {
      if (pb.authStore.isValid) {
        // Validate token with server
        const authCheck = await authHelpers.validateAuth()
        if (!authCheck.valid) {
          // Token expired, clear user and redirect to login
          setUser(null)
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
            router.replace('/login')
          }
          return
        }
      }

      // Initial user load
      if (pb.authStore.isValid && pb.authStore.record) {
        const currentUser = pb.authStore.record
        setUser({
          id: currentUser.id,
          name: (currentUser.name as string) || (currentUser.fullName as string) || (currentUser.username as string) || ((currentUser.email as string | undefined)?.split("@")[0]) || "User",
          email: currentUser.email || "",
          avatar: currentUser.avatar
            ? pb.files.getURL(
                currentUser as Parameters<typeof pb.files.getUrl>[0],
                currentUser.avatar as string
              )
            : "",
          requests: currentUser.requests || 0,
          usage: currentUser.usage || 0,
          ...readLimitFields(currentUser),
        })
      } else {
        setUser(null)
      }
    }

    validateAuthOnMount()

    // Load the system-default monthly cap (world-readable, like global/pricing).
    pb.collection('global')
      .getOne(LIMITS_GLOBAL_ID)
      .then((rec: any) => {
        const cap = rec?.data?.monthlyCapUsd ?? rec?.limits?.monthlyCapUsd
        if (typeof cap === 'number' && isFinite(cap) && cap >= 0) setGlobalCap(cap)
      })
      .catch(() => {
        /* no record yet — keep the built-in default */
      })

    // Listen for auth changes
    const unsubscribe = pb.authStore.onChange((token, model) => {
      if (model) {
        setUser({
          id: model.id,
          name: (model.name as string) || (model.fullName as string) || (model.username as string) || ((model.email as string | undefined)?.split("@")[0]) || "User",
          email: model.email || "",
          avatar: model.avatar
            ? pb.files.getURL(
                model as Parameters<typeof pb.files.getUrl>[0],
                model.avatar as string
              )
            : "",
          requests: model.requests || 0,
          usage: model.usage || 0,
          ...readLimitFields(model),
        })
      } else {
        setUser(null)
      }
    })

    // Realtime subscription: auto-update user when their record changes (e.g. usage incremented)
    let unsubscribeRealtime: (() => void) | null = null
    const userId = pb.authStore.record?.id
    if (userId) {
      pb.collection('users')
        .subscribe(userId, (e) => {
          if (e.action === 'update' && e.record) {
            const r = e.record
            setUser((prev) =>
              prev
                ? {
                    ...prev,
                    requests: r.requests || 0,
                    usage: r.usage || 0,
                    ...readLimitFields(r),
                  }
                : prev
            )
          }
        })
        .then((unsub) => {
          unsubscribeRealtime = unsub
        })
        .catch((err) => {
          console.warn('Failed to subscribe to user realtime updates:', err)
        })
    }

    // Listen for auth expiration events
    const handleAuthExpired = () => {
      console.log('Auth expired event received, clearing user')
      setUser(null)
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        router.replace('/login')
      }
    }

    // Validate auth when app regains focus (user comes back after inactivity)
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && pb.authStore.isValid) {
        // Validate auth when user returns to the app
        const authCheck = await authHelpers.validateAuth()
        if (!authCheck.valid) {
          handleAuthExpired()
        }
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('auth:expired', handleAuthExpired)
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    return () => {
      unsubscribe()
      unsubscribeRealtime?.()
      if (typeof window !== 'undefined') {
        window.removeEventListener('auth:expired', handleAuthExpired)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [router])

  // Derived spend/cap state. periodSpend applies the same lazy month reset the
  // server uses, so a new month reads $0 even before the next run rewrites the row.
  const periodSpend = user && periodKeyOf(user.usagePeriodStart) === currentPeriodKey() ? user.usagePeriod : 0
  const effectiveLimit = user?.unlimited ? Infinity : user?.monthlyCap ?? globalCap
  const isOverCap = !!user && !user.unlimited && periodSpend >= effectiveLimit

  return (
    <UserContext.Provider value={{ user, refreshUser, isRefreshing, periodSpend, effectiveLimit, isOverCap }}>
      {children}
    </UserContext.Provider>
  )
}
