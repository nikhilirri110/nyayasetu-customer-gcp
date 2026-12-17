"use client"

import { Check, ChevronsUpDown, Plus, Briefcase, Search, Trash2, List, Share2, X } from "lucide-react"
import { useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { pb, auditLog } from "@/lib/pocketbase"
import { deleteCaseRecord } from "@/lib/case-api"
import { CollaborationDialog } from "@/components/collaboration-dialog"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import { useCase, Case } from "@/components/case-context"
import { Badge } from "@/components/ui/badge"



// Case types for the dropdown
const CASE_TYPES = [
  "Civil Litigation",
  "Criminal Defense",
  "Family Law",
  "Corporate Law",
  "Real Estate",
  "Intellectual Property",
  "Employment Law",
  "Tax Law",
  "Bankruptcy",
  "Personal Injury",
  "Immigration",
  "Environmental Law",
  "Constitutional Law",
  "Administrative Law",
  "Other"
]

// Known case-scoped sections. Switching a case keeps you in the same section
// (just under the new case's URL) rather than dropping you somewhere unrelated.
const CASE_SECTIONS = ["assistant", "vault", "intake", "review"]
function sectionFromPath(pathname: string | null): string {
  if (!pathname) return "assistant"
  for (const part of pathname.split("/").filter(Boolean)) {
    if (CASE_SECTIONS.includes(part)) return part
  }
  return "assistant"
}

export default function CaseSwitcher({ className }: { className?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  
  const { 
    selectedCase, 
    setSelectedCase, 
    cases, 
    loading, 
    refreshCases
  } = useCase()
  
  // Case creation dialog state
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createLoading, setCreateLoading] = useState(false)
  const [caseForm, setCaseForm] = useState({
    name: "",
    caseType: "",
    description: "",
    clientName: ""
  })

  // Delete case dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [caseToDelete, setCaseToDelete] = useState<Case | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)

  // Share case dialog state
  const [shareDialogOpen, setShareDialogOpen] = useState(false)
  const [caseToShare, setCaseToShare] = useState<Case | null>(null)



  const currentCase = selectedCase



  const handleCreateNewCase = () => {
    setCreateDialogOpen(true)
    setOpen(false)
    setSearchQuery("")
  }

  const handleCreateCase = async () => {
    if (!caseForm.name.trim() || !caseForm.caseType) {
      toast.error("Please fill in all required fields")
      return
    }

    try {
      setCreateLoading(true)
      
      if (!pb.authStore.isValid || !pb.authStore.model?.id) {
        toast.error("You must be logged in to create a case")
        return
      }

      const caseData = {
        name: caseForm.name.trim(),
        caseType: caseForm.caseType,
        description: caseForm.description.trim() || null,
        clientName: caseForm.clientName.trim() || null,
        status: "Open",
        lawyerId: pb.authStore.model.id,
      }

      const record = await pb.collection("cases").create(caseData)
      
      // Log case creation (non-blocking)
      const currentUser = pb.authStore.record;
      auditLog.log({
        action: 'case_create',
        actorType: 'user',
        actorId: currentUser?.id,
        actorName: currentUser?.name || currentUser?.fullName || currentUser?.username || undefined,
        actorEmail: currentUser?.email,
        targetType: 'case',
        targetId: record.id,
        status: 'success',
        severity: 'info',
        message: `Case "${caseData.name}" created`,
        metadata: { caseType: caseData.caseType, status: caseData.status },
      });
      
      toast.success("Case created successfully!")
      setCreateDialogOpen(false)

      // Reset form
      setCaseForm({
        name: "",
        caseType: "",
        description: "",
        clientName: ""
      })

      // Select the new case from the freshly returned record (the `cases` array
      // in this closure is stale until refreshCases resolves), refresh the list,
      // then drive the URL to the new case's assistant.
      setSelectedCase(record as unknown as Case)
      refreshCases()
      router.push(`/dashboard/${record.id}/assistant`)

    } catch (error) {
      console.error("Failed to create case:", error)
      // Log failed case creation
      const currentUser = pb.authStore.record;
      auditLog.log({
        action: 'case_create',
        actorType: 'user',
        actorId: currentUser?.id,
        actorName: currentUser?.name || currentUser?.fullName || currentUser?.username || undefined,
        actorEmail: currentUser?.email,
        status: 'failure',
        severity: 'error',
        message: `Failed to create case "${caseForm.name}"`,
        metadata: { error: error instanceof Error ? error.message : 'Unknown error' },
      });
      toast.error("Failed to create case. Please try again.")
    } finally {
      setCreateLoading(false)
    }
  }

  const handleDeleteCase = (caseItem: Case) => {
    setCaseToDelete(caseItem)
    setDeleteDialogOpen(true)
  }

  const handleShareCase = (caseItem: Case) => {
    setCaseToShare(caseItem)
    // Select this case so collaboration dialog has the right context
    setSelectedCase(caseItem)
    setShareDialogOpen(true)
  }

  const confirmDeleteCase = async () => {
    if (!caseToDelete) return

    try {
      setDeleteLoading(true)
      
      await deleteCaseRecord(caseToDelete.id)
      
      // Log case deletion (non-blocking)
      const currentUser = pb.authStore.record;
      auditLog.log({
        action: 'case_delete',
        actorType: 'user',
        actorId: currentUser?.id,
        actorName: currentUser?.name || currentUser?.fullName || currentUser?.username || undefined,
        actorEmail: currentUser?.email,
        targetType: 'case',
        targetId: caseToDelete.id,
        status: 'success',
        severity: 'warning',
        message: `Case "${caseToDelete.name}" deleted`,
        metadata: { caseType: caseToDelete.caseType, status: caseToDelete.status },
      });
      
      toast.success("Case deleted successfully!")
      setDeleteDialogOpen(false)
      setCaseToDelete(null)
      
      // If the deleted case was selected, clear selection
      if (selectedCase?.id === caseToDelete.id) {
        setSelectedCase(null)
      }
      
      // Refresh cases list
      await refreshCases()
      
    } catch (error) {
      console.error("Failed to delete case:", error)
      // Log failed case deletion
      const currentUser = pb.authStore.record;
      auditLog.log({
        action: 'case_delete',
        actorType: 'user',
        actorId: currentUser?.id,
        actorName: currentUser?.name || currentUser?.fullName || currentUser?.username || undefined,
        actorEmail: currentUser?.email,
        targetType: 'case',
        targetId: caseToDelete.id,
        status: 'failure',
        severity: 'error',
        message: `Failed to delete case "${caseToDelete.name}"`,
        metadata: { error: error instanceof Error ? error.message : 'Unknown error' },
      });
      toast.error("Failed to delete case. Please try again.")
    } finally {
      setDeleteLoading(false)
    }
  }

  const handleCaseSelect = (caseId: string) => {
    setOpen(false)
    setSearchQuery("")
    if (selectedCase?.id === caseId) return // already active
    const caseToSelect = cases.find(c => c.id === caseId)
    if (caseToSelect) setSelectedCase(caseToSelect)
    // Drive the URL: keep the current section but swap to the new case. The
    // [caseId] layout will confirm the context selection from the URL.
    const section = sectionFromPath(pathname)
    router.push(`/dashboard/${caseId}/${section}`)
  }

  const handleOpenModal = () => {
    setOpen(true)
    setSearchQuery("")
  }

  const handleCloseModal = () => {
    setOpen(false)
    setSearchQuery("")
  }

  const handleCloseCreateDialog = () => {
    setCreateDialogOpen(false)
    // Reset form
    setCaseForm({
      name: "",
      caseType: "",
      description: "",
      clientName: ""
    })
  }

  // Filter cases based on search query
  const filteredCases = cases.filter((caseItem) => {
    if (!searchQuery) return true
    const query = searchQuery.toLowerCase()
    return (
      caseItem.name?.toLowerCase().includes(query) ||
      caseItem.caseType?.toLowerCase().includes(query) ||
      caseItem.status?.toLowerCase().includes(query)
    )
  })

  const openCases = filteredCases.filter((c) => c.status === "Open")
  const closedCases = filteredCases.filter((c) => c.status !== "Open")

  return (
    <>
      <Button
        variant="ghost"
        role="combobox"
        aria-expanded={open}
        className={cn(
          "w-full justify-start h-auto px-2.5 py-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors",
          "border border-sidebar-border/50 rounded-md bg-sidebar-muted/20",
          "hover:bg-sidebar-accent hover:border-sidebar-border",
          "bg-sidebar-accent/60",
          className
        )}
        onClick={handleOpenModal}
      >
        <div className="flex items-center gap-2 w-full">
          <div className="flex-1 min-w-0 text-left">
            {currentCase ? (
              <>
                <div className="font-medium text-[13px] leading-5 text-sidebar-foreground truncate">
                  {currentCase.name}
                </div>
                <div className="mt-1 text-[11px] leading-none text-sidebar-muted-foreground truncate">
                  {currentCase.caseType}
                </div>
              </>
            ) : (
              <>
                <div className="font-medium text-[13px] leading-5 text-sidebar-foreground">
                  Select a case
                </div>
                <div className="mt-1 text-[11px] leading-none text-sidebar-muted-foreground">
                  Choose your active case
                </div>
              </>
            )}
          </div>
          <div className="flex-shrink-0 ml-auto">
            <ChevronsUpDown className="h-3.5 w-3.5 text-sidebar-muted-foreground opacity-60" />
          </div>
        </div>
      </Button>

      {/* Case Selection Dialog */}
      <Dialog open={open} onOpenChange={handleCloseModal}>
        <DialogContent className="max-w-2xl max-h-[80vh] p-0 overflow-hidden" showCloseButton={false}>
          <DialogHeader className="p-6 pb-4">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-semibold flex items-center gap-2">
                <Briefcase className="h-5 w-5" />
                Switch Case
              </DialogTitle>
              <div className="flex items-center gap-2">
                <Button
                  onClick={() => {
                    setOpen(false)
                    router.push("/dashboard")
                  }}
                  variant="outline"
                  size="sm"
                  className="gap-2"
                >
                  <List className="h-4 w-4" />
                  View All
                </Button>
                <Button
                  onClick={handleCreateNewCase}
                  variant="outline"
                  size="sm"
                  className="gap-2"
                >
                  <Plus className="h-4 w-4" />
                  Create
                </Button>
                <DialogClose asChild>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0 opacity-70 hover:opacity-100">
                    <X className="h-4 w-4" />
                    <span className="sr-only">Close</span>
                  </Button>
                </DialogClose>
              </div>
            </div>
          </DialogHeader>

          <div className="px-6 pb-6">
            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search cases by name, type, or status..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-3 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent bg-background"
                autoFocus
              />
            </div>

            <div className="space-y-4 max-h-[50vh] overflow-y-auto">
              {loading ? (
                <div className="text-center py-8 text-muted-foreground">
                  Loading cases...
                </div>
              ) : filteredCases.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  {searchQuery ? "No cases found matching your search." : "No cases found."}
                </div>
              ) : (
                <>
                  {openCases.length > 0 && (
                    <div>
                      <h3 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-2">
                        💼 Open Cases ({openCases.length})
                      </h3>
                      <div className="space-y-1">
                        {openCases.map((caseItem) => {
                          const isOwner = caseItem.membershipRole === 'owner'
                          const isCollaborator = Boolean(caseItem.membershipRole && !isOwner)
                          const canManage = isOwner || caseItem.membershipRole === 'admin'
                          return (
                          <div
                            key={caseItem.id}
                            className={cn(
                              "flex items-center justify-between p-3 rounded-lg transition-colors hover:bg-accent",
                              selectedCase?.id === caseItem.id && "bg-accent border border-primary"
                            )}
                          >
                            <div
                              className="flex-1 cursor-pointer"
                              onClick={() => handleCaseSelect(caseItem.id)}
                            >
                              <div className="font-medium text-sm flex items-center gap-2">
                                {caseItem.name}
                                {isCollaborator && !isOwner && (
                                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                    Shared
                                  </Badge>
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {caseItem.caseType}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {selectedCase?.id === caseItem.id && (
                                <Check className="h-4 w-4 text-primary" />
                              )}
                              {canManage && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleShareCase(caseItem)
                                    }}
                                    className="h-8 w-8 p-0 text-muted-foreground hover:text-primary hover:bg-primary/10"
                                    title="Share case"
                                  >
                                    <Share2 className="h-4 w-4" />
                                  </Button>
                                  {isOwner && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        handleDeleteCase(caseItem)
                                      }}
                                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                      title="Delete case"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        )})}
                      </div>
                    </div>
                  )}

                  {closedCases.length > 0 && (
                    <div>
                      <h3 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-2">
                        📁 Closed Cases ({closedCases.length})
                      </h3>
                      <div className="space-y-1">
                        {closedCases.map((caseItem) => {
                          const isOwner = caseItem.membershipRole === 'owner'
                          const isCollaborator = Boolean(caseItem.membershipRole && !isOwner)
                          const canManage = isOwner || caseItem.membershipRole === 'admin'
                          return (
                          <div
                            key={caseItem.id}
                            className={cn(
                              "flex items-center justify-between p-3 rounded-lg transition-colors hover:bg-accent",
                              selectedCase?.id === caseItem.id && "bg-accent border border-primary"
                            )}
                          >
                            <div
                              className="flex-1 cursor-pointer"
                              onClick={() => handleCaseSelect(caseItem.id)}
                            >
                              <div className="font-medium text-sm flex items-center gap-2">
                                {caseItem.name}
                                {isCollaborator && !isOwner && (
                                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                    Shared
                                  </Badge>
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {caseItem.caseType} • {caseItem.status}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {selectedCase?.id === caseItem.id && (
                                <Check className="h-4 w-4 text-primary" />
                              )}
                              {canManage && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleShareCase(caseItem)
                                    }}
                                    className="h-8 w-8 p-0 text-muted-foreground hover:text-primary hover:bg-primary/10"
                                    title="Share case"
                                  >
                                    <Share2 className="h-4 w-4" />
                                  </Button>
                                  {isOwner && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        handleDeleteCase(caseItem)
                                      }}
                                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                      title="Delete case"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        )})}
                      </div>
                    </div>
                  )}
                </>
              )}

            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create Case Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={handleCloseCreateDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Create New Case
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="case-name">Case Name *</Label>
              <Input
                id="case-name"
                placeholder="Enter case name"
                value={caseForm.name}
                onChange={(e) => setCaseForm(prev => ({ ...prev, name: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="case-type">Case Type *</Label>
              <Select value={caseForm.caseType} onValueChange={(value) => setCaseForm(prev => ({ ...prev, caseType: value }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Select case type" />
                </SelectTrigger>
                <SelectContent>
                  {CASE_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="client-name">Client Name</Label>
              <Input
                id="client-name"
                placeholder="Enter client name (optional)"
                value={caseForm.clientName}
                onChange={(e) => setCaseForm(prev => ({ ...prev, clientName: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="case-description">Description</Label>
              <textarea
                id="case-description"
                placeholder="Enter case description (optional)"
                value={caseForm.description}
                onChange={(e) => setCaseForm(prev => ({ ...prev, description: e.target.value }))}
                className="w-full min-h-[80px] px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent bg-background resize-none"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={handleCloseCreateDialog} disabled={createLoading}>
              Cancel
            </Button>
            <Button onClick={handleCreateCase} disabled={createLoading}>
              {createLoading ? "Creating..." : "Create Case"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Case Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Case</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &ldquo;{caseToDelete?.name}&rdquo;? This action cannot be undone and will permanently remove the case and all associated data.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteCase}
              disabled={deleteLoading}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteLoading ? "Deleting..." : "Delete Case"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Share Case / Collaboration Dialog */}
      <CollaborationDialog
        open={shareDialogOpen}
        onOpenChange={(open) => {
          setShareDialogOpen(open)
          if (!open) {
            setCaseToShare(null)
          }
        }}
      />
    </>
  )
}
