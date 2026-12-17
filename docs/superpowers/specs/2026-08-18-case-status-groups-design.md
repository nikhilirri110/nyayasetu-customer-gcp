# Case Overview: Status-Grouped View — Design

**Date:** 2026-08-18
**Repo:** `lisa` (frontend)
**Status:** Shipped

## Goal

Make case status both **visible at a glance** and **changeable in one step**. Previously,
changing a case's status required three-dot menu → Edit → status dropdown → Save. Case Overview
also had no way to see cases organized by where they are in their lifecycle — status was just one
more table column.

## Decisions

- Case Overview's flat table was **replaced** by a status-grouped view (not kept as a toggle) —
  compared side by side, the grouped view was preferred.
- Groups are **vertical collapsible sections**, one per status, not a horizontal Kanban board —
  extends the pattern already used in the sidebar's case switcher
  (`components/case-switcher.tsx`, previously a binary Open/Closed split).
- **Status values matched to the backend exactly**: `Open`, `Closed`, `Hold` (see below — the
  frontend previously offered "On Hold" and "Pending", which the backend never accepted).
- Every status change — dropdown pick *or* drag-and-drop — goes through one shared confirmation
  dialog before anything is saved, since a status change may eventually need to do more than
  flip one field (e.g. wind down collaboration on a closed case), so every path is gated the same
  way even though today it's just the one field.

## Root cause found: "On Hold" / "Pending" always failed

Diagnosed by reading the worker's own logs (`/private/tmp/app.log`, where
`console.error(fallback, error)` in `handleCaseRouteError` had logged the real PocketBase error,
which the API route was swallowing before it reached the client) and querying the live
PocketBase schema directly:

```
GET /api/collections/cases  (status field)
{ "type": "select", "maxSelect": 1, "values": ["Open", "Closed", "Hold"] }
```

The backend's `cases.status` select field never had "On Hold" or "Pending" as valid values —
every attempt to set either failed with a 400 the API layer reported generically as a 500. Fixed
by making the frontend's `STATUS_OPTIONS` match the backend exactly, rather than changing the
backend schema.

## Implementation

- **`lib/case-status.ts`** — single source of truth: `STATUS_OPTIONS = ["Open", "Closed",
  "Hold"]`, `getStatusBadgeVariant()`, `getStatusDotClassName()` (a small colored dot per status
  next to each section header for quick scanning).
- **`components/case-status-switch.tsx`** — the status pill, made interactive. Purely
  presentational: reports the intent via `onRequestChange(nextStatus)` rather than updating
  anything itself, since the actual update is gated behind confirmation.
- **`components/case-status-groups.tsx`** — the grouped view:
  - A shared column header + real grid columns (Case Name / Type / Client / Collaborators /
    Created / Status) so rows read as a table, not a flex row bunched to one side.
  - One `Collapsible` section per status, with a count and a colored dot in the header. An empty
    section still shows a one-line "No cases in this status yet." rather than disappearing.
  - **Drag-and-drop**, via `@dnd-kit` (already a dependency; same sensor pattern as
    `vault-table.tsx`'s drag-to-reorder). Each row has an explicit grip handle (`GripVertical`) —
    dragging is opt-in via the handle, not the whole row, so clicking elsewhere still selects the
    case as before. Each status section is a `useDroppable` covering the whole `Collapsible`
    (header + body), so dropping onto a *collapsed* section still works.
  - **Shared confirmation dialog** (`AlertDialog`) — both the dropdown and a completed drag call
    the same `requestChange(caseItem, nextStatus)`, which opens one dialog: "Move '\<name\>' to
    **\<status\>**?". Confirming calls `updateCaseRecord` + `refreshCases()`; since there's no
    optimistic reorder, a cancelled/rejected change simply leaves the case where it already was —
    no manual revert logic needed.

### A real timing bug caught during implementation

Radix's `AlertDialogAction` closes the dialog on click via its own internal
`context.onOpenChange(false)` side effect (`composeEventHandlers`, runs after the passed
`onClick` unless the event's default is prevented) — this happens **regardless of the app's own
async state**, and races ahead of `updateCaseRecord`/`refreshCases` actually finishing. The naive
`onOpenChange={(open) => !open && !updating && setPendingChange(null)}` guard doesn't help,
because that closure captures the previous render's `updating` value (still `false`) within the
same synchronous click. Fixed by calling `event.preventDefault()` in the Action's `onClick`,
which suppresses Radix's own close so `confirmChange()` is the only thing that ever closes the
dialog, and only once the update actually settles.

## Known gap

Drag-and-drop is implemented with the same `@dnd-kit` sensor configuration already proven in
production (`vault-table.tsx`), and manual testing in a real browser confirmed both the
confirmation dialog and a real mouse drag work end-to-end. Automated browser-tool verification of
the drag gesture itself was inconclusive — the tooling's synthetic drag reliably triggers
`onDragStart` but not a clean `onDragEnd`, a known category of friction between low-level
synthetic pointer events and pointer-tracking libraries. A defensive `onDragCancel` handler
resets the dimmed drag-state row regardless.
