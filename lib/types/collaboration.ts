/**
 * Collaboration Module Types
 * 
 * This module defines types for case collaboration access control.
 * 
 * Roles:
 * - view: Can only view case chats, docs, table reviews - no write operations
 * - approver: View access + can approve documents in vault
 * - admin: Full access including approval and all write operations
 */

export type CollaboratorRole = 'view' | 'approver' | 'admin'

export interface Collaborator {
  id: string
  name: string
  email: string
  avatar?: string
  role: CollaboratorRole | 'owner'
}

export interface CaseWithCollaboration {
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
  /** Effective role loaded from the private case_memberships collection. */
  membershipRole?: CollaboratorRole | 'owner' | null
  members?: Collaborator[]
}

export interface DocumentWithApproval {
  id: string
  file: string
  created: string
  name: string
  fileType: string
  fileSize: number
  caseId: string
  uploadedBy: string
  updated: string
  category: string
  parent?: string
  /** Whether the document is approved */
  approved?: boolean
  /** User ID who approved the document */
  approvedBy?: string
  /** Expanded approvedBy user record */
  expand?: {
    approvedBy?: {
      id: string
      name?: string
      email?: string
      avatar?: string
    }
  }
}

/**
 * Permission definitions for each role
 */
export const ROLE_PERMISSIONS = {
  view: {
    canViewChats: true,
    canCreateChats: false,
    canViewDocuments: true,
    canUploadDocuments: false,
    canDeleteDocuments: false,
    canRenameDocuments: false,
    canApproveDocuments: false,
    canViewTableReviews: true,
    canCreateTableReviews: false,
    canEditTableReviews: false,
    canDeleteTableReviews: false,
    canApproveTableReviews: false,
    canViewWorkflows: true,
    canCreateWorkflows: false,
    canEditWorkflows: false,
    canDeleteWorkflows: false,
    canViewIntakeSessions: true,
    canCreateIntakeSessions: false,
    canDeleteIntakeSessions: false,
    canManageCollaborators: false,
    canEditCase: false,
    canDeleteCase: false,
  },
  approver: {
    canViewChats: true,
    canCreateChats: false,
    canViewDocuments: true,
    canUploadDocuments: false,
    canDeleteDocuments: false,
    canRenameDocuments: false,
    canApproveDocuments: true,
    canViewTableReviews: true,
    canCreateTableReviews: false,
    canEditTableReviews: false,
    canDeleteTableReviews: false,
    canApproveTableReviews: true,
    canViewWorkflows: true,
    canCreateWorkflows: false,
    canEditWorkflows: false,
    canDeleteWorkflows: false,
    canViewIntakeSessions: true,
    canCreateIntakeSessions: false,
    canDeleteIntakeSessions: false,
    canManageCollaborators: false,
    canEditCase: false,
    canDeleteCase: false,
  },
  admin: {
    canViewChats: true,
    canCreateChats: true,
    canViewDocuments: true,
    canUploadDocuments: true,
    canDeleteDocuments: true,
    canRenameDocuments: true,
    canApproveDocuments: true,
    canViewTableReviews: true,
    canCreateTableReviews: true,
    canEditTableReviews: true,
    canDeleteTableReviews: true,
    canApproveTableReviews: true,
    canViewWorkflows: true,
    canCreateWorkflows: true,
    canEditWorkflows: true,
    canDeleteWorkflows: true,
    canViewIntakeSessions: true,
    canCreateIntakeSessions: true,
    canDeleteIntakeSessions: true,
    canManageCollaborators: true,
    canEditCase: true,
    canDeleteCase: false,
  },
} as const

export type Permission = keyof typeof ROLE_PERMISSIONS.view
