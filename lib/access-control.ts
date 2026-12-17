import { authHelpers } from './pocketbase'

export interface UserAccess {
  workflowDesigner?: 'read' | 'write' | 'admin'
  playbookDesigner?: boolean | 'read' | 'write' | 'admin'
  [key: string]: string | boolean | undefined
}

export interface User {
  id: string
  name: string
  email: string
  access?: UserAccess
  [key: string]: any
}

/**
 * Check if the current user has the required access level for workflow design
 * @param requiredLevel - The minimum access level required ('read', 'write', or 'admin')
 * @returns boolean indicating if user has access
 */
export function hasWorkflowDesignAccess(requiredLevel: 'read' | 'write' | 'admin' = 'write'): boolean {
  try {
    const currentUser = authHelpers.getCurrentUser() as User | null
    
    if (!currentUser) {
      console.log('No authenticated user found')
      return false
    }

    // If user has no access field, deny access
    if (!currentUser.access) {
      console.log('User has no access field defined')
      return false
    }

    // If user has no workflowDesigner access, deny access
    if (!currentUser.access.workflowDesigner) {
      console.log('User has no workflowDesigner access defined')
      return false
    }

    const userAccessLevel = currentUser.access.workflowDesigner
    const accessLevels = ['read', 'write', 'admin']
    
    const userLevelIndex = accessLevels.indexOf(userAccessLevel)
    const requiredLevelIndex = accessLevels.indexOf(requiredLevel)
    
    // User has access if their level is equal to or higher than required
    const hasAccess = userLevelIndex >= requiredLevelIndex
    
    console.log(`Access check: User level "${userAccessLevel}" vs required "${requiredLevel}" = ${hasAccess}`)
    
    return hasAccess
  } catch (error) {
    console.error('Error checking workflow design access:', error)
    return false
  }
}

/**
 * Get the current user's workflow design access level
 * @returns The user's access level or null if no access
 */
export function getUserWorkflowDesignAccess(): 'read' | 'write' | 'admin' | null {
  try {
    const currentUser = authHelpers.getCurrentUser() as User | null
    
    if (!currentUser?.access?.workflowDesigner) {
      return null
    }

    return currentUser.access.workflowDesigner
  } catch (error) {
    console.error('Error getting user workflow design access:', error)
    return null
  }
}

/**
 * Check if user can create new workflow templates
 * @returns boolean indicating if user can create templates
 */
export function canCreateWorkflowTemplates(): boolean {
  return hasWorkflowDesignAccess('write')
}

/**
 * Check if user can edit existing workflow templates
 * @returns boolean indicating if user can edit templates
 */
export function canEditWorkflowTemplates(): boolean {
  return hasWorkflowDesignAccess('write')
}

/**
 * Check if user can delete workflow templates
 * @returns boolean indicating if user can delete templates
 */
export function canDeleteWorkflowTemplates(): boolean {
  return hasWorkflowDesignAccess('write')
}

/**
 * Check if the current user has playbook designer access
 * Supports both boolean (true) and level-based ('read', 'write', 'admin') access
 * @param requiredLevel - The minimum access level required ('read', 'write', or 'admin') - only used if access is level-based
 * @returns boolean indicating if user has access
 */
export function hasPlaybookDesignAccess(requiredLevel: 'read' | 'write' | 'admin' = 'write'): boolean {
  try {
    const currentUser = authHelpers.getCurrentUser() as User | null
    
    if (!currentUser) {
      console.log('No authenticated user found')
      return false
    }

    // If user has no access field, deny access
    if (!currentUser.access) {
      console.log('User has no access field defined')
      return false
    }

    // If user has no playbookDesigner access, deny access
    if (!currentUser.access.playbookDesigner) {
      console.log('User has no playbookDesigner access defined')
      return false
    }

    const playbookDesignerAccess = currentUser.access.playbookDesigner

    // If it's a boolean true, grant access
    if (playbookDesignerAccess === true) {
      console.log('Access check: playbookDesigner is true = granted')
      return true
    }

    // If it's a level-based system, check the level
    if (typeof playbookDesignerAccess === 'string') {
      const accessLevels = ['read', 'write', 'admin']
      const userLevelIndex = accessLevels.indexOf(playbookDesignerAccess)
      const requiredLevelIndex = accessLevels.indexOf(requiredLevel)
      
      // User has access if their level is equal to or higher than required
      const hasAccess = userLevelIndex >= requiredLevelIndex
      
      console.log(`Access check: User level "${playbookDesignerAccess}" vs required "${requiredLevel}" = ${hasAccess}`)
      
      return hasAccess
    }

    // If it's neither boolean true nor a valid level, deny access
    console.log('playbookDesigner access is not true or a valid level')
    return false
  } catch (error) {
    console.error('Error checking playbook design access:', error)
    return false
  }
}

/**
 * Get the current user's playbook design access
 * @returns The user's access (true, 'read', 'write', 'admin') or null if no access
 */
export function getUserPlaybookDesignAccess(): boolean | 'read' | 'write' | 'admin' | null {
  try {
    const currentUser = authHelpers.getCurrentUser() as User | null
    
    if (!currentUser?.access?.playbookDesigner) {
      return null
    }

    return currentUser.access.playbookDesigner as boolean | 'read' | 'write' | 'admin'
  } catch (error) {
    console.error('Error getting user playbook design access:', error)
    return null
  }
}

/**
 * Check if user can delete playbooks
 * @returns boolean indicating if user can delete playbooks
 */
export function canDeletePlaybooks(): boolean {
  return hasPlaybookDesignAccess('write')
}

/**
 * Check if user can edit playbooks
 * @returns boolean indicating if user can edit playbooks
 */
export function canEditPlaybooks(): boolean {
  return hasPlaybookDesignAccess('write')
}
