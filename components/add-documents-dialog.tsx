"use client"

import { useState, useEffect, useCallback } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FileText, RefreshCwIcon, Folder, ChevronRight, Home, MoreVertical } from "lucide-react"
import { useCase } from "@/components/case-context"
import pb, { dataHelpers } from "@/lib/pocketbase"
import { toast } from "sonner"
import { formatDistanceToNow } from "date-fns"

interface Document {
  id: string
  name: string
  file: string
  fileType: string
  category: string
  fileSize: number
  caseId: string
  created: string
  parent?: string
  documentCount?: number // For folders
}

interface FolderPath {
  id: string
  name: string
}

interface AddDocumentsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDocumentsAdded: (documentIds: string[]) => void
  existingDocumentIds?: string[]
}

export function AddDocumentsDialog({
  open,
  onOpenChange,
  onDocumentsAdded,
  existingDocumentIds = [],
}: AddDocumentsDialogProps) {
  const { selectedCase } = useCase()
  const [documents, setDocuments] = useState<Document[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null)
  const [folderPath, setFolderPath] = useState<FolderPath[]>([])

  // Recursively count all documents in a folder (including subfolders)
  const countDocumentsInFolder = useCallback(async (folderId: string): Promise<number> => {
    try {
      const children = await pb.collection('documents').getFullList({
        filter: `caseId="${selectedCase!.id}" && parent="${folderId}"`,
      })

      let count = 0
      for (const child of children) {
        if (child.fileType === 'folder') {
          // Recursively count documents in subfolders
          count += await countDocumentsInFolder(child.id)
        } else {
          // Count files
          count++
        }
      }
      return count
    } catch (error) {
      console.error('Error counting documents in folder:', error)
      return 0
    }
  }, [selectedCase])

  const fetchDocuments = useCallback(async (folderId: string | null = null) => {
    if (!selectedCase) {
      setDocuments([])
      return
    }

    setLoading(true)
    try {
      let filter = `caseId="${selectedCase.id}"`
      if (folderId) {
        filter += ` && parent="${folderId}"`
      } else {
        filter += ` && (parent="" || parent=null)`
      }

      const response = await dataHelpers.fetchCollectionData("documents", {
        sort: "-created",
        filter: filter,
      })

      if (response.success && response.records) {
        const docs = await Promise.all(
          response.records.map(async (doc: any) => {
            const baseDoc = {
              id: doc.id,
              name: doc.name,
              file: doc.file,
              fileType: doc.fileType || "unknown",
              category: doc.category || "Uncategorized",
              fileSize: doc.fileSize || 0,
              caseId: doc.caseId,
              created: doc.created,
              parent: doc.parent,
            }

            // If it's a folder, count documents inside
            if (doc.fileType === 'folder') {
              const count = await countDocumentsInFolder(doc.id)
              return { ...baseDoc, documentCount: count }
            }

            return baseDoc
          })
        )

        // Sort: folders first, then files, both by creation date (newest first)
        const sorted = docs.sort((a, b) => {
          if (a.fileType === 'folder' && b.fileType !== 'folder') return -1
          if (a.fileType !== 'folder' && b.fileType === 'folder') return 1
          const dateA = new Date(a.created).getTime()
          const dateB = new Date(b.created).getTime()
          return dateB - dateA
        })

        setDocuments(sorted)
      }
    } catch (error) {
      console.error("Failed to fetch documents:", error)
      toast.error("Failed to load documents")
    } finally {
      setLoading(false)
    }
  }, [selectedCase, countDocumentsInFolder])

  // Load folder path when navigating
  const loadFolderPath = useCallback(async (folderId: string | null) => {
    if (!folderId) {
      setFolderPath([])
      return
    }

    try {
      const path: FolderPath[] = []
      let currentId: string | null = folderId

      while (currentId) {
        const folder: any = await pb.collection('documents').getOne(currentId)
        path.unshift({ id: folder.id, name: folder.name })
        currentId = folder.parent || null
      }

      setFolderPath(path)
    } catch (error) {
      console.error('Failed to load folder path:', error)
    }
  }, [])

  useEffect(() => {
    if (open && selectedCase) {
      setCurrentFolderId(null)
      setFolderPath([])
      fetchDocuments(null)
      setSelectedIds(new Set())
      setSearchQuery("")
    }
  }, [open, selectedCase, fetchDocuments])

  // Update folder path when currentFolderId changes
  useEffect(() => {
    if (currentFolderId) {
      loadFolderPath(currentFolderId)
    } else {
      setFolderPath([])
    }
  }, [currentFolderId, loadFolderPath])

  const handleFolderClick = (folderId: string) => {
    setCurrentFolderId(folderId)
    fetchDocuments(folderId)
    setSelectedIds(new Set()) // Clear selection when navigating
  }

  const handleBreadcrumbClick = (index: number) => {
    if (index === -1) {
      // Root level
      setCurrentFolderId(null)
      fetchDocuments(null)
    } else {
      // Navigate to specific folder in path
      const targetFolder = folderPath[index]
      setCurrentFolderId(targetFolder.id)
      fetchDocuments(targetFolder.id)
    }
    setSelectedIds(new Set()) // Clear selection when navigating
  }

  const filteredDocuments = documents.filter((doc) => {
    const matchesSearch = doc.name.toLowerCase().includes(searchQuery.toLowerCase())
    const notAlreadyAdded = !existingDocumentIds.includes(doc.id)
    // Only show files in search results, or show all if no search
    if (searchQuery) {
      return matchesSearch && notAlreadyAdded && doc.fileType !== 'folder'
    }
    return notAlreadyAdded
  })

  // Get all selectable items (files only, excluding folders)
  const selectableDocuments = documents.filter((doc) => {
    const notAlreadyAdded = !existingDocumentIds.includes(doc.id)
    return doc.fileType !== 'folder' && notAlreadyAdded
  })

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const toggleSelectAll = () => {
    if (selectedIds.size === selectableDocuments.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(selectableDocuments.map((d) => d.id)))
    }
  }

  const handleAdd = () => {
    if (selectedIds.size === 0) {
      toast.error("Please select at least one document")
      return
    }
    onDocumentsAdded(Array.from(selectedIds))
    setSelectedIds(new Set())
    onOpenChange(false)
  }

  const getFileIcon = (fileType: string, fileName: string) => {
    if (fileType === 'folder') return null
    
    const ext = fileName.split('.').pop()?.toLowerCase()
    
    // Check file extension first, then MIME type
    if (ext === 'pdf' || fileType === 'application/pdf') {
      return <img src="/pdf.svg" alt="PDF" className="h-5 w-5" />
    }
    if (['txt', 'md', 'json', 'xml', 'csv'].includes(ext || '') || fileType.includes('text')) {
      return <FileText className="h-5 w-5 text-muted-foreground" />
    }
    if (['doc', 'docx'].includes(ext || '') || fileType.includes('word')) {
      return <img src="/word.svg" alt="Word" className="h-5 w-5" />
    }
    if (fileType.includes('image')) {
      return <FileText className="h-5 w-5 text-muted-foreground" />
    }
    
    return <FileText className="h-5 w-5 text-muted-foreground" />
  }

  const formatDate = (dateString: string) => {
    try {
      return formatDistanceToNow(new Date(dateString), { addSuffix: true })
    } catch {
      return new Date(dateString).toLocaleDateString()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col overflow-hidden p-0 [&>button]:z-10">
        <div className="flex flex-col h-full max-h-[85vh] overflow-hidden">
          <DialogHeader className="flex-shrink-0 px-6 pt-6 pb-4">
            <DialogTitle>Add Documents to Table Review</DialogTitle>
            <DialogDescription>
              Select documents from your case vault to add as rows in this table review.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 flex-1 min-h-0 flex flex-col overflow-hidden px-6">
          {/* Breadcrumb Navigation */}
          <div className="flex items-center gap-2 text-sm flex-shrink-0 overflow-x-auto">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 flex-shrink-0"
              onClick={() => handleBreadcrumbClick(-1)}
            >
              <Home className="h-3 w-3 mr-1" />
              Root
            </Button>
            {folderPath.map((folder, index) => (
              <div key={folder.id} className="flex items-center gap-2 flex-shrink-0">
                <ChevronRight className="h-3 w-3 text-muted-foreground" />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2"
                  onClick={() => handleBreadcrumbClick(index)}
                >
                  {folder.name}
                </Button>
              </div>
            ))}
          </div>

          {/* Search */}
          <div className="flex items-center gap-2 flex-shrink-0">
            <Input
              placeholder="Search documents..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1"
            />
            <Button variant="outline" size="icon" onClick={() => fetchDocuments(currentFolderId)} disabled={loading}>
              <RefreshCwIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>

          {/* Select All Header */}
          {!searchQuery && selectableDocuments.length > 0 && (
            <div className="flex items-center space-x-2 pb-2 border-b flex-shrink-0">
              <Checkbox
                checked={selectedIds.size === selectableDocuments.length && selectableDocuments.length > 0}
                onCheckedChange={toggleSelectAll}
                id="select-all"
              />
              <Label htmlFor="select-all" className="text-sm font-medium cursor-pointer">
                Select All ({selectableDocuments.length} files)
              </Label>
            </div>
          )}

          {/* File/Folder List */}
          <div className="flex-1 min-h-0 border rounded-md overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <RefreshCwIcon className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (searchQuery ? filteredDocuments : documents).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <FileText className="h-12 w-12 text-muted-foreground mb-4 opacity-50" />
                <p className="text-sm text-muted-foreground">
                  {searchQuery ? "No documents match your search" : "No documents available"}
                </p>
              </div>
            ) : (
              <div className="p-2">
                {(searchQuery ? filteredDocuments : documents).map((item) => {
                const isFolder = item.fileType === 'folder'
                const isSelected = selectedIds.has(item.id)
                const isAlreadyAdded = existingDocumentIds.includes(item.id)

                if (isFolder) {
                  return (
                    <div
                      key={item.id}
                      className="flex items-center space-x-3 p-3 rounded-md hover:bg-muted/50 cursor-pointer group"
                      onClick={() => handleFolderClick(item.id)}
                    >
                      <div className="w-5 h-5 flex-shrink-0" /> {/* Spacer for checkbox alignment */}
                      <Folder className="h-5 w-5 text-yellow-500 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{item.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.documentCount ?? 0} document{item.documentCount !== 1 ? 's' : ''}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  )
                }

                // File item
                return (
                  <div
                    key={item.id}
                    className={`flex items-center space-x-3 p-3 rounded-md hover:bg-muted/50 cursor-pointer ${
                      isAlreadyAdded ? 'opacity-50' : ''
                    }`}
                    onClick={() => !isAlreadyAdded && toggleSelection(item.id)}
                  >
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleSelection(item.id)}
                      onClick={(e) => e.stopPropagation()}
                      disabled={isAlreadyAdded}
                    />
                    <div className="w-5 h-5 flex items-center justify-center flex-shrink-0">
                      {getFileIcon(item.fileType, item.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{item.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(item.created)}
                      </p>
                    </div>
                    {isAlreadyAdded && (
                      <span className="text-xs text-muted-foreground">Already added</span>
                    )}
                    <MoreVertical className="h-4 w-4 text-muted-foreground flex-shrink-0 opacity-0" />
                  </div>
                )
              })}
              </div>
            )}
          </div>
          </div>

          <DialogFooter className="flex-shrink-0 px-6 pb-6 pt-4 border-t">
            <div className="flex items-center justify-between w-full">
              <span className="text-sm text-muted-foreground">
                {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'No selection'}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button onClick={handleAdd} disabled={selectedIds.size === 0}>
                  Add {selectedIds.size > 0 ? `${selectedIds.size} ` : ""}Document{selectedIds.size !== 1 ? "s" : ""}
                </Button>
              </div>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}

