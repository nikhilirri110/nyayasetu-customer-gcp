'use client'

import React, { useState, useCallback, useEffect } from 'react'
import { useCollaboration } from './collaboration-context'
import { CollaboratorRole } from '@/lib/types/collaboration'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from 'sonner'
import {
  Users,
  Search,
  Loader2,
  UserPlus,
  Trash2,
  ShieldCheck,
  Eye,
  Shield,
  Crown,
} from 'lucide-react'
import { useCase } from './case-context'
import { useUser } from './user-context'

interface CollaborationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface SearchResult {
  id: string
  name: string
  email: string
  avatar?: string
  status?: boolean
}

export function CollaborationDialog({ open, onOpenChange }: CollaborationDialogProps) {
  const { selectedCase } = useCase()
  const { user } = useUser()
  const {
    userRole,
    collaborators,
    isLoading,
    hasPermission,
    addCollaborator,
    removeCollaborator,
    updateCollaboratorRole,
    searchUsers,
    getRoleDisplayName,
    getRoleDescription,
  } = useCollaboration()

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [selectedRole, setSelectedRole] = useState<CollaboratorRole>('view')
  const [addingUser, setAddingUser] = useState<string | null>(null)
  const [removingUser, setRemovingUser] = useState<string | null>(null)
  const [userToRemove, setUserToRemove] = useState<{ id: string; name: string } | null>(null)
  const [updatingRole, setUpdatingRole] = useState<string | null>(null)
  const searchTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)

  const canManage = hasPermission('canManageCollaborators')
  const isCaseOwner = userRole === 'owner'

  // Debounced search - using ref to prevent flickering
  useEffect(() => {
    // Clear previous timeout
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current)
    }

    if (searchQuery.length >= 2) {
      setIsSearching(true)
      searchTimeoutRef.current = setTimeout(async () => {
        try {
          const results = await searchUsers(searchQuery)
          setSearchResults(results)
          setHasSearched(true)
        } catch (error) {
          console.error('Search failed:', error)
          setSearchResults([])
        } finally {
          setIsSearching(false)
        }
      }, 300)
    } else {
      setSearchResults([])
      setIsSearching(false)
      setHasSearched(false)
    }

    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current)
      }
    }
  }, [searchQuery, searchUsers])

  // Clear search when dialog closes
  useEffect(() => {
    if (!open) {
      setSearchQuery('')
      setSearchResults([])
      setHasSearched(false)
    }
  }, [open])

  const handleAddCollaborator = useCallback(async (userId: string) => {
    setAddingUser(userId)
    try {
      const success = await addCollaborator(userId, selectedRole)
      if (success) {
        toast.success('Collaborator added successfully')
        setSearchQuery('')
        setSearchResults([])
      } else {
        toast.error('Failed to add collaborator')
      }
    } catch (error) {
      console.error('Failed to add collaborator:', error)
      toast.error('Failed to add collaborator')
    } finally {
      setAddingUser(null)
    }
  }, [addCollaborator, selectedRole])

  const handleRemoveCollaborator = useCallback(async () => {
    if (!userToRemove) return
    setRemovingUser(userToRemove.id)
    try {
      const success = await removeCollaborator(userToRemove.id)
      if (success) {
        toast.success('Collaborator removed successfully')
      } else {
        toast.error('Failed to remove collaborator')
      }
    } catch (error) {
      console.error('Failed to remove collaborator:', error)
      toast.error('Failed to remove collaborator')
    } finally {
      setRemovingUser(null)
      setUserToRemove(null)
    }
  }, [removeCollaborator, userToRemove])

  const handleUpdateRole = useCallback(async (userId: string, newRole: CollaboratorRole) => {
    setUpdatingRole(userId)
    try {
      const success = await updateCollaboratorRole(userId, newRole)
      if (success) {
        toast.success('Role updated successfully')
      } else {
        toast.error('Failed to update role')
      }
    } catch (error) {
      console.error('Failed to update role:', error)
      toast.error('Failed to update role')
    } finally {
      setUpdatingRole(null)
    }
  }, [updateCollaboratorRole])

  const getRoleIcon = (role: CollaboratorRole | 'owner') => {
    switch (role) {
      case 'owner':
        return <Crown className="h-3 w-3" />
      case 'admin':
        return <Shield className="h-3 w-3" />
      case 'approver':
        return <ShieldCheck className="h-3 w-3" />
      case 'view':
        return <Eye className="h-3 w-3" />
      default:
        return null
    }
  }

  const getRoleBadgeVariant = (role: CollaboratorRole | 'owner'): 'default' | 'secondary' | 'outline' => {
    switch (role) {
      case 'owner':
        return 'default'
      case 'admin':
        return 'default'
      case 'approver':
        return 'secondary'
      case 'view':
        return 'outline'
      default:
        return 'outline'
    }
  }

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2)
  }

  if (!selectedCase) {
    return null
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Manage Collaborators
            </DialogTitle>
            <DialogDescription>
              Share &quot;{selectedCase.name}&quot; with other team members.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Your role */}
            <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Your role:</span>
                <Badge variant={getRoleBadgeVariant(userRole || 'view')} className="flex items-center gap-1">
                  {getRoleIcon(userRole || 'view')}
                  {getRoleDisplayName(userRole)}
                </Badge>
              </div>
            </div>

            {/* Add collaborator section */}
            {canManage && (
              <>
                <div className="space-y-3">
                  <Label>Add collaborator</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="Enter email address..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-9"
                      />
                    </div>
                    <Select
                      value={selectedRole}
                      onValueChange={(value) => setSelectedRole(value as CollaboratorRole)}
                    >
                      <SelectTrigger className="w-[120px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="view">
                          <div className="flex items-center gap-2">
                            <Eye className="h-3 w-3" />
                            Viewer
                          </div>
                        </SelectItem>
                        <SelectItem value="approver">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="h-3 w-3" />
                            Approver
                          </div>
                        </SelectItem>
                        {isCaseOwner && (
                          <SelectItem value="admin">
                            <div className="flex items-center gap-2">
                              <Shield className="h-3 w-3" />
                              Admin
                            </div>
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Search results */}
                  {(isSearching || hasSearched) && searchQuery.length >= 2 && (
                    <div className="border rounded-lg overflow-hidden">
                      {isSearching ? (
                        <div className="flex items-center justify-center p-4">
                          <Loader2 className="h-4 w-4 animate-spin mr-2" />
                          <span className="text-sm text-muted-foreground">Searching...</span>
                        </div>
                      ) : searchResults.filter(r => r.status !== false).length > 0 ? (
                        <ScrollArea className="max-h-[200px]">
                          {searchResults.filter(r => r.status !== false).map((result) => (
                            <div
                              key={result.id}
                              className="flex items-center justify-between p-3 hover:bg-muted/50 transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                <Avatar className="h-8 w-8">
                                  {result.avatar && <AvatarImage src={result.avatar} alt={result.name} />}
                                  <AvatarFallback className="text-xs">
                                    {getInitials(result.name)}
                                  </AvatarFallback>
                                </Avatar>
                                <div>
                                  <p className="text-sm font-medium">{result.name}</p>
                                  <p className="text-xs text-muted-foreground">{result.email}</p>
                                </div>
                              </div>
                              <Button
                                size="sm"
                                variant="default"
                                onClick={() => handleAddCollaborator(result.id)}
                                disabled={addingUser === result.id}
                              >
                                {addingUser === result.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <>
                                    <UserPlus className="h-4 w-4 mr-1" />
                                    Add
                                  </>
                                )}
                              </Button>
                            </div>
                          ))}
                        </ScrollArea>
                      ) : hasSearched && searchQuery.length >= 2 ? (
                        <div className="p-4 text-center text-sm text-muted-foreground">
                          No users found matching &quot;{searchQuery}&quot;
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                <Separator />
              </>
            )}

            {/* Current collaborators */}
            <div className="space-y-3">
              <Label>Collaborators ({collaborators.length})</Label>
              
              {isLoading ? (
                <div className="flex items-center justify-center p-4">
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  <span className="text-sm text-muted-foreground">Loading collaborators...</span>
                </div>
              ) : collaborators.length === 0 ? (
                <div className="text-center p-4 text-sm text-muted-foreground">
                  No collaborators yet. {canManage ? 'Add team members to share this case.' : ''}
                </div>
              ) : (
                <ScrollArea className="max-h-[250px]">
                  <div className="space-y-2">
                    {collaborators.map((collaborator) => {
                      const isOwner = collaborator.role === 'owner'
                      const isCurrentUser = collaborator.id === user?.id
                      const canEditCollaborator = canManage && !isOwner && !isCurrentUser
                      const canEditRole = canEditCollaborator && (isCaseOwner || collaborator.role !== 'admin')
                      return (
                      <div
                        key={collaborator.id}
                        className="flex items-center justify-between p-3 border rounded-lg"
                      >
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            {collaborator.avatar && (
                              <AvatarImage src={collaborator.avatar} alt={collaborator.name} />
                            )}
                            <AvatarFallback className="text-xs">
                              {getInitials(collaborator.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="text-sm font-medium">{collaborator.name}</p>
                            <p className="text-xs text-muted-foreground">{collaborator.email}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {isOwner ? (
                            // Owner gets a badge, can't be modified
                            <Badge variant="default" className="flex items-center gap-1">
                              {getRoleIcon('owner')}
                              Owner
                            </Badge>
                          ) : canEditRole ? (
                            <>
                              <Select
                                value={collaborator.role}
                                onValueChange={(value) =>
                                  handleUpdateRole(collaborator.id, value as CollaboratorRole)
                                }
                                disabled={updatingRole === collaborator.id}
                              >
                                <SelectTrigger className="w-full h-8">
                                  {updatingRole === collaborator.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <SelectValue />
                                  )}
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="view">
                                    <div className="flex items-center gap-2">
                                      <Eye className="h-3 w-3" />
                                      Viewer
                                    </div>
                                  </SelectItem>
                                  <SelectItem value="approver">
                                    <div className="flex items-center gap-2">
                                      <ShieldCheck className="h-3 w-3" />
                                      Approver
                                    </div>
                                  </SelectItem>
                                  {isCaseOwner && (
                                    <SelectItem value="admin">
                                      <div className="flex items-center gap-2">
                                        <Shield className="h-3 w-3" />
                                        Admin
                                      </div>
                                    </SelectItem>
                                  )}
                                </SelectContent>
                              </Select>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                onClick={() =>
                                  setUserToRemove({ id: collaborator.id, name: collaborator.name })
                                }
                                disabled={removingUser === collaborator.id}
                              >
                                {removingUser === collaborator.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Trash2 className="h-4 w-4" />
                                )}
                              </Button>
                            </>
                          ) : (
                            <Badge variant={getRoleBadgeVariant(collaborator.role)} className="flex items-center gap-1">
                              {getRoleIcon(collaborator.role)}
                              {getRoleDisplayName(collaborator.role)}
                            </Badge>
                          )}
                        </div>
                      </div>
                    )})}
                  </div>
                </ScrollArea>
              )}
            </div>

            {/* Role descriptions */}
            <div className="p-3 bg-muted/30 rounded-lg space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Role Permissions:</p>
              <div className="grid gap-1 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Eye className="h-3 w-3" />
                  <span><strong>Viewer:</strong> Read-only access to all case content</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-3 w-3" />
                  <span><strong>Approver:</strong> Viewer access + can approve documents</span>
                </div>
                <div className="flex items-center gap-2">
                  <Shield className="h-3 w-3" />
                  <span><strong>Admin:</strong> Full access including uploads, edits, and approvals</span>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove confirmation dialog */}
      <AlertDialog open={!!userToRemove} onOpenChange={() => setUserToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Collaborator</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove {userToRemove?.name} from this case? They will lose
              access to all case content.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemoveCollaborator}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
