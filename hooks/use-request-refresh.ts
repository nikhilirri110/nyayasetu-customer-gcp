'use client'

import { useUser } from '@/components/user-context'
import { useCallback } from 'react'

/**
 * Hook to trigger user data refresh after making requests
 * This ensures the request counter in the sidebar updates immediately
 */
export function useRequestRefresh() {
  const { refreshUser } = useUser()

  const triggerRefresh = useCallback(async () => {
    try {
      await refreshUser()
    } catch (error) {
      console.error('Failed to refresh user data after request:', error)
    }
  }, [refreshUser])

  return { triggerRefresh }
}
