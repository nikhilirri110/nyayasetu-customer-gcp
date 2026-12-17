"use client"

import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { type Case } from "@/components/case-context"
import { STATUS_OPTIONS, getStatusBadgeVariant } from "@/lib/case-status"
import { cn } from "@/lib/utils"

/**
 * The case's status pill, made interactive: click it to pick a status in one
 * step instead of the three-dot menu -> Edit -> status dropdown -> Save
 * flow. Read-only (plain badge, no dropdown) when the caller doesn't allow
 * editing (e.g. the viewer isn't an owner/admin on that case).
 *
 * Purely presentational — picking a status calls `onRequestChange` and does
 * NOT update anything itself. The caller (CaseStatusGroups) owns the actual
 * update, gated behind a confirmation dialog shared with drag-and-drop moves,
 * since a status change may eventually need to do more than flip one field
 * (e.g. wind down collaboration on a closed case) and should go through one
 * confirmed path either way.
 */
export function CaseStatusSwitch({
  caseItem,
  editable = true,
  disabled = false,
  onRequestChange,
  className,
}: {
  caseItem: Case
  editable?: boolean
  disabled?: boolean
  onRequestChange: (nextStatus: string) => void
  className?: string
}) {
  const badge = (
    <Badge
      variant={getStatusBadgeVariant(caseItem.status)}
      className={cn(editable && "cursor-pointer", className)}
    >
      {caseItem.status || "Unknown"}
    </Badge>
  )

  if (!editable) return badge

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        asChild
        disabled={disabled}
        onClick={(e) => e.stopPropagation()}
      >
        {badge}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenuRadioGroup
          value={caseItem.status || ""}
          onValueChange={(next) => {
            if (next !== caseItem.status) onRequestChange(next)
          }}
        >
          {STATUS_OPTIONS.map((status) => (
            <DropdownMenuRadioItem key={status} value={status}>
              {status}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
