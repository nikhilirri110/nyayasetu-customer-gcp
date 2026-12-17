"use client"

import * as React from "react"
import {
  ColumnDef,
  ColumnFiltersState,
  ColumnSizingState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
  VisibilityState,
  RowSelectionState,
} from "@tanstack/react-table"
import {
  ArrowUpDown,
  ChevronDown,
  FileText,
  Plus,
  Play,
  Settings2,
  X,
  Trash2,
  Calendar as CalendarIcon,
  Eraser,
  GripVertical,
  Loader2,
  CheckCircle2,
  Flag,
  Lock,
  Unlock,
  Download,
  Quote,
  DollarSign,
  ChevronRight,
  MoreHorizontal,
  Square,
} from "lucide-react"
import { useDocumentViewer } from "@/components/document-viewer"
import { TableReviewRowPanel } from "@/components/table-review-row-panel"
import pb from "@/lib/pocketbase"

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
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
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
import { Badge } from "@/components/ui/badge"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Calendar } from "@/components/ui/calendar"
import { toast } from "sonner"
import { format } from "date-fns"
import { ColumnConfig, ColumnWithConfig } from "./column-config-panel"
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Progress } from "@/components/ui/progress"

// Cell metadata stored alongside row data as _meta_<columnId>
export type CellMeta = {
  citation?: string
  verified?: boolean
  verifiedBy?: string
  verifiedAt?: string
  flagged?: boolean
  flagNote?: string
  locked?: boolean
}

// Row type for the table
export type TableReviewRow = Record<string, unknown> & {
  id: string
  documentId: string
  documentName?: string
  _reviewed?: boolean
  _flagged?: boolean
}

/** Permission flags passed from the review page based on user role */
export interface ReviewPermissions {
  canEdit: boolean
  canDelete: boolean
  canApprove: boolean
  canRunExtraction: boolean
}

const FULL_PERMISSIONS: ReviewPermissions = {
  canEdit: true,
  canDelete: true,
  canApprove: true,
  canRunExtraction: true,
}

export type ReviewRunInfo = {
  id: string
  status: string
  progress?: { total: number; completed: number; failed?: Array<{ rowId: string; columnId: string; error: string }> }
  payload?: { columnIds?: string[]; rowIds?: string[] }
}

interface TableReviewDataTableProps {
  columns: ColumnWithConfig[]
  rows: Record<string, unknown>[]
  onAddColumn?: () => void
  onAddDocument?: () => void
  onTemplates?: () => void
  onColumnConfig?: (columnName: string) => void
  onDeleteColumn?: (columnId: string) => void
  onClearColumn?: (columnId: string) => void
  onUpdateCell?: (rowId: string, columnName: string, value: unknown) => void
  onDeleteRows?: (rowIds: string[]) => Promise<void>
  onReorderColumns?: (columnIds: string[]) => void
  onUpdateRow?: (rowId: string, updates: Record<string, unknown>) => void
  reviewId: string
  /** Permission flags — defaults to full access (owner) if not provided */
  permissions?: ReviewPermissions
  /** Durable server-side extraction run currently in flight for this table, if any */
  activeRun?: ReviewRunInfo | null
  /** Kick off a server-side extraction run, optionally scoped to columns/rows */
  onStartRun?: (columnIds?: string[], rowIds?: string[]) => void | Promise<void>
  /** Request cancellation of the active run */
  onCancelRun?: () => void
}

// ── Review Progress Stats ──────────────────────────────────────────
function ReviewProgressBar({
  rows,
  columns,
}: {
  rows: TableReviewRow[]
  columns: ColumnWithConfig[]
}) {
  const stats = React.useMemo(() => {
    const totalRows = rows.length
    const reviewedRows = rows.filter((r) => r._reviewed).length
    const flaggedRows = rows.filter((r) => r._flagged).length

    // Count verified and total cells
    let totalCells = 0
    let verifiedCells = 0
    let flaggedCells = 0

    rows.forEach((row) => {
      columns.forEach((col) => {
        totalCells++
        const meta = row[`_meta_${col.id}`] as CellMeta | undefined
        if (meta?.verified) verifiedCells++
        if (meta?.flagged) flaggedCells++
      })
    })

    const percent =
      totalCells > 0 ? Math.round((verifiedCells / totalCells) * 100) : 0

    return {
      totalRows,
      reviewedRows,
      flaggedRows,
      totalCells,
      verifiedCells,
      flaggedCells,
      percent,
    }
  }, [rows, columns])

  if (stats.totalRows === 0) return null

  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <Progress value={stats.percent} className="h-1.5 w-24" />
      <span className="whitespace-nowrap">{stats.percent}%</span>
      <span className="flex items-center gap-1">
        <CheckCircle2 className="h-3 w-3 text-green-500" />
        {stats.verifiedCells}
      </span>
      <span className="flex items-center gap-1">
        <Flag className="h-3 w-3 text-red-500" />
        {stats.flaggedCells}
      </span>
      <span className="flex items-center gap-1">
        <FileText className="h-3 w-3" />
        {stats.totalRows}
      </span>
    </div>
  )
}

