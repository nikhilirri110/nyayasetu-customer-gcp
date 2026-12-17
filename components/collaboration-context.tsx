'use client'

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useCase } from './case-context'
import { useUser } from './user-context'
import {
  CollaboratorRole,
  Collaborator,
  CaseWithCollaboration,
  Permission,
} from '@/lib/types/collaboration'
import { caseApiRequest } from '@/lib/case-api'
import {
  effectiveCaseCollaboration,
  getUserRoleForCase,
  hasPermission as checkPermission,
  getPermissionsForCase,
  addCollaborator as addCollaboratorApi,
  removeCollaborator as removeCollaboratorApi,
  updateCollaboratorRole as updateCollaboratorRoleApi,
  searchUsers as searchUsersApi,
  getRoleDisplayName,
  getRoleDescription,
} from '@/lib/collaboration-access'

interface CollaborationContextType {
  /** Current user's role on the selected case */
  userRole: CollaboratorRole | 'owner' | null
  /** Whether user has any access to the case */
  hasAccess: boolean
  /** All collaborators on the current case */
  collaborators: Collaborator[]
  /** Loading state for collaborators */
  isLoading: boolean
  /** Check if user has a specific permission */
  hasPermission: (permission: Permission) => boolean
  /** Get all permissions for current user */
  permissions: Record<Permission, boolean>
  /** Add a collaborator to the case */
  addCollaborator: (userId: string, role: CollaboratorRole) => Promise<boolean>
  /** Remove a collaborator from the case */
  removeCollaborator: (userId: string) => Promise<boolean>
  /** Update a collaborator's role */
  updateCollaboratorRole: (userId: string, role: CollaboratorRole) => Promise<boolean>
  /** Search for users to add as collaborators */
  searchUsers: (query: string) => Promise<Array<{ id: string; name: string; email: string; avatar?: string }>>
  /** Refresh collaborators list */
  refreshCollaborators: () => Promise<void>
  /** Helper functions */
  getRoleDisplayName: (role: CollaboratorRole | 'owner' | null) => string
  getRoleDescription: (role: CollaboratorRole | 'owner' | null) => string
}

const CollaborationContext = createContext<CollaborationContextType | undefined>(undefined)

export function useCollaboration() {
  const context = useContext(CollaborationContext)
  if (!context) {
    throw new Error('useCollaboration must be used within a CollaborationProvider')
  }
  return context
}

interface CollaborationProviderProps {
  children: React.ReactNode
}

export function CollaborationProvider({ children }: CollaborationProviderProps) {
  const { selectedCase } = useCase()
  const { user } = useUser()
  const [fetchedCollaborators, setFetchedCollaborators] = useState<Collaborator[] | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [fetchedCase, setFetchedCase] = useState<CaseWithCollaboration | null>(null)
  // Identifies the newest request so a slower response for a case the user has
  // already navigated away from can't overwrite the current one.
  const latestRequestRef = useRef(0)

  // Fetch full case data with collaborators
  const fetchCaseData = useCallback(async () => {
    if (!selectedCase?.id) {
      latestRequestRef.current += 1
      setFetchedCase(null)
      setFetchedCollaborators(null)
      return
    }

    const caseId = selectedCase.id
    const requestId = ++latestRequestRef.current

    try {
      setIsLoading(true)
      const result = await caseApiRequest<{ case: CaseWithCollaboration; members: Collaborator[] }>(
        `/api/cases/${caseId}/members`,
      )
      if (requestId !== latestRequestRef.current) return // superseded
      setFetchedCase(result.case)
      setFetchedCollaborators(result.members)
    } catch (error) {
      console.error('Failed to fetch case data for collaboration:', error)
      if (requestId !== latestRequestRef.current) return
      // Leave permissions to the role the cases list already gave us rather
      // than falling back to "no access", which hid every create button.
      setFetchedCase(null)
      setFetchedCollaborators(null)
    } finally {
      if (requestId === latestRequestRef.current) setIsLoading(false)
    }
  }, [selectedCase?.id])

  // Refresh case data when selected case changes
  useEffect(() => {
    fetchCaseData()
  }, [fetchCaseData])

  // Permissions resolve from the selected case (whose role /api/cases already
  // returned) and are only refined once /members answers for that same case —
  // so nothing is gated on a request that is still in flight, failed, or
  // belongs to a previous selection.
  const caseData = useMemo(
    () => effectiveCaseCollaboration(selectedCase, fetchedCase),
    [selectedCase, fetchedCase],
  )

  // Same idea for the member list the share dialog renders: /api/cases already
  // returned member summaries, so fall back to those instead of showing an
  // empty roster whenever /members is loading or unreachable.
  const collaborators = useMemo<Collaborator[]>(() => {
    if (fetchedCollaborators && fetchedCase?.id === selectedCase?.id) return fetchedCollaborators
    return selectedCase?.members ?? []
  }, [fetchedCollaborators, fetchedCase?.id, selectedCase])

  // Get user role for current case
  const userRole = useMemo(() => {
    if (!caseData || !user?.id) return null
    return getUserRoleForCase(caseData, user.id)
  }, [caseData, user?.id])

  // Check if user has access
  const hasAccess = userRole !== null

  // Get all permissions
  const permissions = useMemo(() => {
    return getPermissionsForCase(caseData, user?.id)
  }, [caseData, user?.id])

  // Check specific permission
  const hasPermission = useCallback((permission: Permission): boolean => {
    return checkPermission(caseData, permission, user?.id)
  }, [caseData, user?.id])

  // Add collaborator
  const addCollaborator = useCallback(async (userId: string, role: CollaboratorRole): Promise<boolean> => {
    if (!selectedCase?.id) return false
    const success = await addCollaboratorApi(selectedCase.id, userId, role)
    if (success) {
      await fetchCaseData()
    }
    return success
  }, [selectedCase?.id, fetchCaseData])

  // Remove collaborator
  const removeCollaborator = useCallback(async (userId: string): Promise<boolean> => {
    if (!selectedCase?.id) return false
    const success = await removeCollaboratorApi(selectedCase.id, userId)
    if (success) {
      await fetchCaseData()
    }
    return success
  }, [selectedCase?.id, fetchCaseData])

  // Update collaborator role
  const updateCollaboratorRole = useCallback(async (userId: string, role: CollaboratorRole): Promise<boolean> => {
    if (!selectedCase?.id) return false
    const success = await updateCollaboratorRoleApi(selectedCase.id, userId, role)
    if (success) {
      await fetchCaseData()
    }
    return success
  }, [selectedCase?.id, fetchCaseData])

  // Search users
  const searchUsers = useCallback(async (query: string) => {
    if (!selectedCase?.id) return []
    return searchUsersApi(selectedCase.id, query)
  }, [selectedCase?.id])

  const value: CollaborationContextType = {
    userRole,
    hasAccess,
    collaborators,
    isLoading,
    hasPermission,
    permissions,
    addCollaborator,
    removeCollaborator,
    updateCollaboratorRole,
    searchUsers,
    refreshCollaborators: fetchCaseData,
    getRoleDisplayName,
    getRoleDescription,
  }

  return (
    <CollaborationContext.Provider value={value}>
      {children}
    </CollaborationContext.Provider>
  )
}
