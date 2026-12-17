/**
 * Case Collaboration Access Control
 * 
 * Utilities for checking user permissions on cases based on their role.
 * 
 * Roles:
 * - Owner (lawyerId): Full access to everything
 * - Admin: Full access including approval
 * - Approver: View access + can approve documents
 * - View: Read-only access to case data
 */

import { authHelpers } from './pocketbase'
import { caseApiRequest } from './case-api'
import {
  CollaboratorRole,
  CaseWithCollaboration,
  Permission,
  ROLE_PERMISSIONS,
} from './types/collaboration'

/**
 * Get the current user's role for a specific case
 */
export function getUserRoleForCase(
  caseData: CaseWithCollaboration | null,
  userId?: string
): CollaboratorRole | 'owner' | null {
  if (!caseData) return null

  const currentUserId = userId || authHelpers.getCurrentUser()?.id
  if (!currentUserId) return null

  // Check if user is the owner
  if (caseData.lawyerId === currentUserId) {
    return 'owner'
  }

  if (caseData.membershipRole) {
    return caseData.membershipRole
  }
  return null
}

/**
 * Resolve which case record permissions should be computed from.
 *
 * The cases list (/api/cases) already tells us the caller's effective role on
 * every case it returns, so we never have to sit at "no permissions" waiting
 * for /api/cases/<id>/members. Using only the fetched record meant that while
 * that request was in flight — and permanently if it failed, or if a response
 * for a case the user had already navigated away from landed last — every
 * create button in every module quietly disappeared.
 *
 * `fetched` wins only when it belongs to the currently selected case; otherwise
 * the selection itself is the source of truth. A selection carrying no role
 * signal at all (the "Loading..." restoration placeholder) resolves to null, so
 * we still never grant access we cannot prove.
 */
export function effectiveCaseCollaboration(
  selectedCase: (Partial<CaseWithCollaboration> & { id: string }) | null,
  fetched: CaseWithCollaboration | null
): CaseWithCollaboration | null {
  if (!selectedCase) return null
  if (fetched && fetched.id === selectedCase.id) return fetched
  if (!selectedCase.lawyerId && !selectedCase.membershipRole) return null
  return selectedCase as CaseWithCollaboration
}

/**
 * Check if user has access to a case (either as owner or collaborator)
 */
export function hasAccessToCase(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  const role = getUserRoleForCase(caseData, userId)
  return role !== null
}

/**
 * Check if user has a specific permission on a case
 */
export function hasPermission(
  caseData: CaseWithCollaboration | null,
  permission: Permission,
  userId?: string
): boolean {
  const role = getUserRoleForCase(caseData, userId)

  if (!role) return false

  // Owner has all permissions
  if (role === 'owner') return true

  // Check permission for the role
  return ROLE_PERMISSIONS[role][permission]
}

/**
 * Check if user can view the case
 */
export function canViewCase(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasAccessToCase(caseData, userId)
}

/**
 * Check if user can create/send chat messages
 */
export function canCreateChats(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canCreateChats', userId)
}

/**
 * Check if user can upload documents
 */
export function canUploadDocuments(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canUploadDocuments', userId)
}

/**
 * Check if user can delete documents
 */
export function canDeleteDocuments(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canDeleteDocuments', userId)
}

/**
 * Check if user can rename documents
 */
export function canRenameDocuments(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canRenameDocuments', userId)
}

/**
 * Check if user can approve documents
 */
export function canApproveDocuments(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canApproveDocuments', userId)
}

/**
 * Check if user can create table reviews
 */
export function canCreateTableReviews(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canCreateTableReviews', userId)
}

/**
 * Check if user can edit table reviews
 */
export function canEditTableReviews(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canEditTableReviews', userId)
}

/**
 * Check if user can delete table reviews
 */
export function canDeleteTableReviews(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canDeleteTableReviews', userId)
}

/**
 * Check if user can create workflows
 */
export function canCreateWorkflows(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canCreateWorkflows', userId)
}

/**
 * Check if user can edit workflows
 */
export function canEditWorkflows(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canEditWorkflows', userId)
}

/**
 * Check if user can delete workflows
 */
export function canDeleteWorkflows(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canDeleteWorkflows', userId)
}

/**
 * Check if user can manage collaborators
 */
export function canManageCollaborators(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canManageCollaborators', userId)
}

/**
 * Check if user can edit case details
 */
export function canEditCase(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canEditCase', userId)
}

/**
 * Check if user can delete the case
 */
export function canDeleteCase(
  caseData: CaseWithCollaboration | null,
  userId?: string
): boolean {
  return hasPermission(caseData, 'canDeleteCase', userId)
}

