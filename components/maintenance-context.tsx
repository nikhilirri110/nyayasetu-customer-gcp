'use client'

import React, { createContext, useContext, useState, useEffect, useRef } from 'react'
import { pb } from '@/lib/pocketbase'

interface MaintenanceContextType {
  isMaintenanceMode: boolean
  isLoading: boolean
}

const MaintenanceContext = createContext<MaintenanceContextType | undefined>(undefined)

export function useMaintenance() {
  const context = useContext(MaintenanceContext)
  if (context === undefined) {
    throw new Error('useMaintenance must be used within a MaintenanceProvider')
  }
  return context
}

interface MaintenanceProviderProps {
  children: React.ReactNode
}

export function MaintenanceProvider({ children }: MaintenanceProviderProps) {
  const [isMaintenanceMode, setIsMaintenanceMode] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const unsubscribeRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    let isMounted = true

    const setupMaintenanceSubscription = async () => {
      // First, try to fetch the current maintenance status
      try {
        const record = await pb.collection('global').getOne('maintenance')
        if (isMounted) {
          setIsMaintenanceMode(record.status === true)
          setIsLoading(false)
        }
      } catch (error: any) {
        // If record doesn't exist (404) or other error, assume maintenance is off
        console.warn('Maintenance record not found or error fetching:', error?.message || error)
        if (isMounted) {
          setIsMaintenanceMode(false)
          setIsLoading(false)
        }
      }

      // Subscribe to real-time updates (even if initial fetch failed)
      try {
        const unsubscribe = await pb.collection('global').subscribe(
          'maintenance',
          (e) => {
            if (!isMounted) return

            if (e.action === 'update' && e.record) {
              const record = e.record as { status?: boolean }
              setIsMaintenanceMode(record.status === true)
            } else if (e.action === 'create' && e.record) {
              const record = e.record as { status?: boolean }
              setIsMaintenanceMode(record.status === true)
            } else if (e.action === 'delete') {
              setIsMaintenanceMode(false)
            }
          }
        )

        if (isMounted) {
          unsubscribeRef.current = unsubscribe
        } else {
          unsubscribe()
        }
      } catch (error: any) {
        console.error('Error setting up maintenance subscription:', error?.message || error)
        // If subscription fails, we'll still have the initial fetch result
        // The app will continue to function, but won't get real-time updates
        // This is acceptable - the app should still work
      }
    }

    setupMaintenanceSubscription()

    return () => {
      isMounted = false
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
        unsubscribeRef.current = null
      }
    }
  }, [])

  return (
    <MaintenanceContext.Provider value={{ isMaintenanceMode, isLoading }}>
      {children}
    </MaintenanceContext.Provider>
  )
}
