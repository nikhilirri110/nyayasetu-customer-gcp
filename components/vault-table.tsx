"use client"

import * as React from "react"
import { formatDistanceToNow } from 'date-fns';
import { cn } from "@/lib/utils"
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core"
import { restrictToVerticalAxis } from "@dnd-kit/modifiers"
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  EllipsisVerticalIcon,
  GripVerticalIcon,
  Columns3CogIcon,
  EyeIcon,
  Trash2Icon,
  ImageIcon,
  DownloadIcon,
  EditIcon,
  ExternalLinkIcon,
  CheckCircle2Icon,
  XCircleIcon,
  ShieldCheckIcon,
} from "lucide-react"
import {
  ColumnDef,
  ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  Row,
  SortingState,
  useReactTable,
  VisibilityState,
} from "@tanstack/react-table"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { isDocxMime } from "@/lib/acceptable-file-types"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"

import { pb, authHelpers } from "@/lib/pocketbase"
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
import { useDocumentViewer } from "@/components/document-viewer"
import { useCollaboration } from "@/components/collaboration-context"
import { useRouter } from "next/navigation"
import {
  findOrCreateEditorDocForFile,
  isEditableDoc,
  isNotSetUp,
  NOT_SET_UP_MESSAGE,
} from "@/lib/edit-as-doc"
import { approveDocument, revokeDocumentApproval } from "@/lib/collaboration-access"


// Define the Document type to match fetched data
type Document = {
  id: string
  file: string
  created: string
  name: string
  fileType: string
  /** '' historical upload · 'uploaded' has a linked editable doc · 'editable' created in the editor */
  docKind?: string
  fileSize: number
  caseId: string
  uploadedBy: string
  updated: string
  parent?: string
  approved?: boolean
  approvedBy?: string
  approvedAt?: string
  expand?: {
    approvedBy?: {
      id: string
      name?: string
      email?: string
      avatar?: string
    }
    uploadedBy?: {
      id: string
      name?: string
      email?: string
      avatar?: string
    }
  }
}

// Create a separate component for the drag handle
function DragHandle({ id }: { id: UniqueIdentifier }) {
  const { attributes, listeners } = useSortable({
    id,
  })

  return (
    <Button
      {...attributes}
      {...listeners}
      variant="ghost"
      size="icon"
      className="text-muted-foreground size-7 hover:bg-transparent"
    >
      <GripVerticalIcon className="text-muted-foreground size-3" />
      <span className="sr-only">Drag to reorder</span>
    </Button>
  )
}



