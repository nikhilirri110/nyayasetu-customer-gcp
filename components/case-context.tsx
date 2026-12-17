"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import pb from '@/lib/pocketbase'
import type { Collaborator, CollaboratorRole } from '@/lib/types/collaboration'
import { caseApiRequest } from '@/lib/case-api'

// Collaborator user info for avatar display
export interface CollaboratorUser {
  id: string
  name?: string
  email?: string
  avatar?: string
}

// Case interface
export interface Case {
  id: string
  name?: string
  caseType?: string
  status?: string
  description?: string
  summary?: string
  clientName?: string
  nextSteps?: string
  lawyerId?: string
  created?: string
  updated?: string
  /** Effective owner/collaborator role from the case-membership API. */
  membershipRole?: CollaboratorRole | 'owner' | null
  /** Sanitized owner and active member summaries from the server API. */
  members?: Collaborator[]
  /** Expanded collaborator user data */
  expand?: {
    lawyerId?: CollaboratorUser
  }
}

// Context interface
interface CaseContextType {
  selectedCase: Case | null
  setSelectedCase: (caseItem: Case | null) => void
  cases: Case[]
  setCases: (cases: Case[]) => void
  loading: boolean
  setLoading: (loading: boolean) => void
  refreshCases: () => Promise<void>
  restoreSelectedCase: () => void
  forceCaseRestoration: () => void
}

// Create context
const CaseContext = createContext<CaseContextType | undefined>(undefined)

// Provider component
export function CaseProvider({ children }: { children: ReactNode }) {
  const [selectedCase, setSelectedCase] = useState<Case | null>(null)
  const [cases, setCases] = useState<Case[]>([])
  const [loading, setLoading] = useState(false)
  const [initialized, setInitialized] = useState(false)

  // Save selected case to localStorage whenever it changes
  useEffect(() => {
    if (selectedCase) {
      localStorage.setItem('selectedCaseId', selectedCase.id)
    } else {
      localStorage.removeItem('selectedCaseId')
    }
  }, [selectedCase])

  // Fetch cases and restore selected case
  const refreshCases = React.useCallback(async () => {
    console.log('🔧 refreshCases called')
    try {
      setLoading(true)
      if (!pb.authStore.isValid || !pb.authStore.model?.id) {
        console.log('🔧 No valid auth, clearing cases')
        setCases([])
        setSelectedCase(null)
        return
      }
      
      const { cases: records } = await caseApiRequest<{ cases: Case[] }>('/api/cases')
      
      console.log('🔧 Fetched cases:', records.length)
      setCases(records)
      
      // Always try to restore selected case when cases are loaded
      const savedCaseId = localStorage.getItem('selectedCaseId')
      if (savedCaseId) {
        // No case selected, try to restore from localStorage
        const savedCase = records.find(c => c.id === savedCaseId)
        if (savedCase) {
          console.log('🔧 Restoring saved case from cases list:', savedCase.name)
          setSelectedCase(savedCase)
        } else {
          console.log('🔧 Saved case not found, removing from localStorage')
          localStorage.removeItem('selectedCaseId')
        }
      }
      
      // Mark as initialized after first load
      if (!initialized) {
        setInitialized(true)
      }
    } catch (error) {
      console.error("Failed to fetch cases:", error)
      setCases([])
      // Don't clear selectedCase on error - preserve it
    } finally {
      setLoading(false)
    }
  }, [initialized]) // Remove selectedCase dependency to prevent loops

  // Initial load of cases
  useEffect(() => {
    refreshCases()
  }, [refreshCases])

  // Immediate case restoration from localStorage on mount
  useEffect(() => {
    const savedCaseId = localStorage.getItem('selectedCaseId')
    if (savedCaseId && !selectedCase) {
      const minimalCase: Case = {
        id: savedCaseId,
        name: 'Loading...',
        caseType: 'Unknown',
        status: 'Unknown'
      }
      setSelectedCase(minimalCase)
    }
  }, [selectedCase])

  // Mark as initialized when cases are first loaded
  useEffect(() => {
    if (cases.length > 0 && !initialized) {
      setInitialized(true)
    }
  }, [cases, initialized])



  // Clear selected case when user logs out
  useEffect(() => {
    const handleAuthChange = () => {
      if (!pb.authStore.isValid) {
        setSelectedCase(null)
        setCases([])
        localStorage.removeItem('selectedCaseId')
      }
    }

    // Listen for auth changes
    const unsubscribe = pb.authStore.onChange(handleAuthChange)
    
    return () => {
      // Cleanup listener
      if (typeof unsubscribe === 'function') {
        unsubscribe()
      }
    }
  }, [])

  // Function to restore selected case from localStorage
  const restoreSelectedCase = React.useCallback(() => {
    const savedCaseId = localStorage.getItem('selectedCaseId')
    
    if (savedCaseId) {
      if (cases.length > 0) {
        // Cases are loaded, try to find and restore the saved case
        const savedCase = cases.find(c => c.id === savedCaseId)
        if (savedCase) {
          setSelectedCase(savedCase)
          return true
        } else {
          // Clear invalid saved case
          localStorage.removeItem('selectedCaseId')
          setSelectedCase(null)
          return false
        }
      } else {
        // Cases not loaded yet, but we have a saved case ID
        // Create a minimal case object to preserve the selection
        const minimalCase: Case = {
          id: savedCaseId,
          name: 'Loading...',
          caseType: 'Unknown',
          status: 'Unknown'
        }
        setSelectedCase(minimalCase)
        return true
      }
    } else {
      return false
    }
  }, [cases])



  // Function to force case restoration regardless of current state
  const forceCaseRestoration = React.useCallback(() => {
    const savedCaseId = localStorage.getItem('selectedCaseId')
    if (savedCaseId) {
      if (cases.length > 0) {
        // Cases are loaded, try to find and restore the saved case
        const savedCase = cases.find(c => c.id === savedCaseId)
        if (savedCase) {
          console.log('🔧 Case restoration: Found and restored case:', savedCase.name)
          setSelectedCase(savedCase)
          return true
        } else {
          console.log('🔧 Case restoration: Saved case not found in cases list')
          return false
        }
      } else {
        // Cases not loaded yet, create minimal case object
        const minimalCase: Case = {
          id: savedCaseId,
          name: 'Loading...',
          caseType: 'Unknown',
          status: 'Unknown'
        }
        console.log('🔧 Case restoration: Created minimal case object')
        setSelectedCase(minimalCase)
        return true
      }
    } else {
      console.log('🔧 Case restoration: No saved case ID found')
    }
    return false
  }, [cases])

  // Create default AI Assistant case when no case is selected
  // Removed automatic creation of default AI Assistant case
  // Users should explicitly select a case or see "No Case Selected" message

  const value: CaseContextType = {
    selectedCase,
    setSelectedCase,
    cases,
    setCases,
    loading,
    setLoading,
    refreshCases,
    restoreSelectedCase,
    forceCaseRestoration,
  }

  return (
    <CaseContext.Provider value={value}>
      {children}
    </CaseContext.Provider>
  )
}

// Custom hook to use the case context
export function useCase() {
  const context = useContext(CaseContext)
  if (context === undefined) {
    throw new Error('useCase must be used within a CaseProvider')
  }
  return context
}