// ── Citation Popover ───────────────────────────────────────────────
function CitationPopover({
  citation,
  onOpenSource,
}: {
  citation: string
  onOpenSource?: () => void
}) {
  if (!citation) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="flex-shrink-0 text-muted-foreground hover:text-foreground transition-colors"
          onClick={(e) => e.stopPropagation()}
        >
          <Quote className="h-3 w-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 text-sm"
        align="start"
        side="bottom"
      >
        <div className="space-y-2">
          <div className="flex items-center gap-2 font-medium text-xs text-muted-foreground uppercase tracking-wide">
            <Quote className="h-3 w-3" />
            Source Citation
          </div>
          <p className="text-sm italic border-l-2 border-primary/30 pl-3 text-muted-foreground leading-relaxed">
            &ldquo;{citation}&rdquo;
          </p>
          {onOpenSource && (
            <div className="pt-1 border-t border-border/60">
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenSource()
                }}
                className="flex items-center gap-1.5 text-xs text-primary hover:underline pt-2"
              >
                <FileText className="h-3 w-3" />
                Open source document
              </button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ── Cell Status Indicators ─────────────────────────────────────────
function CellStatusBar({
  meta,
  onVerify,
  onFlag,
  onLock,
  canApprove = true,
  canEdit = true,
}: {
  meta?: CellMeta
  onVerify: () => void
  onFlag: () => void
  onLock: () => void
  canApprove?: boolean
  canEdit?: boolean
}) {
  // If no actions available, don't render
  if (!canApprove && !canEdit) return null
  return (
    <div className="flex items-center gap-0.5 opacity-0 group-hover/cell:opacity-100 transition-opacity">
      <TooltipProvider delayDuration={200}>
        {canApprove && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onVerify()
                }}
                className={`p-0.5 rounded transition-colors ${
                  meta?.verified
                    ? "text-green-500 opacity-100"
                    : "text-muted-foreground hover:text-green-500"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {meta?.verified ? "Unverify" : "Mark as verified"}
            </TooltipContent>
          </Tooltip>
        )}

        {canApprove && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onFlag()
                }}
                className={`p-0.5 rounded transition-colors ${
                  meta?.flagged
                    ? "text-red-500 opacity-100"
                    : "text-muted-foreground hover:text-red-500"
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {meta?.flagged ? "Remove flag" : "Flag for review"}
            </TooltipContent>
          </Tooltip>
        )}

        {canEdit && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onLock()
                }}
                className={`p-0.5 rounded transition-colors ${
                  meta?.locked
                    ? "text-amber-500 opacity-100"
                    : "text-muted-foreground hover:text-amber-500"
                }`}
              >
                {meta?.locked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Unlock className="h-3.5 w-3.5" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {meta?.locked ? "Unlock cell" : "Lock cell"}
            </TooltipContent>
          </Tooltip>
        )}
      </TooltipProvider>
    </div>
  )
}