// Actions cell extracted as a proper component to use hooks safely
function ActionsCell({
  row,
  onDelete,
  onRename,
  onApprove,
  onPreview,
  canDelete,
  canRename,
  canApprove,
}: {
  row: Row<Document>
  onDelete?: (id: string) => void
  onRename?: (id: string, newName: string) => void
  onApprove?: (id: string, approved: boolean) => void
  onPreview?: (document: Document) => void
  canDelete?: boolean
  canRename?: boolean
  canApprove?: boolean
}) {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false)
  const [renameDialogOpen, setRenameDialogOpen] = React.useState(false)
  const [newName, setNewName] = React.useState(row.original.name)
  const [loading, setLoading] = React.useState(false)
  const [renameLoading, setRenameLoading] = React.useState(false)
  const [approvalLoading, setApprovalLoading] = React.useState(false)

  // Recursively delete a folder and all its contents
  const deleteFolderRecursively = async (folderId: string): Promise<void> => {
    try {
      // Get all items in this folder (files and subfolders)
      const children = await pb.collection('documents').getFullList({
        filter: `parent="${folderId}"`,
      });

      // Delete all children recursively
      for (const child of children) {
        if (child.fileType === 'folder') {
          // Recursively delete subfolders
          await deleteFolderRecursively(child.id);
        } else {
          // Delete files directly
          await pb.collection('documents').delete(child.id);
        }
      }

      // Finally delete the folder itself
      await pb.collection('documents').delete(folderId);
    } catch (error) {
      console.error(`Failed to delete folder ${folderId} recursively:`, error);
      throw error;
    }
  };

  const handleApproval = async (approve: boolean) => {
    try {
      setApprovalLoading(true)
      if (approve) {
        const success = await approveDocument(row.original.id)
        if (success) {
          toast.success("Document approved successfully")
          onApprove?.(row.original.id, true)
        } else {
          toast.error("Failed to approve document")
        }
      } else {
        const success = await revokeDocumentApproval(row.original.id)
        if (success) {
          toast.success("Document approval revoked")
          onApprove?.(row.original.id, false)
        } else {
          toast.error("Failed to revoke approval")
        }
      }
    } catch (error) {
      console.error("Failed to update approval:", error)
      toast.error("Failed to update approval")
    } finally {
      setApprovalLoading(false)
    }
  }

  const handleDelete = async () => {
    try {
      setLoading(true)
      
      // Check if it's a folder and delete recursively
      if (row.original.fileType === 'folder') {
        await deleteFolderRecursively(row.original.id)
      } else {
        await pb.collection("documents").delete(row.original.id)
      }
      
      onDelete?.(row.original.id)
      setConfirmDeleteOpen(false)
    } catch (e) {
      console.error("Failed to delete document:", e)
      toast.error("Failed to delete. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const handleRename = async () => {
    if (!newName.trim()) {
      toast.error("Document name cannot be empty")
      return
    }

    if (newName.trim() === row.original.name) {
      setRenameDialogOpen(false)
      return
    }

    try {
      setRenameLoading(true)
      await pb.collection("documents").update(row.original.id, {
        name: newName.trim()
      })
      onRename?.(row.original.id, newName.trim())
      setRenameDialogOpen(false)
      toast.success("Document renamed successfully")
    } catch (error) {
      console.error("Failed to rename document:", error)
      toast.error("Failed to rename document. Please try again.")
    } finally {
      setRenameLoading(false)
    }
  }

  // Reset name when dialog opens
  React.useEffect(() => {
    if (renameDialogOpen) {
      setNewName(row.original.name)
    }
  }, [renameDialogOpen, row.original.name])



  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="data-[state=open]:bg-muted text-muted-foreground flex size-8"
            size="icon"
          >
            <EllipsisVerticalIcon />
            <span className="sr-only">Open menu</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {row.original.fileType !== 'folder' && (
            <>
              {row.original.file && onPreview && (
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.stopPropagation()
                    onPreview(row.original)
                  }}
                >
                  <span className="flex items-center">
                    <EyeIcon className="mr-2 size-4" />
                    Preview
                  </span>
                </DropdownMenuItem>
              )}
              {row.original.file && (
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.stopPropagation()
                    window.open(row.original.file, '_blank')
                  }}
                >
                  <span className="flex items-center">
                    <ExternalLinkIcon className="mr-2 size-4" />
                    Open in New Tab
                  </span>
                </DropdownMenuItem>
              )}
              {/* Approval actions */}
              {canApprove && (
                <>
                  <DropdownMenuSeparator />
                  {row.original.approved ? (
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.stopPropagation()
                        handleApproval(false)
                      }}
                      disabled={approvalLoading}
                    >
                      <span className="flex items-center">
                        <XCircleIcon className="mr-2 size-4 text-orange-500" />
                        {approvalLoading ? 'Revoking...' : 'Revoke Approval'}
                      </span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.stopPropagation()
                        handleApproval(true)
                      }}
                      disabled={approvalLoading}
                    >
                      <span className="flex items-center">
                        <CheckCircle2Icon className="mr-2 size-4 text-green-500" />
                        {approvalLoading ? 'Approving...' : 'Approve Document'}
                      </span>
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </>
          )}
          {canRename && (
            <DropdownMenuItem
              onSelect={(e) => {
                e.stopPropagation()
                setRenameDialogOpen(true)
              }}
            >
              <span className="flex items-center">
                <EditIcon className="mr-2 size-4" />
                Rename
              </span>
            </DropdownMenuItem>
          )}
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={(e) => {
                  e.stopPropagation()
                  setConfirmDeleteOpen(true)
                }}
                variant="destructive"
                className="text-red-500"
              >
                <span className="flex items-center text-red-500">
                  <Trash2Icon className="mr-2 size-4 text-red-500" />
                  Delete
                </span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>



      {/* Confirm Delete */}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {row.original.fileType === 'folder' ? 'Delete folder?' : 'Delete document?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {row.original.fileType === 'folder' ? (
                <>
                  This will permanently delete &quot;{row.original.name}&quot; and all its contents (files and subfolders). This action cannot be undone.
                </>
              ) : (
                <>
                  This will permanently delete &quot;{row.original.name}&quot;. This action cannot be undone.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={loading}>
              {loading ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

             {/* Rename Dialog */}
       <AlertDialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
         <AlertDialogContent className="max-w-md" onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename Document</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Enter a new name for this document:
                </p>
                                 <Input
                   value={newName}
                   onChange={(e) => setNewName(e.target.value)}
                   placeholder="Document name"
                   onKeyDown={(e) => {
                     if (e.key === 'Enter' && !e.shiftKey) {
                       e.preventDefault()
                       handleRename()
                     }
                   }}
                   onClick={(e) => e.stopPropagation()}
                   onFocus={(e) => e.stopPropagation()}
                   disabled={renameLoading}
                   autoFocus
                   className="w-full"
                 />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={renameLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRename}
              disabled={renameLoading || !newName.trim()}
            >
              {renameLoading ? "Renaming..." : "Rename"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </>
  )
}

const columns: ColumnDef<Document>[] = [
  {
    id: "drag",
    header: () => null,
    cell: ({ row }) => <DragHandle id={row.original.id} />,
    enableSorting: false,
    enableHiding: false,
  },
  {
    id: "select",
    header: ({ table }) => (
      <div className="flex items-center justify-center">
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && "indeterminate")
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="Select all"
        />
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center justify-center">
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Select row"
        />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "name",
    header: ({ column }) => (
      <Button
        variant="ghost"
        size="sm"
        className="h-8 px-2"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        aria-label="Sort by name"
        title="Sort by name"
      >
        Name
        <ChevronDownIcon
          className={`ml-1 size-4 transition-transform ${column.getIsSorted() === "desc" ? "rotate-180" : ""
            }`}
        />
      </Button>
    ),
    cell: ({ row }) => {
      const getFileIcon = (fileType: string, fileName: string) => {
        if (fileType === 'folder') {
          return (
            <img
              src="/folder.svg"
              alt="Folder"
              className="h-4 w-4 flex-shrink-0"
            />
          )
        }
        
        if (fileType === 'application/pdf') {
          return (
            <img
              src="/pdf.svg"
              alt="PDF"
              className="h-4 w-4 flex-shrink-0"
            />
          )
        }
        
        // Word documents
        if (isDocxMime(fileType, fileName)) {
          return (
            <img
              src="/word.svg"
              alt="Word"
              className="h-4 w-4 flex-shrink-0"
            />
          )
        }
        
        // Images - use file.svg as fallback or keep ImageIcon
        if (fileType.startsWith('image/')) {
          return <ImageIcon className="h-4 w-4 text-blue-500" />
        }
        
        // Default file icon
        return (
          <img
            src="/file.svg"
            alt="File"
            className="h-4 w-4 flex-shrink-0"
          />
        )
      }

      return (
        <div className="flex items-center gap-2">
          {getFileIcon(row.original.fileType, row.original.name)}
          <div className="font-medium truncate">{row.original.name}</div>
        </div>
      )
    },
    enableHiding: false,
  },
  {
    accessorKey: "fileType",
    header: "Type",
    cell: ({ row }) => {
      const ft = row.original.fileType
      const shortType =
        ft === "folder"
          ? "Folder"
          : ft === "application/pdf"
            ? "PDF"
            : isDocxMime(ft, row.original.name)
              ? "DOCX"
              : ft.startsWith("image/")
                ? "Image"
                : ft
      return (
        <Badge variant="outline" className="text-muted-foreground max-w-[8rem] truncate px-1.5" title={ft}>
          {shortType}
        </Badge>
      )
    },
  },
  {
    accessorKey: "fileSize",
    header: "Size",
    cell: ({ row }) => {
      if (row.original.fileType === 'folder') {
        return <span className="text-muted-foreground">—</span>
      }
      const formatFileSize = (bytes: number) => {
        if (bytes === 0) return '0 Bytes'
        const k = 1024
        const sizes = ['Bytes', 'KB', 'MB', 'GB']
        const i = Math.floor(Math.log(bytes) / Math.log(k))
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
      }
      return formatFileSize(row.original.fileSize)
    },
  },
  {
    accessorKey: "created",
    header: ({ column }) => (
      <Button
        variant="ghost"
        size="sm"
        className="h-8 px-2"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        aria-label="Sort by created date"
        title="Sort by created date"
      >
        Created
        <ChevronDownIcon
          className={`ml-1 size-4 transition-transform ${column.getIsSorted() === "desc" ? "rotate-180" : ""
            }`}
        />
      </Button>
    ),
    sortingFn: (rowA, rowB, columnId) => {
      const a = new Date((rowA.getValue<string>(columnId) || "")).getTime()
      const b = new Date((rowB.getValue<string>(columnId) || "")).getTime()
      const aNum = Number.isFinite(a) ? a : 0
      const bNum = Number.isFinite(b) ? b : 0
      return aNum === bNum ? 0 : aNum > bNum ? 1 : -1
    },
    sortDescFirst: true,
    cell: ({ row }) => {
      const d = new Date(row.original.created)
      return isNaN(d.getTime()) ? row.original.created : formatDistanceToNow(d, { addSuffix: true })
    },
  },
  {
    id: "createdBy",
    header: "Created By",
    cell: ({ row }) => {
      const uploader = row.original.expand?.uploadedBy
      if (!uploader) {
        return <span className="text-muted-foreground">—</span>
      }
      const displayName = uploader.name || uploader.email || "Unknown"
      const initials = (uploader.name || uploader.email || "U")
        .slice(0, 2)
        .toUpperCase()
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Avatar className="h-8 w-8 border-2 border-background">
                {uploader.avatar && (
                  <AvatarImage src={uploader.avatar} alt={displayName} />
                )}
                <AvatarFallback className="text-xs">
                  {initials}
                </AvatarFallback>
              </Avatar>
            </TooltipTrigger>
            <TooltipContent>
              <p className="font-medium">{displayName}</p>
              {uploader.email && (
                <p className="text-xs text-muted-foreground">{uploader.email}</p>
              )}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )
    },
  },
  {
    accessorKey: "approved",
    header: "Status",
    cell: ({ row }) => {
      if (row.original.fileType === 'folder') {
        return <span className="text-muted-foreground">—</span>
      }
      if (row.original.approved) {
        const approverName = row.original.expand?.approvedBy?.name || 
                            row.original.expand?.approvedBy?.email || 
                            'Unknown'
        return (
          <Badge variant="default" className="bg-green-500/10 text-green-600 border-green-500/20 flex items-center gap-1 w-fit">
            <CheckCircle2Icon className="h-3 w-3" />
            Approved
          </Badge>
        )
      }
      return (
        <Badge variant="outline" className="text-muted-foreground">
          Pending
        </Badge>
      )
    },
  },
  {
    id: "approvedBy",
    header: "Approved By",
    cell: ({ row }) => {
      if (row.original.fileType === "folder") {
        return <span className="text-muted-foreground">—</span>
      }
      const approver = row.original.expand?.approvedBy
      if (!row.original.approved || !approver) {
        return <span className="text-muted-foreground">—</span>
      }
      const displayName = approver.name || approver.email || "Unknown"
      const initials = (approver.name || approver.email || "U")
        .slice(0, 2)
        .toUpperCase()
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Avatar className="h-8 w-8 border-2 border-background">
                {approver.avatar && (
                  <AvatarImage src={approver.avatar} alt={displayName} />
                )}
                <AvatarFallback className="text-xs">
                  {initials}
                </AvatarFallback>
              </Avatar>
            </TooltipTrigger>
            <TooltipContent>
              <p className="font-medium">{displayName}</p>
              {approver.email && (
                <p className="text-xs text-muted-foreground">{approver.email}</p>
              )}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )
    },
  },
  {
    accessorKey: "approvedAt",
    header: ({ column }) => (
      <Button
        variant="ghost"
        size="sm"
        className="h-8 px-2"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        aria-label="Sort by approved date"
        title="Sort by approved date"
      >
        Approved At
        <ChevronDownIcon
          className={`ml-1 size-4 transition-transform ${column.getIsSorted() === "desc" ? "rotate-180" : ""}`}
        />
      </Button>
    ),
    sortingFn: (rowA, rowB, columnId) => {
      const a = new Date((rowA.getValue<string>(columnId) || "")).getTime()
      const b = new Date((rowB.getValue<string>(columnId) || "")).getTime()
      const aNum = Number.isFinite(a) ? a : 0
      const bNum = Number.isFinite(b) ? b : 0
      return aNum === bNum ? 0 : aNum > bNum ? 1 : -1
    },
    sortDescFirst: true,
    cell: ({ row }) => {
      if (row.original.fileType === "folder") {
        return <span className="text-muted-foreground">—</span>
      }
      const approvedAt = row.original.approvedAt
      if (!approvedAt || !row.original.approved) {
        return <span className="text-muted-foreground">—</span>
      }
      const d = new Date(approvedAt)
      return isNaN(d.getTime()) ? approvedAt : formatDistanceToNow(d, { addSuffix: true })
    },
  },
  {
    id: "actions",
    cell: ({ row, table }) => (
      <ActionsCell
        row={row}
        onDelete={(id) => {
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.deleteDocument?.(id)
        }}
        onRename={(id, newName) => {
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.renameDocument?.(id, newName)
        }}
        onApprove={(id, approved) => {
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.approveDocument?.(id, approved)
        }}
        onPreview={(document) => {
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.previewDocument?.(document)
        }}
        canDelete={
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.canDelete ?? true
        }
        canRename={
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.canRename ?? true
        }
        canApprove={
          // @ts-expect-error meta typing is optional
          table?.options?.meta?.canApprove ?? false
        }
      />
    ),
  },
]

