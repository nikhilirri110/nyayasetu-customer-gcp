"use client"

import { useState } from "react"
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import { CSS } from "@dnd-kit/utilities"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { CaseStatusSwitch } from "@/components/case-status-switch"
import { STATUS_OPTIONS, getStatusDotClassName } from "@/lib/case-status"
import { useCase, type Case } from "@/components/case-context"
import { updateCaseRecord } from "@/lib/case-api"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
  ChevronDown,
  Edit2,
  Eye,
  GripVertical,
  MoreVertical,
  Share2,
  Trash2,
} from "lucide-react"

interface CaseStatusGroupsProps {
  cases: Case[]
  selectedCaseId?: string | null
  onSelectCase: (caseItem: Case) => void
  onView: (caseItem: Case) => void
  onEdit: (caseItem: Case) => void
  onShare: (caseItem: Case) => void
  onDelete: (caseItem: Case) => void
}

// One column template shared by the header row and every case row, so
// everything lines up. Case Name gets the lion's share of the width; the
// rest are fixed/flexible enough to breathe without crowding the name.
// Minimums are kept tight enough to fit the sidebar-adjacent content column
// at typical widths without forcing horizontal scroll — the surrounding
// overflow-x-auto (below) is only a safety net for narrower windows, not the
// primary fit strategy.
const ROW_GRID =
  "grid grid-cols-[24px_minmax(180px,2.2fr)_minmax(90px,1fr)_minmax(90px,1fr)_minmax(110px,1fr)_100px_110px_36px] items-center gap-4"

function canEditStatus(caseItem: Case): boolean {
  return caseItem.membershipRole === "owner" || caseItem.membershipRole === "admin"
}

/** A status section is droppable as a whole (header + body), so dropping on
 * a COLLAPSED section still works — the header is all that's visible then. */
function StatusDropZone({
  status,
  children,
}: {
  status: string
  children: (isOver: boolean) => React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return <div ref={setNodeRef}>{children(isOver)}</div>
}

/** The drag handle on each row — dragging is opt-in via this grip, not the
 * whole row, so clicking anywhere else keeps selecting the case as before. */
function DragHandle({ caseId, disabled }: { caseId: string; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: caseId,
    disabled,
  })
  if (disabled) return <div />
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-action-cell
      className={cn(
        "flex h-8 w-6 items-center justify-center rounded text-muted-foreground/60 hover:text-muted-foreground hover:bg-muted cursor-grab active:cursor-grabbing",
        isDragging && "opacity-0"
      )}
      title="Drag to change status"
      {...listeners}
      {...attributes}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  )
}

/**
 * Case Overview, grouped by status — a lighter alternative to the table for
 * seeing the case pipeline at a glance. Sections default open; collapse the
 * ones you don't care about (e.g. Closed) rather than losing them entirely.
 * A case moves to another status either by dragging its grip handle into a
 * different section, or via the status pill's quick-switch dropdown — both
 * go through the SAME confirmation dialog before anything is actually saved
 * (a status flip may eventually need to do more than update one field, e.g.
 * wind down collaboration on a closed case, so every path is gated the same
 * way even though today it's just the one field).
 */