// ── Main Component ─────────────────────────────────────────────────
export function TableReviewDataTable({
  columns,
  rows,
  onAddColumn,
  onAddDocument,
  onTemplates,
  onColumnConfig,
  onDeleteColumn,
  onClearColumn,
  onUpdateCell,
  onDeleteRows,
  onReorderColumns,
  onUpdateRow,
  reviewId,
  permissions = FULL_PERMISSIONS,
  activeRun,
  onStartRun,
  onCancelRun,
}: TableReviewDataTableProps) {
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  )
  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>({})
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({})
  const [globalFilter, setGlobalFilter] = React.useState("")
  const [columnSizing, setColumnSizing] = React.useState<ColumnSizingState>({})
  const viewer = useDocumentViewer()
  const [detailRowId, setDetailRowId] = React.useState<string | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false)
  const [bulkDeleteLoading, setBulkDeleteLoading] = React.useState(false)
  const [exportLoading, setExportLoading] = React.useState(false)
  // Local "Stopping…" feedback: the worker only polls for cancellation every
  // ~3s, so without this the Stop button would look inert after a click. Reset
  // whenever the active run changes/clears (id key), so a later run starts fresh.
  const [cancelling, setCancelling] = React.useState(false)
  React.useEffect(() => {
    setCancelling(false)
  }, [activeRun?.id])
  const lockedColumnIds = React.useMemo(() => ["select", "document"], [])
  const [columnOrder, setColumnOrder] = React.useState<string[]>([
    ...lockedColumnIds,
    ...columns.map((column) => column.id),
  ])
  const dragColumnId = React.useRef<string | null>(null)
  const hasRunnableColumns = React.useMemo(
    () => columns.some((column) => Boolean(column.config)),
    [columns]
  )

  // Convert rows to table format with IDs
  const tableData: TableReviewRow[] = React.useMemo(() => {
    return rows.map((row, index) => ({
      ...row,
      id: (row.id as string) || `row-${index}`,
      documentId: (row.documentId as string) || "",
      documentName:
        (row.documentName as string) || (row.name as string) || "",
    }))
  }, [rows])

  // Ref to store latest table data for Run All functionality
  const tableDataRef = React.useRef<TableReviewRow[]>(tableData)
  React.useEffect(() => {
    tableDataRef.current = tableData
  }, [tableData])

  // Row detail panel: always look the row up fresh so realtime/worker
  // updates flow straight into the open panel. Close it if the row
  // disappears (e.g. deleted from elsewhere).
  const detailRow = React.useMemo(
    () => tableData.find((r) => r.id === detailRowId) || null,
    [tableData, detailRowId]
  )
  React.useEffect(() => {
    if (detailRowId && !detailRow) {
      setDetailRowId(null)
    }
  }, [detailRowId, detailRow])

  React.useEffect(() => {
    setColumnOrder((prev) => {
      const dynamicIds = columns.map((column) => column.id)
      const currentDynamic = prev.filter(
        (id) => !lockedColumnIds.includes(id) && dynamicIds.includes(id)
      )
      const mergedDynamic = Array.from(
        new Set([...currentDynamic, ...dynamicIds])
      )
      return [...lockedColumnIds, ...mergedDynamic]
    })
  }, [columns, lockedColumnIds])

  // Get file icon based on extension
  const getFileIcon = React.useCallback((fileName: string) => {
    const ext = fileName.split(".").pop()?.toLowerCase() || ""

    if (ext === "pdf") {
      return (
        <img src="/pdf.svg" alt="PDF" className="h-4 w-4 flex-shrink-0" />
      )
    }
    if (["doc", "docx"].includes(ext)) {
      return (
        <img src="/word.svg" alt="Word" className="h-4 w-4 flex-shrink-0" />
      )
    }
    if (["txt", "md", "json", "xml", "csv", "log"].includes(ext)) {
      return <FileText className="h-4 w-4 text-muted-foreground" />
    }
    return (
      <img src="/file.svg" alt="File" className="h-4 w-4 flex-shrink-0" />
    )
  }, [])

  // Handle document preview
  const handleDocumentClick = React.useCallback(
    async (documentId: string, documentName: string) => {
      try {
        const documentRecord = await pb
          .collection("documents")
          .getOne(documentId)

        let fileUrl = ""
        if (documentRecord.file) {
          if (typeof documentRecord.file === "string") {
            const pbUrl =
              process.env.NEXT_PUBLIC_POCKETBASE_URL ||
              "https://us.councilgpt.com"
            fileUrl = `${pbUrl}/api/files/documents/${documentRecord.id}/${documentRecord.file}`
          } else if (
            typeof documentRecord.file === "object" &&
            documentRecord.file !== null
          ) {
            if ("url" in documentRecord.file) {
              fileUrl = (documentRecord.file as { url: string }).url
            } else if ("filename" in documentRecord.file) {
              const pbUrl =
                process.env.NEXT_PUBLIC_POCKETBASE_URL ||
                "https://us.councilgpt.com"
              fileUrl = `${pbUrl}/api/files/documents/${documentRecord.id}/${(documentRecord.file as { filename: string }).filename}`
            }
          }
        }

        if (!fileUrl) {
          toast.error("Document file not found")
          return
        }

        const fileType = documentRecord.fileType || ""
        const docName = documentName || documentRecord.name || "Document"

        viewer.open({ id: documentId, name: docName, url: fileUrl, fileType })
      } catch (error) {
        console.error("Failed to load document:", error)
        toast.error("Failed to load document")
      }
    },
    [viewer]
  )

  // ── Cell meta helpers ────────────────────────────────────────────
  const updateCellMeta = React.useCallback(
    (rowId: string, columnId: string, updates: Partial<CellMeta>) => {
      const metaKey = `_meta_${columnId}`
      const row = tableDataRef.current.find((r) => r.id === rowId)
      const currentMeta = (row?.[metaKey] as CellMeta) || {}
      const newMeta = { ...currentMeta, ...updates }

      if (onUpdateCell) {
        onUpdateCell(rowId, metaKey, newMeta)
      }
    },
    [onUpdateCell]
  )

  const toggleVerify = React.useCallback(
    (rowId: string, columnId: string) => {
      const row = tableDataRef.current.find((r) => r.id === rowId)
      const meta = (row?.[`_meta_${columnId}`] as CellMeta) || {}
      updateCellMeta(rowId, columnId, {
        verified: !meta.verified,
        verifiedAt: !meta.verified ? new Date().toISOString() : undefined,
      })
    },
    [updateCellMeta]
  )

  const toggleFlag = React.useCallback(
    (rowId: string, columnId: string) => {
      const row = tableDataRef.current.find((r) => r.id === rowId)
      const meta = (row?.[`_meta_${columnId}`] as CellMeta) || {}
      updateCellMeta(rowId, columnId, { flagged: !meta.flagged })
    },
    [updateCellMeta]
  )

  const toggleLock = React.useCallback(
    (rowId: string, columnId: string) => {
      const row = tableDataRef.current.find((r) => r.id === rowId)
      const meta = (row?.[`_meta_${columnId}`] as CellMeta) || {}
      updateCellMeta(rowId, columnId, { locked: !meta.locked })
    },
    [updateCellMeta]
  )

  // Toggle row reviewed status
  const toggleRowReviewed = React.useCallback(
    (rowId: string) => {
      const row = tableDataRef.current.find((r) => r.id === rowId)
      if (onUpdateCell) {
        onUpdateCell(rowId, "_reviewed", !row?._reviewed)
      }
    },
    [onUpdateCell]
  )

  // ── Run a column: hand off to a durable server-side run ─────────
  const handleRunAll = React.useCallback(
    (columnName: string) => {
      const column = columns.find((col) => col.id === columnName)
      if (!column?.config) {
        toast.error("Column not configured. Please configure the column first.")
        return
      }
      void onStartRun?.([columnName])
    },
    [columns, onStartRun]
  )

  // A cell renders its spinner when an active run's scope covers it and it is
  // still empty — the worker fills cells via realtime, clearing the spinner.
  const isCellExtracting = React.useCallback(
    (row: TableReviewRow, columnId: string) => {
      if (!activeRun || ["completed", "failed", "cancelled"].includes(activeRun.status)) return false
      const cols = activeRun.payload?.columnIds
      if (cols?.length && !cols.includes(columnId)) return false
      const rowsScope = activeRun.payload?.rowIds
      if (rowsScope?.length && !rowsScope.includes(row.id)) return false
      const value = row[columnId]
      if (value !== null && value !== undefined && value !== "") return false
      const meta = row[`_meta_${columnId}`] as CellMeta | undefined
      if (meta?.locked) return false
      return true
    },
    [activeRun]
  )

  // ── Export ───────────────────────────────────────────────────────
  const handleExport = React.useCallback(
    async (exportFormat: "csv" | "json", includeCitations: boolean) => {
      if (!reviewId) return
      setExportLoading(true)
      try {
        const response = await fetch("/api/review/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reviewId,
            format: exportFormat,
            includeCitations,
          }),
        })

        if (!response.ok) throw new Error("Export failed")

        if (exportFormat === "csv") {
          const blob = await response.blob()
          const url = URL.createObjectURL(blob)
          const a = document.createElement("a")
          a.href = url
          a.download =
            response.headers
              .get("Content-Disposition")
              ?.split("filename=")[1]
              ?.replace(/"/g, "") || "table-review.csv"
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          URL.revokeObjectURL(url)
          toast.success("CSV exported successfully")
        } else {
          const data = await response.json()
          const blob = new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          })
          const url = URL.createObjectURL(blob)
          const a = document.createElement("a")
          a.href = url
          a.download = `${data.name || "table-review"}.json`
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          URL.revokeObjectURL(url)
          toast.success("JSON exported successfully")
        }
      } catch (error) {
        console.error("Export error:", error)
        toast.error("Failed to export")
      } finally {
        setExportLoading(false)
      }
    },
    [reviewId]
  )

  // ── Editable Cell ────────────────────────────────────────────────
  const EditableCell = React.memo(
    ({
      value,
      config,
      rowId,
      columnId,
      onUpdate,
      meta,
      isExtracting,
      documentId,
      documentName,
    }: {
      value: unknown
      config?: ColumnConfig
      rowId: string
      columnId: string
      onUpdate: (value: unknown) => void
      meta?: CellMeta
      isExtracting?: boolean
      documentId?: string
      documentName?: string
    }) => {
      const [isEditing, setIsEditing] = React.useState(false)
      const [editValue, setEditValue] = React.useState<string>(
        String(value || "")
      )
      const [inputValue, setInputValue] = React.useState("")
      const [datePickerOpen, setDatePickerOpen] = React.useState(false)

      const parseDate = (
        dateStr: string | undefined | null
      ): Date | undefined => {
        if (!dateStr) return undefined
        const date = new Date(dateStr)
        return isNaN(date.getTime()) ? undefined : date
      }

      React.useEffect(() => {
        setEditValue(String(value || ""))
        setInputValue("")
      }, [value])

      React.useEffect(() => {
        if (isEditing && config?.format === "date") {
          setDatePickerOpen(true)
        } else {
          setDatePickerOpen(false)
        }
      }, [isEditing, config?.format])

      const handleSave = () => {
        onUpdate(editValue)
        setIsEditing(false)
      }

      const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault()
          handleSave()
        } else if (e.key === "Escape") {
          setEditValue(String(value || ""))
          setIsEditing(false)
        }
      }

      // If cell is locked, prevent editing
      const isLocked = meta?.locked

      // Show extracting state
      if (isExtracting) {
        return (
          <div className="flex items-center gap-2 px-3 py-2 min-h-[32px]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span className="text-xs text-muted-foreground">
              Extracting...
            </span>
          </div>
        )
      }

      // Display view
      if (!isEditing) {
        const strValue = String(value || "")

        // Cell visual indicators
        const indicatorClass = meta?.flagged
          ? "border-l-2 border-l-red-400"
          : meta?.verified
            ? "border-l-2 border-l-green-400"
            : ""

        return (
          <div className={`group/cell relative ${indicatorClass}`}>
            <div
              onClick={() => !isLocked && permissions.canEdit && setIsEditing(true)}
              className={`min-h-[28px] px-1 py-0.5 flex items-center w-full overflow-hidden gap-1 ${
                isLocked || !permissions.canEdit
                  ? "cursor-default"
                  : "cursor-pointer hover:bg-muted/40 rounded-sm"
              }`}
            >
              {/* Citation indicator — left aligned */}
              {meta?.citation && (
                <CitationPopover
                  citation={meta.citation}
                  onOpenSource={
                    documentId
                      ? () => handleDocumentClick(documentId, documentName || "Document")
                      : undefined
                  }
                />
              )}

              {config?.format === "yes-no" ? (
                <Badge
                  variant={
                    strValue.toLowerCase() === "yes" ||
                    strValue.toLowerCase() === "true"
                      ? "default"
                      : "secondary"
                  }
                >
                  {strValue.toLowerCase() === "yes" ||
                  strValue.toLowerCase() === "true"
                    ? "Yes"
                    : "No"}
                </Badge>
              ) : config?.format === "tag" ||
                config?.format === "single-select" ? (
                <Badge variant="outline">{strValue || "\u2014"}</Badge>
              ) : config?.format === "multiple-tags" ? (
                <div className="flex flex-wrap gap-1">
                  {strValue ? (
                    strValue.split(",").map((t, i) => (
                      <Badge key={i} variant="secondary">
                        {t.trim()}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      {"\u2014"}
                    </span>
                  )}
                </div>
              ) : config?.format === "bulleted-list" ? (
                <span className="text-sm truncate block" title={strValue}>
                  {strValue
                    ? `• ${strValue.split("\n").filter(Boolean).join(" • ")}`
                    : "\u2014"}
                </span>
              ) : config?.format === "verbatim" ? (
                <span className="text-sm font-mono truncate block" title={strValue}>
                  {strValue || "\u2014"}
                </span>
              ) : config?.format === "date" ? (
                <span className="text-sm">
                  {strValue
                    ? (() => {
                        const date = parseDate(strValue)
                        return date ? format(date, "PPP") : strValue
                      })()
                    : "\u2014"}
                </span>
              ) : config?.format === "number" ? (
                <span className="text-sm font-mono">
                  {strValue
                    ? (() => {
                        const numValue = parseFloat(strValue)
                        return !isNaN(numValue)
                          ? numValue.toLocaleString()
                          : strValue
                      })()
                    : "\u2014"}
                </span>
              ) : config?.format === "currency" ? (
                <span className="text-sm font-mono">
                  {strValue
                    ? (() => {
                        const numValue = parseFloat(
                          strValue.replace(/[$,]/g, "")
                        )
                        return !isNaN(numValue)
                          ? `$${numValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : strValue
                      })()
                    : "\u2014"}
                </span>
              ) : (
                <span className="text-sm truncate block">
                  {strValue || "\u2014"}
                </span>
              )}

              {/* Lock indicator always visible */}
              {isLocked && (
                <Lock className="h-3 w-3 text-amber-500 ml-1 flex-shrink-0" />
              )}
            </div>

            {/* Hover action bar */}
            <div className="absolute -top-3 right-0 z-10">
              <CellStatusBar
                meta={meta}
                onVerify={() => toggleVerify(rowId, columnId)}
                onFlag={() => toggleFlag(rowId, columnId)}
                onLock={() => toggleLock(rowId, columnId)}
                canApprove={permissions.canApprove}
                canEdit={permissions.canEdit}
              />
            </div>
          </div>
        )
      }

      // ── Editing views by format ──────────────────────────────────
      if (config?.format === "yes-no") {
        return (
          <Select
            value={editValue}
            onValueChange={(val) => {
              setEditValue(val)
              onUpdate(val)
              setIsEditing(false)
            }}
          >
            <SelectTrigger
              className="h-8 w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <SelectValue placeholder="Select..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Yes">Yes</SelectItem>
              <SelectItem value="No">No</SelectItem>
            </SelectContent>
          </Select>
        )
      }

      if (
        config?.format === "tag" ||
        config?.format === "single-select"
      ) {
        return (
          <Select
            value={editValue}
            onValueChange={(val) => {
              setEditValue(val)
              onUpdate(val)
              setIsEditing(false)
            }}
          >
            <SelectTrigger
              className="h-8 w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <SelectValue placeholder="Select..." />
            </SelectTrigger>
            <SelectContent>
              {config.options?.map((opt) => (
                <SelectItem key={opt} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }

      if (config?.format === "multiple-tags") {
        const tags = editValue
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)

        const addTag = () => {
          if (inputValue.trim() && !tags.includes(inputValue.trim())) {
            const newTags = [...tags, inputValue.trim()]
            const newValue = newTags.join(", ")
            setEditValue(newValue)
            onUpdate(newValue)
            setInputValue("")
          }
        }

        const removeTag = (tagToRemove: string) => {
          const newTags = tags.filter((t) => t !== tagToRemove)
          const newValue = newTags.join(", ")
          setEditValue(newValue)
          onUpdate(newValue)
        }

        return (
          <div
            className="space-y-2 min-w-[200px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap gap-1">
              {tags.map((tag, i) => (
                <Badge key={i} variant="secondary" className="gap-1">
                  {tag}
                  <button
                    onClick={() => removeTag(tag)}
                    className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
            <div className="flex gap-1">
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    addTag()
                  } else if (e.key === "Escape") {
                    setIsEditing(false)
                  }
                }}
                placeholder="Add tag..."
                className="h-8"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={addTag}
                className="h-8"
              >
                <Plus className="h-3 w-3" />
              </Button>
            </div>
          </div>
        )
      }

      if (config?.format === "date") {
        const date = parseDate(editValue)

        return (
          <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className="h-8 w-full justify-start text-left font-normal"
                onClick={(e) => e.stopPropagation()}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {date ? (
                  format(date, "PPP")
                ) : (
                  <span className="text-muted-foreground">Pick a date</span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto p-0"
              align="start"
              onClick={(e) => e.stopPropagation()}
            >
              <Calendar
                mode="single"
                selected={date}
                onSelect={(selectedDate) => {
                  if (selectedDate) {
                    const dateStr = selectedDate.toISOString().split("T")[0]
                    setEditValue(dateStr)
                    onUpdate(dateStr)
                    setDatePickerOpen(false)
                    setIsEditing(false)
                  }
                }}
                autoFocus
              />
            </PopoverContent>
          </Popover>
        )
      }

      if (config?.format === "number" || config?.format === "currency") {
        const handleNumberChange = (
          e: React.ChangeEvent<HTMLInputElement>
        ) => {
          const val = e.target.value
          if (
            val === "" ||
            val === "-" ||
            val === "." ||
            val === "-." ||
            /^-?\d*\.?\d*$/.test(val)
          ) {
            setEditValue(val)
          }
        }

        const handleNumberBlur = () => {
          const trimmed = editValue.trim()
          if (
            trimmed === "" ||
            trimmed === "-" ||
            trimmed === "." ||
            trimmed === "-."
          ) {
            setEditValue("")
            onUpdate("")
          } else {
            const numValue = parseFloat(trimmed)
            if (!isNaN(numValue)) {
              const formatted = numValue.toString()
              setEditValue(formatted)
              onUpdate(formatted)
            } else {
              setEditValue(String(value || ""))
            }
          }
          setIsEditing(false)
        }

        return (
          <div className="flex items-center gap-1">
            {config?.format === "currency" && (
              <DollarSign className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
            )}
            <Input
              type="text"
              inputMode="decimal"
              value={editValue}
              onChange={handleNumberChange}
              onBlur={handleNumberBlur}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  handleNumberBlur()
                } else if (e.key === "Escape") {
                  setEditValue(String(value || ""))
                  setIsEditing(false)
                }
              }}
              className="h-8 w-full"
              onClick={(e) => e.stopPropagation()}
              placeholder={
                config?.format === "currency"
                  ? "Enter amount..."
                  : "Enter number..."
              }
              autoFocus
            />
          </div>
        )
      }

      if (
        config?.format === "bulleted-list" ||
        config?.format === "verbatim"
      ) {
        return (
          <Textarea
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={handleSave}
            onKeyDown={handleKeyDown}
            className={`min-h-[80px] w-full ${config.format === "verbatim" ? "font-mono" : ""}`}
            onClick={(e) => e.stopPropagation()}
            placeholder={
              config.format === "bulleted-list"
                ? "Enter items (one per line)..."
                : "Enter text..."
            }
            autoFocus
          />
        )
      }

      // Default: text input
      return (
        <Input
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={handleSave}
          onKeyDown={handleKeyDown}
          className="h-8 w-full"
          onClick={(e) => e.stopPropagation()}
          placeholder="Enter value..."
          autoFocus
        />
      )
    }
  )

  EditableCell.displayName = "EditableCell"

  // ── Build table columns ──────────────────────────────────────────
  const tableColumns: ColumnDef<TableReviewRow>[] = React.useMemo(() => {
    const cols: ColumnDef<TableReviewRow>[] = [
      {
        id: "select",
        header: ({ table }) => (
          <Checkbox
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && "indeterminate")
            }
            onCheckedChange={(value) =>
              table.toggleAllPageRowsSelected(!!value)
            }
            aria-label="Select all"
          />
        ),
        cell: ({ row, table }) => {
          const rowIndex = table.getRowModel().rows.indexOf(row) + 1
          return (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground w-4 text-right tabular-nums">{rowIndex}</span>
              <Checkbox
                checked={row.getIsSelected()}
                onCheckedChange={(value) => row.toggleSelected(!!value)}
                aria-label="Select row"
                className="h-3.5 w-3.5"
              />
              {/* Row reviewed toggle */}
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleRowReviewed(row.original.id)
                      }}
                      className={`p-0.5 rounded transition-colors ${
                        row.original._reviewed
                          ? "text-green-500"
                          : "text-muted-foreground/30 hover:text-green-500"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-xs">
                    {row.original._reviewed
                      ? "Mark as not reviewed"
                      : "Mark as reviewed"}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          )
        },
        enableSorting: false,
        enableHiding: false,
        enableResizing: false,
        size: 70,
        minSize: 70,
        maxSize: 70,
      },
      {
        id: "document",
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 -ml-2 text-xs font-medium"
            onClick={() =>
              column.toggleSorting(column.getIsSorted() === "asc")
            }
          >
            Document
            <ArrowUpDown className="ml-1 h-3 w-3" />
          </Button>
        ),
        cell: ({ row }) => {
          const docName = row.original.documentName || "Unknown"
          const documentId = row.original.documentId || ""
          const rowId = row.original.id
          return (
            <div
              className="group/doc flex items-center gap-1.5 cursor-pointer hover:bg-muted/40 rounded-sm px-1 py-0.5 transition-colors overflow-hidden"
              onClick={() => {
                if (documentId) {
                  handleDocumentClick(documentId, docName)
                }
              }}
            >
              {getFileIcon(docName)}
              <span className="text-sm truncate flex-1">{docName}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setDetailRowId(rowId)
                }}
                className="flex-shrink-0 opacity-0 group-hover/doc:opacity-100 transition-opacity text-muted-foreground hover:text-foreground"
                aria-label="Open row details"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    onClick={(e) => e.stopPropagation()}
                    className="flex-shrink-0 opacity-0 group-hover/doc:opacity-100 transition-opacity text-muted-foreground hover:text-foreground rounded p-0.5 hover:bg-muted"
                    aria-label="Row actions"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  onClick={(e) => e.stopPropagation()}
                >
                  <DropdownMenuItem onClick={() => setDetailRowId(rowId)}>
                    Open details
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
        enableSorting: true,
        enableHiding: false,
        size: 250,
        minSize: 80,
        maxSize: 500,
      },
    ]

    // Add dynamic columns
    if (columns.length > 0) {
      columns.forEach((column) => {
        const config = column.config
        cols.push({
          id: column.id,
          accessorKey: column.id,
          enableSorting: true,
          size: 200,
          minSize: 60,
          maxSize: 800,
          sortingFn: (rowA, rowB, columnId) => {
            const a = rowA.getValue(columnId)
            const b = rowB.getValue(columnId)

            if (a === null || a === undefined || a === "") {
              return b === null || b === undefined || b === "" ? 0 : 1
            }
            if (b === null || b === undefined || b === "") {
              return -1
            }

            if (typeof a === "number" && typeof b === "number") {
              return a - b
            }

            const dateA = new Date(a as string)
            const dateB = new Date(b as string)
            if (!isNaN(dateA.getTime()) && !isNaN(dateB.getTime())) {
              return dateA.getTime() - dateB.getTime()
            }

            return String(a).localeCompare(String(b))
          },
          header: ({ column: tableColumn }) => {
            return (
              <div
                className="flex items-center gap-1"
                onDragOver={(event) =>
                  handleHeaderDragOver(event, column.id)
                }
                onDrop={(event) => handleHeaderDrop(event, column.id)}
              >
                <span
                  className="cursor-grab rounded p-0.5 text-muted-foreground hover:bg-muted/80"
                  draggable
                  onDragStart={(event) =>
                    handleHeaderDragStart(event, column.id)
                  }
                  onDragEnd={handleHeaderDragEnd}
                >
                  <GripVertical className="h-3 w-3" />
                  <span className="sr-only">Drag to reorder</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 -ml-1 text-xs font-medium"
                  onClick={() =>
                    tableColumn.toggleSorting(
                      tableColumn.getIsSorted() === "asc"
                    )
                  }
                >
                  {config?.label || column.name}
                  <ArrowUpDown className="ml-1 h-3 w-3" />
                </Button>
                {(permissions.canEdit || permissions.canRunExtraction) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-5 w-5">
                        <Settings2 className="h-3 w-3" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {permissions.canEdit && (
                        <DropdownMenuItem
                          onClick={() => onColumnConfig?.(column.id)}
                        >
                          Configure Column
                        </DropdownMenuItem>
                      )}
                      {permissions.canRunExtraction && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => {
                              handleRunAll(column.id)
                            }}
                            disabled={!config}
                          >
                            <Play className="mr-2 h-4 w-4" />
                            Run Column
                          </DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() =>
                          tableColumn.toggleVisibility(false)
                        }
                      >
                        Hide Column
                      </DropdownMenuItem>
                      {permissions.canEdit && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => onClearColumn?.(column.id)}
                            className="text-orange-600 focus:text-orange-600 dark:text-orange-400 dark:focus:text-orange-400"
                          >
                            <Eraser className="mr-2 h-4 w-4" />
                            Clear Data
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => onDeleteColumn?.(column.id)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete Column
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )
          },
          cell: ({ row }) => {
            const value = row.getValue(column.id)
            const rowId = row.original.id
            const meta = row.original[
              `_meta_${column.id}`
            ] as CellMeta | undefined
            const isExtracting = isCellExtracting(row.original, column.id)

            return (
              <EditableCell
                value={value}
                config={config}
                rowId={rowId}
                columnId={column.id}
                onUpdate={(newValue) => {
                  if (onUpdateCell) {
                    onUpdateCell(rowId, column.id, newValue)
                  }
                }}
                meta={meta}
                isExtracting={isExtracting}
                documentId={row.original.documentId}
                documentName={row.original.documentName}
              />
            )
          },
        })
      })
    }

    return cols
  }, [
    columns,
    onColumnConfig,
    onDeleteColumn,
    onClearColumn,
    onUpdateCell,
    EditableCell,
    handleRunAll,
    handleDocumentClick,
    getFileIcon,
    isCellExtracting,
    toggleVerify,
    toggleFlag,
    toggleLock,
    toggleRowReviewed,
  ])

  // ── Column drag-and-drop ─────────────────────────────────────────
  const handleColumnOrderChange = (
    sourceId: string,
    targetId: string
  ) => {
    setColumnOrder((prev) => {
      const dynamicIds = prev.filter((id) => !lockedColumnIds.includes(id))
      const sourceIndex = dynamicIds.indexOf(sourceId)
      const targetIndex = dynamicIds.indexOf(targetId)
      if (sourceIndex === -1 || targetIndex === -1) {
        return prev
      }
      const updatedDynamic = [...dynamicIds]
      const [moved] = updatedDynamic.splice(sourceIndex, 1)
      updatedDynamic.splice(targetIndex, 0, moved)
      onReorderColumns?.(updatedDynamic)
      return [...lockedColumnIds, ...updatedDynamic]
    })
  }

  const handleHeaderDragStart = (
    event: React.DragEvent<HTMLSpanElement>,
    columnId: string
  ) => {
    dragColumnId.current = columnId
    event.dataTransfer.effectAllowed = "move"
    event.dataTransfer.setData("text/plain", columnId)
  }

  const handleHeaderDragOver = (
    event: React.DragEvent<HTMLDivElement>,
    columnId: string
  ) => {
    if (!dragColumnId.current || dragColumnId.current === columnId) {
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
  }

  const handleHeaderDrop = (
    event: React.DragEvent<HTMLDivElement>,
    columnId: string
  ) => {
    event.preventDefault()
    const sourceId = dragColumnId.current
    dragColumnId.current = null
    if (!sourceId || sourceId === columnId) {
      return
    }
    handleColumnOrderChange(sourceId, columnId)
  }

  const handleHeaderDragEnd = () => {
    dragColumnId.current = null
  }

  // ── Run all configured columns via one durable server-side run ──
  const handleRunAllColumns = React.useCallback(() => {
    const runnableColumns = columns.filter((column) => column.config)
    if (!runnableColumns.length) {
      toast.info("Add and configure at least one column to run extraction.")
      return
    }
    void onStartRun?.()
  }, [columns, onStartRun])

  // ── Table instance ───────────────────────────────────────────────
  const table = useReactTable({
    data: tableData,
    columns: tableColumns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onGlobalFilterChange: setGlobalFilter,
    onColumnSizingChange: setColumnSizing,
    enableColumnResizing: true,
    columnResizeMode: "onChange",
    globalFilterFn: (row, _columnId, filterValue) => {
      const search = String(filterValue).toLowerCase()
      return Object.values(row.original).some((val) =>
        String(val).toLowerCase().includes(search)
      )
    },
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
      globalFilter,
      columnSizing,
      columnOrder,
    },
    initialState: {
      pagination: {
        pageSize: 50,
      },
    },
    onColumnOrderChange: setColumnOrder,
  })

  const selectedRows = table.getFilteredSelectedRowModel().rows
  const selectedCount = selectedRows.length

  React.useEffect(() => {
    if (!selectedCount) {
      setBulkDeleteOpen(false)
    }
  }, [selectedCount])

  const handleBulkDelete = async () => {
    if (!selectedCount || !onDeleteRows) return
    try {
      setBulkDeleteLoading(true)
      await onDeleteRows(selectedRows.map((row) => row.original.id))
      toast.success(
        `Deleted ${selectedCount} document${selectedCount > 1 ? "s" : ""}`
      )
      setRowSelection({})
    } catch (error) {
      console.error("Failed to delete selected documents:", error)
      toast.error("Failed to delete selected documents")
    } finally {
      setBulkDeleteLoading(false)
      setBulkDeleteOpen(false)
    }
  }

  return (
    <div className="w-full min-w-0 flex flex-col" style={{ height: "calc(100vh - 120px)" }}>
      {/* Action Bar */}
      <div className="flex items-center gap-2 pb-3 flex-shrink-0">
        {permissions.canEdit && (
          <>
            <Button variant="outline" size="sm" onClick={onAddDocument}>
              <Plus className="h-4 w-4 mr-2" />
              Add docs
            </Button>
            <Button variant="outline" size="sm" onClick={onAddColumn}>
              <Plus className="h-4 w-4 mr-2" />
              Add columns
            </Button>
            {/* <Button variant="outline" size="sm" onClick={onTemplates}>
              <FileText className="h-4 w-4 mr-2" />
              Templates
            </Button> */}
          </>
        )}
        {selectedCount > 0 && permissions.canDelete && (
            <>
              <AlertDialog
                open={bulkDeleteOpen}
                onOpenChange={setBulkDeleteOpen}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      Delete selected documents?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently remove {selectedCount} selected
                      document
                      {selectedCount > 1 ? "s" : ""}. This action cannot be
                      undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={bulkDeleteLoading}>
                      Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                      onClick={(e) => {
                        e.stopPropagation()
                        handleBulkDelete()
                      }}
                      disabled={bulkDeleteLoading}
                    >
                      {bulkDeleteLoading ? "Deleting..." : "Delete"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              <Button
                variant="destructive"
                size="sm"
                className="gap-2"
                onClick={() => setBulkDeleteOpen(true)}
              >
                <Trash2 className="h-4 w-4" />
                Delete selected
                {selectedCount ? ` (${selectedCount})` : ""}
              </Button>
            </>
          )}

        {/* Progress stats inline */}
        <ReviewProgressBar rows={tableData} columns={columns} />

        {/* Utility controls */}
        <div className={`flex items-center gap-2 ${permissions.canEdit ? "ml-auto" : ""}`}>
          {/* Export dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={exportLoading || tableData.length === 0}
              >
                {exportLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Download className="h-4 w-4 mr-2" />
                )}
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleExport("csv", false)}>
                Export CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport("csv", true)}>
                Export CSV (with citations)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleExport("json", false)}>
                Export JSON
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport("json", true)}>
                Export JSON (with citations)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {permissions.canRunExtraction && (
            <>
              <Button
                size="sm"
                className="gap-2"
                disabled={!!activeRun || !hasRunnableColumns}
                onClick={handleRunAllColumns}
              >
                {activeRun ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Running...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Run all
                  </>
                )}
              </Button>
              {activeRun && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    Extracting{activeRun.progress ? ` ${activeRun.progress.completed}/${activeRun.progress.total}` : "…"}
                  </span>
                  {activeRun.progress && activeRun.progress.total > 0 && (
                    <Progress
                      value={(activeRun.progress.completed / activeRun.progress.total) * 100}
                      className="w-24 h-1.5"
                    />
                  )}
                  <Button
                    variant="destructive"
                    size="sm"
                    className="gap-1.5"
                    disabled={cancelling}
                    onClick={() => {
                      setCancelling(true)
                      onCancelRun?.()
                    }}
                  >
                    {cancelling ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Stopping...
                      </>
                    ) : (
                      <>
                        <Square className="h-4 w-4 fill-current" />
                        Stop
                      </>
                    )}
                  </Button>
                </div>
              )}
            </>
          )}
          <Input
            placeholder="Search all columns..."
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            className="w-48"
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                Columns <ChevronDown className="ml-2 h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {table
                .getAllColumns()
                .filter((column) => column.getCanHide())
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
                      {column.id === "select"
                        ? "Select"
                        : column.id === "document"
                          ? "Document"
                          : column.id}
                    </DropdownMenuCheckboxItem>
                  )
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-lg border w-full min-w-0 overflow-auto flex-1">
        <table
          className="caption-bottom text-sm w-max min-w-full"
          style={{ tableLayout: "fixed" }}
        >
          <TableHeader className="sticky top-0 z-20">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="bg-muted hover:bg-muted border-b"
              >
                {headerGroup.headers.map((header) => {
                  const isSticky = header.column.id === "select" || header.column.id === "document"
                  return (
                    <TableHead
                      key={header.id}
                      style={{
                        width: header.getSize(),
                        minWidth: header.getSize(),
                        maxWidth: header.getSize(),
                        position: isSticky ? "sticky" : "relative",
                        left: isSticky
                          ? header.column.id === "select" ? 0 : 70
                          : undefined,
                        zIndex: isSticky ? 30 : undefined,
                      }}
                      className={`relative bg-muted font-medium px-3 py-2 overflow-hidden text-xs uppercase tracking-wide text-muted-foreground ${isSticky ? "bg-muted" : ""}`}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                      {header.column.getCanResize() && (
                        <div
                          onMouseDown={header.getResizeHandler()}
                          onTouchStart={header.getResizeHandler()}
                          className="absolute right-0 top-0 h-full cursor-col-resize select-none touch-none"
                          style={{
                            userSelect: "none",
                            touchAction: "none",
                            width: "4px",
                            marginRight: "-2px",
                            paddingLeft: "2px",
                            paddingRight: "2px",
                            zIndex: 10,
                            cursor: "col-resize",
                            backgroundColor: header.column.getIsResizing()
                              ? "var(--primary)"
                              : "transparent",
                          }}
                          onMouseEnter={(e) => {
                            if (!header.column.getIsResizing()) {
                              e.currentTarget.style.backgroundColor =
                                "color-mix(in oklab, var(--primary) 50%, transparent)"
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!header.column.getIsResizing()) {
                              e.currentTarget.style.backgroundColor =
                                "transparent"
                            }
                          }}
                        />
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row, rowIndex) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  className={`hover:bg-muted/30 transition-colors border-b ${
                    row.original._reviewed
                      ? "bg-green-50/30 dark:bg-green-950/10"
                      : ""
                  } ${
                    row.original._flagged
                      ? "bg-red-50/30 dark:bg-red-950/10"
                      : ""
                  }`}
                >
                  {row.getVisibleCells().map((cell) => {
                    const isSticky = cell.column.id === "select" || cell.column.id === "document"
                    return (
                      <TableCell
                        key={cell.id}
                        style={{
                          width: cell.column.getSize(),
                          minWidth: cell.column.getSize(),
                          maxWidth: cell.column.getSize(),
                          position: isSticky ? "sticky" : undefined,
                          left: isSticky
                            ? cell.column.id === "select" ? 0 : 70
                            : undefined,
                          zIndex: isSticky ? 10 : undefined,
                        }}
                        className={`px-3 py-1.5 overflow-hidden ${isSticky ? "bg-background" : ""}`}
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={tableColumns.length}
                  className="h-24 text-center"
                >
                  <div className="flex flex-col items-center justify-center py-8">
                    <FileText className="h-12 w-12 text-muted-foreground mb-4 opacity-50" />
                    <p className="text-sm font-medium text-muted-foreground mb-1">
                      No documents yet
                    </p>
                    <p className="text-xs text-muted-foreground mb-4">
                      {columns.length === 0
                        ? "Add columns to define your table structure"
                        : "Add documents to start building your review"}
                    </p>
                    {columns.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={onAddDocument}
                      >
                        <Plus className="h-4 w-4 mr-2" />
                        Add your first document
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </table>
      </div>

      {/* Pagination and Selection Info */}
      <div className="flex items-center justify-between px-2 py-2 flex-shrink-0 text-xs text-muted-foreground">
        <div>
          {selectedCount > 0 ? (
            <span>
              {selectedCount} of {table.getFilteredRowModel().rows.length}{" "}
              row(s) selected.
            </span>
          ) : table.getFilteredRowModel().rows.length > 0 ? (
            <span>
              {table.getFilteredRowModel().rows.length} row(s) total.
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            Previous
          </Button>
          <span>
            Page {table.getState().pagination.pageIndex + 1} of{" "}
            {table.getPageCount()}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Next
          </Button>
        </div>
      </div>

      <TableReviewRowPanel
        open={Boolean(detailRowId)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDetailRowId(null)
        }}
        row={detailRow}
        columns={columns}
        permissions={permissions}
        onUpdateCell={onUpdateCell}
        onToggleVerify={toggleVerify}
        onToggleFlag={toggleFlag}
        onOpenDocument={(r) =>
          handleDocumentClick(r.documentId, r.documentName || "Document")
        }
        onToggleRowReviewed={toggleRowReviewed}
        onDeleteRow={
          onDeleteRows ? (rowId) => onDeleteRows([rowId]) : undefined
        }
      />
    </div>
  )
}