function DraggableRow({ row, onPreview, onFolderClick, changed = false }: { row: Row<Document>; onPreview?: (document: Document) => void; onFolderClick?: (folderId: string, folderName: string) => void; changed?: boolean }) {
  const { transform, transition, setNodeRef, isDragging } = useSortable({
    id: row.original.id,
  })

  const handleRowClick = (e: React.MouseEvent) => {
    // Don't trigger on checkbox, drag handle, or action button clicks
    const target = e.target as HTMLElement
    if (target.closest('[data-slot="checkbox"]') ||
      target.closest('button') ||
      target.closest('[role="button"]') ||
      target.closest('[data-radix-collection-item]') || // Dropdown menu items
      target.closest('[role="menuitem"]') || // Menu items
      target.closest('[role="menu"]') || // Menu container
      target.closest('[role="dialog"]') || // Dialog content
      target.closest('[data-radix-dialog-content]') || // Radix dialog content
      target.closest('input') || // Input fields
      target.closest('textarea')) { // Text areas
      return
    }

    // Handle folder clicks
    if (row.original.fileType === 'folder' && onFolderClick) {
      onFolderClick(row.original.id, row.original.name)
      return
    }

    // Open the previewer for any file row; the viewer's fallback panel covers
    // types it can't render inline (offers Download / Open in tab there).
    // Editor-created docs (docKind "editable") have NO stored file — they
    // must still open (into the doc editor), so don't gate those on `file`.
    if (
      row.original.fileType !== 'folder' &&
      (row.original.file || row.original.docKind === 'editable') &&
      onPreview
    ) {
      onPreview(row.original)
    }
  }

  return (
    <TableRow
      data-state={row.getIsSelected() && "selected"}
      data-dragging={isDragging}
      ref={setNodeRef}
      className={cn(
        "relative z-0 data-[dragging=true]:z-10 data-[dragging=true]:opacity-80 cursor-pointer transition-colors hover:bg-muted/50",
        // Flash a row someone else just created, moved or renamed, so a live
        // reorganization is legible rather than the table silently rearranging.
        changed && "bg-primary/10"
      )}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
      onClick={handleRowClick}
    >
      {row.getVisibleCells().map((cell) => (
        <TableCell key={cell.id}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </TableCell>
      ))}
    </TableRow>
  )
}

