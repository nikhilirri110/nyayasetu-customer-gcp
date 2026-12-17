"use client"

import * as React from "react"
import { CheckCircle2, Flag, Lock, Trash2 } from "lucide-react"
import { format } from "date-fns"
import { toast } from "sonner"

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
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
import type { ColumnWithConfig } from "@/components/column-config-panel"
import type {
  CellMeta,
  ReviewPermissions,
  TableReviewRow,
} from "@/components/table-review-data-table"

interface TableReviewRowPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  row: TableReviewRow | null
  columns: ColumnWithConfig[]
  permissions: ReviewPermissions
  onUpdateCell?: (rowId: string, columnName: string, value: unknown) => void
  onToggleVerify: (rowId: string, columnId: string) => void
  onToggleFlag: (rowId: string, columnId: string) => void
  onOpenDocument: (row: TableReviewRow) => void
  onToggleRowReviewed?: (rowId: string) => void
  onDeleteRow?: (rowId: string) => void | Promise<void>
}

function formatDisplayValue(
  value: unknown,
  format_: NonNullable<ColumnWithConfig["config"]>["format"] | undefined
): string {
  const strValue = String(value ?? "")
  if (!strValue) return "—"

  if (format_ === "date") {
    const date = new Date(strValue)
    return isNaN(date.getTime()) ? strValue : format(date, "PPP")
  }
  if (format_ === "currency") {
    const num = parseFloat(strValue.replace(/[$,]/g, ""))
    return isNaN(num)
      ? strValue
      : `$${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
  if (format_ === "number") {
    const num = parseFloat(strValue)
    return isNaN(num) ? strValue : num.toLocaleString()
  }
  return strValue
}

// ── Per-field editor ────────────────────────────────────────────────
function FieldEditor({
  row,
  column,
  permissions,
  onUpdateCell,
  onToggleVerify,
  onToggleFlag,
  onOpenDocument,
}: {
  row: TableReviewRow
  column: ColumnWithConfig
  permissions: ReviewPermissions
  onUpdateCell?: (rowId: string, columnName: string, value: unknown) => void
  onToggleVerify: (rowId: string, columnId: string) => void
  onToggleFlag: (rowId: string, columnId: string) => void
  onOpenDocument: (row: TableReviewRow) => void
}) {
  const value = row[column.id]
  const meta = row[`_meta_${column.id}`] as CellMeta | undefined
  const isLocked = Boolean(meta?.locked)
  const readOnly = isLocked || !permissions.canEdit
  const isMultiline = column.config?.format === "bulleted-list"

  const [localValue, setLocalValue] = React.useState(String(value ?? ""))

  React.useEffect(() => {
    setLocalValue(String(value ?? ""))
  }, [value, row.id, column.id])

  const save = React.useCallback(() => {
    if (readOnly) return
    if (localValue === String(value ?? "")) return
    onUpdateCell?.(row.id, column.id, localValue)
  }, [readOnly, localValue, value, onUpdateCell, row.id, column.id])

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      save()
      ;(e.currentTarget as HTMLElement).blur()
    } else if (e.key === "Escape") {
      setLocalValue(String(value ?? ""))
      ;(e.currentTarget as HTMLElement).blur()
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground truncate">
          {column.config?.label || column.name}
        </span>
        <div className="flex items-center gap-2 flex-shrink-0">
          {isLocked && <Lock className="h-3 w-3 text-amber-500" />}
          {permissions.canApprove && (
            <TooltipProvider delayDuration={200}>
              <div className="flex items-center gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => onToggleVerify(row.id, column.id)}
                      className={`p-0.5 rounded transition-colors ${
                        meta?.verified
                          ? "text-green-500"
                          : "text-muted-foreground/50 hover:text-green-500"
                      }`}
                      aria-label={
                        meta?.verified ? "Unverify field" : "Mark field verified"
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    {meta?.verified ? "Unverify" : "Mark as verified"}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => onToggleFlag(row.id, column.id)}
                      className={`p-0.5 rounded transition-colors ${
                        meta?.flagged
                          ? "text-red-500"
                          : "text-muted-foreground/50 hover:text-red-500"
                      }`}
                      aria-label={meta?.flagged ? "Remove flag" : "Flag field"}
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    {meta?.flagged ? "Remove flag" : "Flag for review"}
                  </TooltipContent>
                </Tooltip>
              </div>
            </TooltipProvider>
          )}
        </div>
      </div>

      {readOnly ? (
        <div className="text-sm rounded-sm border border-transparent bg-muted/30 px-2.5 py-1.5 min-h-[34px] whitespace-pre-wrap">
          {formatDisplayValue(value, column.config?.format)}
        </div>
      ) : isMultiline ? (
        <Textarea
          value={localValue}
          onChange={(e) => setLocalValue(e.target.value)}
          onBlur={save}
          onKeyDown={handleKeyDown}
          rows={4}
          className="text-sm resize-none"
        />
      ) : (
        <Input
          value={localValue}
          onChange={(e) => setLocalValue(e.target.value)}
          onBlur={save}
          onKeyDown={handleKeyDown}
          className="h-8 text-sm"
        />
      )}

      {meta?.citation && (
        <div className="space-y-1 pt-0.5">
          <p className="border-l-2 pl-3 text-sm text-muted-foreground italic leading-relaxed">
            &ldquo;{meta.citation}&rdquo;
          </p>
          {row.documentId && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-muted-foreground"
              onClick={() => onOpenDocument(row)}
            >
              Open source
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

// ── Row detail panel ────────────────────────────────────────────────
export function TableReviewRowPanel({
  open,
  onOpenChange,
  row,
  columns,
  permissions,
  onUpdateCell,
  onToggleVerify,
  onToggleFlag,
  onOpenDocument,
  onToggleRowReviewed,
  onDeleteRow,
}: TableReviewRowPanelProps) {
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)

  const configuredColumns = React.useMemo(
    () => columns.filter((c) => Boolean(c.config)),
    [columns]
  )

  const docName = row?.documentName || "Untitled document"
  const docExt = docName.includes(".")
    ? docName.split(".").pop()?.toUpperCase()
    : undefined

  const handleDelete = async () => {
    if (!row || !onDeleteRow) return
    try {
      setDeleting(true)
      await onDeleteRow(row.id)
      setDeleteConfirmOpen(false)
      onOpenChange(false)
    } catch {
      toast.error("Failed to delete row")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-[480px] sm:max-w-[480px] p-0 flex flex-col">
        {row && (
          <>
            <SheetHeader className="border-b">
              <SheetTitle className="font-medium truncate pr-6">
                {docName}
              </SheetTitle>
              <SheetDescription className="flex items-center gap-2 text-xs text-muted-foreground">
                {docExt ? `${docExt} document` : "Document"}
              </SheetDescription>
              {row.documentId && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-fit mt-1"
                  onClick={() => onOpenDocument(row)}
                >
                  Open document
                </Button>
              )}
            </SheetHeader>

            <ScrollArea className="flex-1 min-h-0">
              <div className="p-4 space-y-5">
                {configuredColumns.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No configured columns yet.
                  </p>
                ) : (
                  configuredColumns.map((column) => (
                    <FieldEditor
                      key={column.id}
                      row={row}
                      column={column}
                      permissions={permissions}
                      onUpdateCell={onUpdateCell}
                      onToggleVerify={onToggleVerify}
                      onToggleFlag={onToggleFlag}
                      onOpenDocument={onOpenDocument}
                    />
                  ))
                )}
              </div>
            </ScrollArea>

            <Separator />
            <SheetFooter className="flex-row items-center justify-between sm:justify-between">
              {permissions.canApprove ? (
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={Boolean(row._reviewed)}
                    onCheckedChange={() => onToggleRowReviewed?.(row.id)}
                  />
                  Mark reviewed
                </label>
              ) : (
                <span />
              )}

              {permissions.canDelete && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => setDeleteConfirmOpen(true)}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete row
                  </Button>
                  <AlertDialog
                    open={deleteConfirmOpen}
                    onOpenChange={setDeleteConfirmOpen}
                  >
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this row?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This will permanently remove &ldquo;{docName}&rdquo;
                          from the review. This action cannot be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>
                          Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                          onClick={(e) => {
                            e.preventDefault()
                            handleDelete()
                          }}
                          disabled={deleting}
                        >
                          {deleting ? "Deleting..." : "Delete"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
