# Tabular Review Overhaul Implementation Plan (Phase 2.3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Row detail side panel with inline editing + citations that open the source document; review/intake detail pages adopt the global header; intake gains a live run-stage indicator; dead code and invalid CSS wrappers removed.

**Architecture:** The row panel is a Sheet component owned by the data table (selected rowId state), reading live row data and reusing the existing `onUpdateCell`/meta handlers so all write paths stay single-sourced. Stage indicator subscribes to the active intake `agent_runs` row like the existing stall detector. Header adoption uses the 2.1 `useHeaderTitle`/`useHeaderActions` hooks.

**Tech Stack:** shadcn Sheet/Badge/Tooltip, 2.2 `useDocumentViewer`, PocketBase realtime, existing table-review data table internals.

**Spec:** `docs/superpowers/specs/2026-07-03-tabular-review-overhaul-design.md`

## Global Constraints

- Legora-neutral tokens (2.1); green accent only for primary/active; hairline borders.
- All cell writes MUST go through the existing `onUpdateCell` / meta-update handlers — no new PB write paths for cells.
- `useHeaderActions` node: keep deps stable (no per-render-changing values; use refs where needed) — the 2.1 header context is loop-safe but churn re-renders the header.
- App code conventions as before; commit trailer `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`; every task ends `bunx tsc --noEmit` clean (lint is a known no-op).
- No component test infra; verification = typecheck + final live pass.

---

### Task 1: Header adoption on both detail pages + dead-code/CSS cleanup

**Files:**
- Modify: `app/dashboard/[caseId]/review/[id]/page.tsx`, `app/dashboard/[caseId]/intake/[id]/page.tsx`
- Modify: `components/table-review-data-table.tsx` (~1784/1790 only), `components/intake/audio-waveform.tsx` (line ~22)
- Delete: `components/review-table.tsx`

**Steps:**
- [ ] Review detail: read the page's current header block (back link/h1/badges/Share/etc.). Call `useHeaderTitle(review?.name)` and move the action controls verbatim into `useHeaderActions(node)` (memoize the node; handlers via stable refs/callbacks). Remove the in-page header row. Keep everything else (toolbar with Add item/Add attribute-equivalents, the run progress bar) inside the page body.
- [ ] Intake detail: same — `useHeaderTitle(session?.title)`, role/share controls into the slot; the status badge may stay in-body if tied to live recording state.
- [ ] `git rm components/review-table.tsx`; `grep -rn "review-table" app components` → zero code hits.
- [ ] Replace `hsl(var(--primary))`→`var(--primary)` and `hsl(var(--destructive))`→`var(--destructive)` at the named spots (grep `hsl(var(` across components/ to catch any siblings).
- [ ] `bunx tsc --noEmit` clean. Commit: `feat(review): detail pages adopt global header; drop dead table + bad css wrappers`

### Task 2: Row detail side panel

**Files:**
- Create: `components/table-review-row-panel.tsx`
- Modify: `components/table-review-data-table.tsx` (open affordances + state + render)

**Interfaces:**
- Panel props: `{ open, onOpenChange, row: TableReviewRow | null, columns: ColumnWithConfig[], permissions: ReviewPermissions, onUpdateCell, onToggleVerify, onToggleFlag, onOpenDocument }` — reuse the exact types the data table already defines/imports.

**Steps:**
- [ ] Build the Sheet (right, `w-full max-w-[480px]`): header = document name + type meta + "Open document" (calls `onOpenDocument(row)` → viewer). Body = per configured column: label (muted, small), value — editable per the column's format (reuse/adapt the table's `EditableCell` input logic MINIMALLY: a plain Input/Textarea + save-on-blur/Enter through `onUpdateCell` is fine; do NOT extract/refactor EditableCell), citation block when `_meta_<col>.citation` exists (border-l quote + "Open source" ghost button → `onOpenDocument(row)`), verify/flag icon toggles wired to the passed handlers, lock respected (read-only). Footer: "Mark row reviewed" toggle + Delete row (both permission-gated, reuse existing handlers passed in).
- [ ] Data table: add `detailRowId` state; row menu gets "Open details"; the document-name cell gets a hover chevron that opens the panel; render the panel with the CURRENT row object derived from tableData (so realtime/worker updates flow through). Pass the existing handlers (toggleVerify/toggleFlag/toggleRowReviewed/handleDeleteRows/viewer open) — find their current names and reuse.
- [ ] `bunx tsc --noEmit` clean. Commit: `feat(review): row detail side panel with inline editing + source access`

### Task 3: Citation→source + intake stage indicator

**Files:**
- Modify: the `CitationPopover` in `components/table-review-data-table.tsx`
- Create: `components/intake/run-stage-indicator.tsx`
- Modify: `app/dashboard/[caseId]/intake/[id]/page.tsx` (mount)

**Steps:**
- [ ] CitationPopover: add a footer row action "Open source document" → the same open-document path the row uses (needs the row's documentId/file in scope — check what the popover receives and extend its props minimally).
- [ ] Stage indicator: props `{ sessionId, caseId }`. On mount + PB realtime (subscribe to the found run id), locate active run: `kind="intake" && ref_id="{sessionId}" && (status="queued" || status="running")`. Read `progress.stage` (`transcribing` | `extracting` | `summarizing` | `merging` | `done`). Render a horizontal step strip: Reading/Transcribing → Summarizing → Merging (map `extracting`→step 1 label "Reading documents", `transcribing`→step 1 label "Transcribing audio"); done steps get a green check, current gets a pulse dot, future muted. If no run or no stage: render null (page keeps its generic indicator).
- [ ] Mount in the intake detail page where the "Processing…" indicator renders for non-recording sessions (alongside, not replacing the fallback).
- [ ] `bunx tsc --noEmit` clean. Commit: `feat(review,intake): citations open source; live intake stage strip`

### Task 4: Live pass (controller-led)

- [ ] Review detail: breadcrumb title + slot actions; open row panel (menu + name-cell chevron); edit a value in the panel and see it in the grid; verify/flag toggles; citation popover → Open source → viewer; delete-row gate.
- [ ] Intake detail: breadcrumb title; stage strip (live if a worker run is possible, else verify wiring by inspection + simulated progress value via PB update if feasible).
- [ ] Both themes; gates (`bunx tsc --noEmit && bunx vitest run`); commit fixes.

## Self-review notes
- Spec §1→T1, §2→T2, §3/§4→T3, §5→T1, verification→T4. EditableCell deliberately not refactored (risk containment) — panel uses simple inputs through the same write path.
