# Phase 2.3 — Tabular review overhaul

**Date:** 2026-07-03
**Status:** Approved under the blanket Phase-2 go-ahead. Third of five sub-projects; builds on the 2.1 shell primitives and the 2.2 DocumentViewer.

## Goal

Legora-grade "Tabular Reviews": a row **detail side panel** (like Legora's list-item drawer), citations that jump to the **source document**, live **run-stage visibility** for intake, and detail pages fully adopting the global header (no in-page header rows).

## Design

### 1. Detail pages adopt the global header

- `review/[id]`: `useHeaderTitle(review.name)`; the page's hand-rolled header row (back link, `<h1>`, role badge, Share, export buttons) moves into `useHeaderActions` (badge + Share + any existing top-level actions verbatim); the in-page header block is removed. Breadcrumb reads `Case / Tabular Reviews / {name}`.
- `intake/[id]`: `useHeaderTitle(session.title)`; same treatment for its header row (status badge stays near the content if it's stateful, role/share into the slot).
- Delete `components/review-table.tsx` (confirmed zero importers — dead code).

### 2. Row detail side panel

New `components/table-review-row-panel.tsx`: right-side Sheet (~480px) opened from a row's "Open details" action (row menu item + clicking the row's document-name cell chevron affordance). Contents, Legora-style:

- Header: document name + file-type meta; "Open document" button → `useDocumentViewer().open(...)`.
- Body: one field block per configured column — label, value (editable inline via the SAME `onUpdateCell` path the grid uses; respects `locked` and permissions), and when a citation exists, a quiet quote block with an "Open source" affordance (opens the doc in the viewer).
- Cell-meta controls per field: verify toggle, flag toggle (reuse the existing meta actions).
- Footer: row-level actions — mark row reviewed, delete row (permission-gated, existing handlers).
- Panel state lives in the data table (selected rowId); panel reads fresh row data from the table's data so worker/realtime updates appear live.

### 3. Citations open the source

The existing `CitationPopover` in the grid gains an "Open source document" action that opens the row's document in the DocumentViewer (doc-level; page-anchor deep-linking is out of scope).

### 4. Intake run-stage indicator

`components/intake/run-stage-indicator.tsx`: for a `processing` non-recording session, find the active `agent_runs` row (kind=intake, ref_id=sessionId — same lookup the stall detector uses), subscribe realtime, and render a compact stage strip: Transcribing → Summarizing → Merging (current stage highlighted, done stages checked; `extracting` maps to the first slot labeled "Reading documents"). Mount it where the processing indicator currently renders on the intake detail page. Falls back to the generic indicator when no run/stage is readable.

### 5. Grid polish (light)

Fix the pre-existing invalid `hsl(var(--…))` wrappers in `table-review-data-table.tsx` (~1784/1790 resize indicator) and `components/intake/audio-waveform.tsx:22` → `var(--primary)` / `var(--destructive)`. No structural grid changes (dnd, config panel, cells stay).

## Out of scope

Chat/agent UI (2.4), editor (2.5), per-page citation anchoring inside PDFs, activity/comments on rows.

## Verification

tsc/vitest green; live pass: row panel open/edit/verify/flag/open-doc, citation→source, breadcrumb titles on both detail pages, intake stage strip during a real background run if feasible (else simulated by inspection), both themes.
