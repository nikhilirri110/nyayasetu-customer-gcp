'use client'

import React from 'react'
import { MaintenanceProvider, useMaintenance } from '@/components/maintenance-context'
import { MaintenancePage } from '@/components/maintenance-page'

interface MaintenanceWrapperProps {
  children: React.ReactNode
}

function MaintenanceContent({ children }: MaintenanceWrapperProps) {
  const { isMaintenanceMode, isLoading } = useMaintenance()

  // Show loading state while checking maintenance status
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    )
  }

  // Show maintenance page if maintenance mode is active
  if (isMaintenanceMode) {
    return <MaintenancePage />
  }

  // Otherwise, show the normal app
  return <>{children}</>
}

export function MaintenanceWrapper({ children }: MaintenanceWrapperProps) {
  return (
    <MaintenanceProvider>
      <MaintenanceContent>{children}</MaintenanceContent>
    </MaintenanceProvider>
  )
}