/**
 * Get all permissions for a user on a case
 */
export function getPermissionsForCase(
  caseData: CaseWithCollaboration | null,
  userId?: string
): Record<Permission, boolean> {
  const role = getUserRoleForCase(caseData, userId)

  if (!role) {
    // No access - all permissions false
    return Object.keys(ROLE_PERMISSIONS.view).reduce((acc, key) => {
      acc[key as Permission] = false
      return acc
    }, {} as Record<Permission, boolean>)
  }

  // Owner has all permissions
  if (role === 'owner') {
    return Object.keys(ROLE_PERMISSIONS.admin).reduce((acc, key) => {
      acc[key as Permission] = true
      return acc
    }, {} as Record<Permission, boolean>)
  }

  return { ...ROLE_PERMISSIONS[role] }
}

/**
 * Get display name for a role
 */
export function getRoleDisplayName(role: CollaboratorRole | 'owner' | null): string {
  switch (role) {
    case 'owner':
      return 'Owner'
    case 'admin':
      return 'Admin'
    case 'approver':
      return 'Approver'
    case 'view':
      return 'Viewer'
    default:
      return 'No Access'
  }
}

/**
 * Get description for a role
 */
export function getRoleDescription(role: CollaboratorRole | 'owner' | null): string {
  switch (role) {
    case 'owner':
      return 'Full access to all case features and settings'
    case 'admin':
      return 'Full access including document approval and management'
    case 'approver':
      return 'View access plus ability to approve documents'
    case 'view':
      return 'Read-only access to chats, documents, and reviews'
    default:
      return 'No access to this case'
  }
}

/**
 * Add a collaborator to a case
 */
export async function addCollaborator(
  caseId: string,
  userId: string,
  role: CollaboratorRole = 'view'
): Promise<boolean> {
  try {
    await caseApiRequest(`/api/cases/${caseId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId, role }),
    })
    return true
  } catch (error) {
    console.error('Failed to add collaborator:', error)
    return false
  }
}

/**
 * Remove a collaborator from a case
 */
export async function removeCollaborator(
  caseId: string,
  userId: string
): Promise<boolean> {
  try {
    await caseApiRequest(`/api/cases/${caseId}/members/${userId}`, { method: 'DELETE' })
    return true
  } catch (error) {
    console.error('Failed to remove collaborator:', error)
    return false
  }
}

/**
 * Update a collaborator's role
 */
export async function updateCollaboratorRole(
  caseId: string,
  userId: string,
  role: CollaboratorRole
): Promise<boolean> {
  try {
    await caseApiRequest(`/api/cases/${caseId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    })
    return true
  } catch (error) {
    console.error('Failed to update collaborator role:', error)
    return false
  }
}

/**
 * Fetch a document's current approval status from the vault. Chat history
 * only ever carries the approval flag as it was at generation time (baked
 * into the tool-call result the message stores), so a card re-rendered from
 * history after a page reload needs this to reflect an approval that
 * happened afterward in the same conversation.
 */
export async function getDocumentApprovalStatus(documentId: string): Promise<boolean | null> {
  try {
    const result = await caseApiRequest<{ approved?: boolean }>(`/api/mobile/vault/${documentId}`)
    return Boolean(result.approved)
  } catch (error) {
    console.error('Failed to fetch document approval status:', error)
    return null
  }
}

/**
 * Approve a document
 */
export async function approveDocument(documentId: string): Promise<boolean> {
  try {
    await caseApiRequest(`/api/mobile/vault/${documentId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved: true }),
    })
    return true
  } catch (error) {
    console.error('Failed to approve document:', error)
    return false
  }
}

/**
 * Revoke document approval
 */
export async function revokeDocumentApproval(documentId: string): Promise<boolean> {
  try {
    await caseApiRequest(`/api/mobile/vault/${documentId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved: false }),
    })
    return true
  } catch (error) {
    console.error('Failed to revoke document approval:', error)
    return false
  }
}

/**
 * Search for users by email (exact match only for privacy)
 */
export async function searchUsers(
  caseId: string,
  query: string,
): Promise<Array<{ id: string; name: string; email: string; avatar?: string; status?: boolean }>> {
  try {
    if (!query || query.length < 2) return []
    const result = await caseApiRequest<{
      users: Array<{ id: string; name: string; email: string; avatar?: string; status?: boolean }>
    }>(`/api/cases/${caseId}/member-search?email=${encodeURIComponent(query.trim())}`)
    return result.users
  } catch (error) {
    console.error('Failed to search users:', error)
    return []
  }
}