export function CaseStatusGroups({
  cases,
  selectedCaseId,
  onSelectCase,
  onView,
  onEdit,
  onShare,
  onDelete,
}: CaseStatusGroupsProps) {
  const { refreshCases } = useCase()
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [pendingChange, setPendingChange] = useState<{ caseItem: Case; nextStatus: string } | null>(null)
  const [updating, setUpdating] = useState(false)

  const sensors = useSensors(
    // Small distance prevents a plain click on the handle from starting a drag.
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, {})
  )

  const requestChange = (caseItem: Case, nextStatus: string) => {
    setPendingChange({ caseItem, nextStatus })
  }

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id))
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null)
    const { active, over } = event
    if (!over) return
    const nextStatus = String(over.id)
    const caseItem = cases.find((c) => c.id === active.id)
    if (!caseItem || (caseItem.status || "Open") === nextStatus) return
    requestChange(caseItem, nextStatus)
  }

  const confirmChange = async () => {
    if (!pendingChange) return
    const { caseItem, nextStatus } = pendingChange
    try {
      setUpdating(true)
      await updateCaseRecord(caseItem.id, { status: nextStatus })
      await refreshCases()
      toast.success(`Moved "${caseItem.name || "Case"}" to ${nextStatus}`)
      setPendingChange(null)
    } catch (error) {
      console.error("Failed to update case status:", error)
      toast.error("Failed to update status. Please try again.")
    } finally {
      setUpdating(false)
    }
  }

  const draggedCase = activeDragId ? cases.find((c) => c.id === activeDragId) : undefined

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      // A drag that's interrupted (Escape, losing focus, DndContext
      // remounting) still needs the dimmed row reset — dragEnd alone won't
      // fire for a cancelled drag.
      onDragCancel={() => setActiveDragId(null)}
    >
      {/* Local horizontal-scroll boundary: if the row grid's minimum column
          widths ever exceed the available width again (narrow window, long
          content), it scrolls THIS table, not the whole page — the header,
          search bar, and page title above stay put either way. */}
      <div className="flex flex-col gap-1 overflow-x-auto">
        {/* Column header, shared across every section below — same grid as
            the rows, so labels land exactly above their column. */}
        <div className={cn(ROW_GRID, "min-w-fit px-5 pb-2 text-xs font-medium text-muted-foreground")}>
          <span />
          <span>Case Name</span>
          <span>Type</span>
          <span>Client</span>
          <span>Collaborators</span>
          <span>Created</span>
          <span>Status</span>
          <span />
        </div>

        <div className="flex min-w-fit flex-col gap-6">
          {STATUS_OPTIONS.map((status) => {
            const group = cases.filter(
              (c) => (c.status || "Open").toLowerCase() === status.toLowerCase()
            )
            const isOpen = !collapsed[status]

            return (
              <StatusDropZone key={status} status={status}>
                {(isOver) => (
                  <Collapsible
                    open={isOpen}
                    onOpenChange={(open) =>
                      setCollapsed((prev) => ({ ...prev, [status]: !open }))
                    }
                    className={cn(
                      "rounded-xl border bg-card/50 transition-colors",
                      isOver && "border-primary bg-primary/5"
                    )}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-2 px-5 py-4 text-left hover:bg-muted/40 rounded-xl"
                      >
                        <span className="flex items-center gap-2.5 font-semibold text-base">
                          <span className={cn("h-2.5 w-2.5 rounded-full", getStatusDotClassName(status))} />
                          {status}
                          <span className="text-muted-foreground font-normal text-sm">
                            {group.length}
                          </span>
                        </span>
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 text-muted-foreground transition-transform",
                            isOpen ? "rotate-180" : ""
                          )}
                        />
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      {group.length === 0 ? (
                        <div className="border-t px-5 py-5 text-sm text-muted-foreground">
                          {isOver ? "Drop here to move to " + status : "No cases in this status yet."}
                        </div>
                      ) : (
                        <div className="border-t divide-y">
                          {group.map((caseItem) => (
                            <div
                              key={caseItem.id}
                              className={cn(
                                ROW_GRID,
                                "px-5 py-4 cursor-pointer",
                                selectedCaseId === caseItem.id ? "bg-muted/50" : "",
                                activeDragId === caseItem.id ? "opacity-40" : ""
                              )}
                              onClick={(e) => {
                                const target = e.target as HTMLElement
                                if (target.closest("[data-action-cell]")) return
                                onSelectCase(caseItem)
                              }}
                            >
                              <DragHandle caseId={caseItem.id} disabled={!canEditStatus(caseItem)} />

                              <div className="min-w-0">
                                <div className="font-medium truncate">
                                  {caseItem.name || "Unnamed Case"}
                                </div>
                                {caseItem.description && (
                                  <div className="text-xs text-muted-foreground truncate">
                                    {caseItem.description}
                                  </div>
                                )}
                              </div>

                              <div className="text-sm text-muted-foreground truncate">
                                {caseItem.caseType || "N/A"}
                              </div>

                              <div className="text-sm text-muted-foreground truncate">
                                {caseItem.clientName || "N/A"}
                              </div>

                              <div
                                className="flex -space-x-2"
                                data-action-cell
                                onClick={(e) => e.stopPropagation()}
                              >
                                <TooltipProvider>
                                  {(caseItem.members || []).length === 0 ? (
                                    <span className="text-sm text-muted-foreground">—</span>
                                  ) : (
                                    (caseItem.members || []).slice(0, 4).map((user) => (
                                      <Tooltip key={user.id}>
                                        <TooltipTrigger asChild>
                                          <Avatar className="h-8 w-8 border-2 border-background">
                                            {user.avatar && (
                                              <AvatarImage src={user.avatar} alt={user.name || user.email} />
                                            )}
                                            <AvatarFallback className="text-xs">
                                              {(user.name || user.email || "U").slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                          </Avatar>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p>{user.name || user.email}</p>
                                        </TooltipContent>
                                      </Tooltip>
                                    ))
                                  )}
                                </TooltipProvider>
                              </div>

                              <div className="text-sm text-muted-foreground">
                                {caseItem.created
                                  ? new Date(caseItem.created).toLocaleDateString()
                                  : "N/A"}
                              </div>

                              <div data-action-cell onClick={(e) => e.stopPropagation()}>
                                <CaseStatusSwitch
                                  caseItem={caseItem}
                                  editable={canEditStatus(caseItem)}
                                  disabled={updating}
                                  onRequestChange={(next) => requestChange(caseItem, next)}
                                />
                              </div>

                              <div data-action-cell onClick={(e) => e.stopPropagation()}>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <MoreVertical className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => onView(caseItem)}>
                                      <Eye className="mr-2 h-4 w-4" />
                                      View
                                    </DropdownMenuItem>
                                    {canEditStatus(caseItem) && (
                                      <>
                                        <DropdownMenuItem onClick={() => onEdit(caseItem)}>
                                          <Edit2 className="mr-2 h-4 w-4" />
                                          Edit
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => onShare(caseItem)}>
                                          <Share2 className="mr-2 h-4 w-4" />
                                          Share
                                        </DropdownMenuItem>
                                      </>
                                    )}
                                    {caseItem.membershipRole === "owner" && (
                                      <DropdownMenuItem
                                        onClick={() => onDelete(caseItem)}
                                        className="text-destructive"
                                      >
                                        <Trash2 className="mr-2 h-4 w-4" />
                                        Delete
                                      </DropdownMenuItem>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </StatusDropZone>
            )
          })}
        </div>
      </div>

      <DragOverlay>
        {draggedCase ? (
          <div className="rounded-lg border bg-popover px-4 py-3 shadow-lg text-sm font-medium w-64">
            {draggedCase.name || "Unnamed Case"}
            <div className="text-xs text-muted-foreground font-normal">
              {draggedCase.caseType || "N/A"}
            </div>
          </div>
        ) : null}
      </DragOverlay>

      {/* Shared confirmation for ANY status change — dropdown pick or drag —
          so nothing is ever moved without an explicit yes. */}
      <AlertDialog
        open={pendingChange !== null}
        onOpenChange={(open) => !open && !updating && setPendingChange(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change case status?</AlertDialogTitle>
            <AlertDialogDescription>
              Move &ldquo;{pendingChange?.caseItem.name || "this case"}&rdquo; to{" "}
              <span className="font-medium text-foreground">{pendingChange?.nextStatus}</span>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updating}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Radix's Action closes the dialog on click by default,
                // racing ahead of the async update below (its own close
                // side-effect runs regardless of React state, since it isn't
                // gated on a fresh render) — prevent that and close manually
                // in confirmChange, only once the update actually settles.
                e.preventDefault()
                confirmChange()
              }}
              disabled={updating}
            >
              {updating ? "Moving..." : "Move case"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DndContext>
  )
}