/** Module-level so the default prop is referentially stable across renders. */
const EMPTY_CHANGED_IDS: Set<string> = new Set()

export interface VaultDataTableHandle {
  /** Open the same preview (PDF drawer / DOCX drawer / new tab) the row menu uses, for a given document record. */
  openPreviewForDoc: (doc: Document) => void
}

export const VaultDataTable = React.forwardRef<VaultDataTableHandle, {
  data: Document[]
  onBulkDelete?: (ids: string[]) => Promise<void>
  onFolderClick?: (folderId: string, folderName: string) => void
  canDelete?: boolean
  canRename?: boolean
  canApprove?: boolean
  onRefresh?: () => void
  /** Ids changed by someone else in the last moment — briefly highlighted. */
  changedIds?: Set<string>
}>(function VaultDataTable({
  data: initialData,
  onBulkDelete,
  onFolderClick,
  canDelete = true,
  canRename = true,
  canApprove = false,
  onRefresh,
  changedIds = EMPTY_CHANGED_IDS,
}, ref) {
  const [data, setData] = React.useState(() => initialData)
  // Keep internal data in sync with prop updates (e.g., after async fetch)
  React.useEffect(() => {
    setData(initialData)
  }, [initialData])
  const [rowSelection, setRowSelection] = React.useState({})
  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>({})
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  )
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [pagination, setPagination] = React.useState({
    pageIndex: 0,
    pageSize: 10,
  })

  // Search state
  const [search, setSearch] = React.useState("")

  // Bulk delete state
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false)
  const [bulkDeleteLoading, setBulkDeleteLoading] = React.useState(false)

  // Bulk download state
  const [bulkDownloadLoading, setBulkDownloadLoading] = React.useState(false)

  const viewer = useDocumentViewer()

  const sortableId = React.useId()
  const sensors = useSensors(
    // Small distance prevents accidental drag start on click/scroll
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // Long-press on touch so normal scrolling feels responsive on mobile
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, {})
  )

  // Apply search to data for display - folders first, then files
  const displayData = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = (data || []).filter((doc) => {
      const matchesQuery =
        !q ||
        doc.name.toLowerCase().includes(q) ||
        doc.fileType.toLowerCase().includes(q) ||
        (doc.caseId && doc.caseId.toLowerCase().includes(q))
      return matchesQuery
    })
    // Sort: folders first, then files, maintaining original sort within each group
    return filtered.sort((a, b) => {
      if (a.fileType === 'folder' && b.fileType !== 'folder') return -1
      if (a.fileType !== 'folder' && b.fileType === 'folder') return 1
      return 0
    })
  }, [data, search])

  // Define a proper type for meta to avoid any
  interface TableMeta {
    deleteDocument: (id: string) => void
    renameDocument: (id: string, newName: string) => void
    approveDocument: (id: string, approved: boolean) => void
    previewDocument: (document: Document) => void
    canDelete: boolean
    canRename: boolean
    canApprove: boolean
  }

  // Open a document: editable kinds land in the doc editor (unified-docs spec
  // §2 — the editable version is canonical), everything else opens the preview
  // overlay. Takes the full record (rather than an id looked up in `data`) so
  // callers aren't limited to documents already loaded into this table.
  const router = useRouter()
  const openPreviewForDoc = React.useCallback((document: Document) => {
    const openViewer = () =>
      viewer.open({
        id: document.id,
        name: document.name,
        url: document.file,
        fileType: document.fileType,
      })

    const isEditable =
      document.fileType !== "folder" &&
      (document.docKind === "editable" || isEditableDoc({ name: document.name, fileType: document.fileType }))
    const userId = pb.authStore.record?.id
    if (!isEditable || !userId) {
      openViewer()
      return
    }

    void (async () => {
      try {
        const docId = await findOrCreateEditorDocForFile(pb, {
          caseId: document.caseId,
          userId,
          doc: { name: document.name, url: document.file, fileType: document.fileType },
          fileId: document.id,
        })
        router.push(`/dashboard/${document.caseId}/docs/${docId}`)
      } catch (err) {
        console.error("Failed to open document for editing:", err)
        if (isNotSetUp(err)) toast.error(NOT_SET_UP_MESSAGE)
        // Fall back to the read-only preview so the file still opens.
        openViewer()
      }
    })()
  }, [viewer, router])

  React.useImperativeHandle(ref, () => ({ openPreviewForDoc }), [openPreviewForDoc])

  // Handle bulk download
  const handleBulkDownload = async () => {
    const selectedRows = table.getFilteredSelectedRowModel().rows
    const selectedDocuments = selectedRows.map(row => row.original).filter(doc => doc.fileType !== 'folder')

    if (selectedDocuments.length === 0) {
      toast.error("No files selected for download")
      return
    }

    setBulkDownloadLoading(true)

    try {
      if (selectedDocuments.length === 1) {
        // Single file - direct download
        const doc = selectedDocuments[0]
        const response = await fetch(doc.file)
        if (!response.ok) throw new Error(`Failed to fetch ${doc.name}`)

        const blob = await response.blob()
        const url = window.URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = doc.name
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        window.URL.revokeObjectURL(url)
        toast.success("File download started")
      } else {
        // Multiple files - create ZIP
        const { default: JSZip } = await import("jszip")
        const zip = new JSZip()
        let successCount = 0
        let errorCount = 0

        // Show progress toast
        toast.loading(`Preparing ${selectedDocuments.length} files for download...`, {
          id: 'bulk-download'
        })

        // Add files to ZIP
        for (const doc of selectedDocuments) {
          try {
            const response = await fetch(doc.file)
            if (!response.ok) throw new Error(`Failed to fetch ${doc.name}`)

            const blob = await response.blob()

            // Handle duplicate filenames by adding a counter
            let fileName = doc.name
            let counter = 1
            while (zip.file(fileName)) {
              const nameParts = doc.name.split('.')
              if (nameParts.length > 1) {
                const extension = nameParts.pop()
                const baseName = nameParts.join('.')
                fileName = `${baseName} (${counter}).${extension}`
              } else {
                fileName = `${doc.name} (${counter})`
              }
              counter++
            }

            zip.file(fileName, blob)
            successCount++

            // Update progress
            toast.loading(`Added ${successCount}/${selectedDocuments.length} files to archive...`, {
              id: 'bulk-download'
            })
          } catch (error) {
            console.error(`Failed to add ${doc.name} to ZIP:`, error)
            errorCount++
          }
        }

        if (successCount === 0) {
          toast.error("Failed to download any files", { id: 'bulk-download' })
          return
        }

        // Generate ZIP file
        toast.loading("Creating archive...", { id: 'bulk-download' })
        const zipBlob = await zip.generateAsync({
          type: "blob",
          compression: "DEFLATE",
          compressionOptions: { level: 6 }
        })

        // Download ZIP file
        const url = window.URL.createObjectURL(zipBlob)
        const link = document.createElement('a')
        link.href = url

        // Create a meaningful filename
        const timestamp = new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')
        const caseInfo = selectedDocuments[0]?.caseId ? `case-files` : 'documents'
        link.download = `${caseInfo}-${timestamp}.zip`

        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        window.URL.revokeObjectURL(url)

        // Success message
        if (errorCount === 0) {
          toast.success(`Successfully downloaded ${successCount} files as ZIP archive`, {
            id: 'bulk-download'
          })
        } else {
          toast.warning(`Downloaded ${successCount} files as ZIP (${errorCount} files failed)`, {
            id: 'bulk-download'
          })
        }
      }
    } catch (error) {
      console.error("Failed to download documents:", error)
      toast.error("Failed to download files. Please try again.", { id: 'bulk-download' })
    } finally {
      setBulkDownloadLoading(false)
    }
  }

  // Recursively delete a folder and all its contents
  const deleteFolderRecursively = async (folderId: string): Promise<void> => {
    try {
      // Get all items in this folder (files and subfolders)
      const children = await pb.collection('documents').getFullList({
        filter: `parent="${folderId}"`,
      });

      // Delete all children recursively
      for (const child of children) {
        if (child.fileType === 'folder') {
          // Recursively delete subfolders
          await deleteFolderRecursively(child.id);
        } else {
          // Delete files directly
          await pb.collection('documents').delete(child.id);
        }
      }

      // Finally delete the folder itself
      await pb.collection('documents').delete(folderId);
    } catch (error) {
      console.error(`Failed to delete folder ${folderId} recursively:`, error);
      throw error;
    }
  };

  // Handle bulk delete
  const handleBulkDelete = async () => {
    const selectedRows = table.getFilteredSelectedRowModel().rows
    const selectedIds = selectedRows.map(row => row.original.id)

    if (selectedIds.length === 0) {
      toast.error("No files selected for deletion")
      return
    }

    setBulkDeleteLoading(true)
    try {
      if (onBulkDelete) {
        await onBulkDelete(selectedIds)
      } else {
        // Fallback: delete individually with recursive folder deletion
        for (const row of selectedRows) {
          if (row.original.fileType === 'folder') {
            await deleteFolderRecursively(row.original.id);
          } else {
            await pb.collection("documents").delete(row.original.id);
          }
        }
      }

      // Update local state
      setData(prev => prev.filter(doc => !selectedIds.includes(doc.id)))
      setRowSelection({})
      setBulkDeleteOpen(false)
      toast.success(`Successfully deleted ${selectedIds.length} item(s)`)
    } catch (error) {
      console.error("Failed to delete documents:", error)
      toast.error("Failed to delete some files. Please try again.")
    } finally {
      setBulkDeleteLoading(false)
    }
  }

  const table = useReactTable<Document>({
    data: displayData,
    columns,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
      pagination,
    },
    getRowId: (row) => row.id,
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    // Provide a meta updater so cells can optimistically update dataset
    meta: {
      deleteDocument: (id) => {
        setData((prev) => prev.filter((doc) => doc.id !== id))
      },
      renameDocument: (id, newName) => {
        setData((prev) => prev.map((doc) =>
          doc.id === id ? { ...doc, name: newName } : doc
        ))
      },
      previewDocument: (document) => {
        openPreviewForDoc(document)
      },
      approveDocument: (id, approved) => {
        const currentUser = authHelpers.getCurrentUser()
        setData((prev) =>
          prev.map((doc) => {
            if (doc.id !== id) return doc
            if (approved && currentUser) {
              return {
                ...doc,
                approved: true,
                approvedBy: currentUser.id,
                approvedAt: new Date().toISOString(),
                expand: {
                  ...doc.expand,
                  approvedBy: {
                    id: currentUser.id,
                    name: (currentUser as { name?: string }).name,
                    email: (currentUser as { email?: string }).email,
                    avatar: currentUser && (currentUser as any).avatar
                      ? pb.files.getURL((currentUser as any).id, (currentUser as any).avatar)
                      : undefined,
                  },
                },
              }
            }
            return {
              ...doc,
              approved: false,
              approvedBy: undefined,
              approvedAt: undefined,
              expand: doc.expand ? { ...doc.expand, approvedBy: undefined } : undefined,
            }
          })
        )
        onRefresh?.()
      },
      canDelete,
      canRename,
      canApprove,
    } as TableMeta,
  })

  // Get selected documents info for confirmation dialog
  const selectedRows = table.getFilteredSelectedRowModel().rows
  const selectedCount = selectedRows.length

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (active && over && active.id !== over.id) {
      setData((prev) => {
        const oldIndex = prev.findIndex((doc) => doc.id === active.id)
        const newIndex = prev.findIndex((doc) => doc.id === over.id)
        if (oldIndex === -1 || newIndex === -1) return prev
        return arrayMove(prev, oldIndex, newIndex)
      })
    }
  }

  return (
    <Tabs
      defaultValue="outline"
      className="min-w-0 w-full flex-col justify-start gap-6"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 min-w-0 items-center gap-2">
          <Label htmlFor="document-search" className="sr-only">
            Search
          </Label>
          <Input
            id="document-search"
            placeholder="Search documents by name, type ..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {selectedCount > 0 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2 text-xs sm:text-sm"
                onClick={handleBulkDownload}
                disabled={bulkDownloadLoading || bulkDeleteLoading}
              >
                <DownloadIcon className="h-4 w-4 mr-2" />
                {bulkDownloadLoading ? "Downloading..." : `Download ${selectedCount}`}
              </Button>
              {canDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-8 px-2 text-xs sm:text-sm"
                  onClick={() => setBulkDeleteOpen(true)}
                  disabled={bulkDeleteLoading || bulkDownloadLoading}
                >
                  <Trash2Icon className="h-4 w-4 mr-2" />
                  Delete {selectedCount} file{selectedCount === 1 ? '' : 's'}
                </Button>
              )}
            </div>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8">
                <Columns3CogIcon className="h-4 w-4" />
                <span className="hidden lg:inline">Customize Columns</span>
                <span className="lg:hidden">Columns</span>
                <ChevronDownIcon className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {table
                .getAllColumns()
                .filter(
                  (column) =>
                    typeof column.accessorFn !== "undefined" &&
                    column.getCanHide()
                )
                .map((column) => {
                  return (
                    <DropdownMenuCheckboxItem
                      key={column.id}
                      className="capitalize"
                      checked={column.getIsVisible()}
                      onCheckedChange={(value) =>
                        column.toggleVisibility(!!value)
                      }
                    >
                      {column.id}
                    </DropdownMenuCheckboxItem>
                  )
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <TabsContent
        value="outline"
        className="relative flex min-w-0 flex-col gap-4"
      >
        <div className="min-w-0 overflow-x-auto rounded-lg border">
          <DndContext
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
            sensors={sensors}
            id={sortableId}
          >
            <Table>
              <TableHeader className="bg-muted sticky top-0 z-10">
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      return (
                        <TableHead key={header.id} colSpan={header.colSpan}>
                          {header.isPlaceholder
                            ? null
                            : flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                        </TableHead>
                      )
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody className="**:data-[slot=table-cell]:first:w-8">
                {table.getRowModel().rows?.length ? (
                  <SortableContext
                    items={table.getRowModel().rows.map((r) => r.original.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {table.getRowModel().rows.map((row) => (
                      <DraggableRow key={row.id} row={row} onPreview={openPreviewForDoc} onFolderClick={onFolderClick} changed={changedIds.has(row.original.id)} />
                    ))}
                  </SortableContext>
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={columns.length}
                      className="h-24 text-center"
                    >
                      No documents found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </DndContext>
        </div>
        <div className="flex items-center justify-between">
          <div className="text-muted-foreground hidden flex-1 text-sm lg:flex">
            {table.getFilteredSelectedRowModel().rows.length} of{" "}
            {table.getFilteredRowModel().rows.length} document(s) selected.
          </div>
          <div className="flex w-full items-center gap-8 lg:w-fit">
            <div className="hidden items-center gap-2 lg:flex">
              <Label htmlFor="rows-per-page" className="text-sm font-medium">
                Rows per page
              </Label>
              <Select
                value={`${table.getState().pagination.pageSize}`}
                onValueChange={(value) => {
                  table.setPageSize(Number(value))
                }}
              >
                <SelectTrigger size="sm" className="w-20" id="rows-per-page">
                  <SelectValue
                    placeholder={table.getState().pagination.pageSize}
                  />
                </SelectTrigger>
                <SelectContent side="top">
                  {[10, 20, 30, 40, 50].map((pageSize) => (
                    <SelectItem key={pageSize} value={`${pageSize}`}>
                      {pageSize}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex w-fit items-center justify-center text-sm font-medium">
              Page {table.getState().pagination.pageIndex + 1} of{" "}
              {table.getPageCount()}
            </div>
            <div className="ml-auto flex items-center gap-2 lg:ml-0">
              <Button
                variant="outline"
                className="hidden h-8 w-8 p-0 lg:flex"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Go to first page</span>
                <ChevronsLeftIcon />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Go to previous page</span>
                <ChevronLeftIcon />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Go to next page</span>
                <ChevronRightIcon />
              </Button>
              <Button
                variant="outline"
                className="hidden size-8 lg:flex"
                size="icon"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Go to last page</span>
                <ChevronsRightIcon />
              </Button>
            </div>
          </div>
        </div>
      </TabsContent>

      {/* Bulk Delete Confirmation Dialog */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent className="max-w-sm sm:max-w-md max-h-[80vh] flex flex-col">
          <AlertDialogHeader className="flex-shrink-0">
            <AlertDialogTitle className="text-base leading-tight">
              Delete {selectedCount} item{selectedCount === 1 ? '' : 's'}?
            </AlertDialogTitle>
          </AlertDialogHeader>

          <div className="flex-1 overflow-hidden">
            <AlertDialogDescription asChild>
              <div className="space-y-3 h-full flex flex-col text-muted-foreground text-sm">
                <div className="text-sm">
                  {(() => {
                    const selectedRows = table.getFilteredSelectedRowModel().rows;
                    const hasFolders = selectedRows.some(row => row.original.fileType === 'folder');
                    if (hasFolders) {
                      return `This will permanently delete the selected ${selectedCount} item${selectedCount === 1 ? '' : 's'} (folders and their contents will be deleted recursively):`;
                    }
                    return `This will permanently delete the selected ${selectedCount} file${selectedCount === 1 ? '' : 's'}:`;
                  })()}
                </div>

                <div className="flex-1 min-h-0 max-h-48 overflow-y-auto rounded border bg-muted/30 p-3">
                  <ul className="space-y-2 text-sm">
                    {selectedRows.map(row => (
                      <li key={row.original.id} className="flex items-start gap-2">
                        <span className="text-muted-foreground mt-1 flex-shrink-0">•</span>
                        <span className="break-words text-foreground leading-relaxed">
                          {row.original.name}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="font-medium text-destructive text-sm flex-shrink-0">
                  This action cannot be undone.
                </div>
              </div>
            </AlertDialogDescription>
          </div>

          <AlertDialogFooter className="flex-shrink-0 mt-4">
            <AlertDialogCancel disabled={bulkDeleteLoading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={bulkDeleteLoading}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {bulkDeleteLoading ? "Deleting..." : `Delete ${selectedCount}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  )
})
