# Phase 2.5 — Inbuilt editor

**Date:** 2026-07-04
**Status:** Approved under the blanket Phase-2 go-ahead. Fifth and final Phase-2 sub-project.

## Goal

A Legora-style **Editor** workspace tool: rich-text drafting scoped to a case, with documents that autosave, live in a simple list, can be started **from an assistant answer** ("Open in Editor"), and can be exported/saved to the case Files.

## Design

### 1. Data — `editor_docs` PocketBase collection (schema addition)

Added to `agent-worker/scripts/setup-pocketbase.mjs` (same pending one-time `setup:pb` run as Phase 1's fields — note in the deploy checklist):
`caseId` (text), `userId` (text), `title` (text), `content` (json — tiptap JSON document), owner-only API rules (`userId = @request.auth.id`) — the live PB's collaborator rules aren't introspectable from this repo; widening to case-collaborator sharing is a safe follow-up since owner-only → shared is non-breaking, `created`/`updated`. Local/staging PB gets the collection when the user runs setup:pb.

### 2. Routes & navigation

- Sidebar workspace nav gains **Editor** (PenLine icon) → `/dashboard/[caseId]/editor` (list) and `/dashboard/[caseId]/editor/[docId]` (editor).
- List page: `PageHeader` ("Editor") + `ListShell` card grid (title, updated time, snippet), New document button (+ `?new=1` opener + Create-new sidebar menu + ⌘K action + palette Pages entry).
- Detail: `useHeaderTitle(doc.title)`; header actions: rename (ellipsis), Export menu, Save-to-Files, delete.

### 3. The editor surface

- tiptap (`@tiptap/react` + starter-kit + link/underline/text-align — all installed) in a centered `max-w-3xl` page (document feel: `bg-card` sheet, hairline border, generous padding).
- Fixed slim toolbar under the global header: paragraph/H1/H2/H3 select, bold/italic/underline/strike, bullet/ordered list, blockquote, link, align, undo/redo. Legora-neutral ghost buttons, active state = soft fill.
- **Autosave**: debounced 1.5s after last edit → PB update (content json + a derived plain-text snippet for the list); "Saved"/"Saving…" indicator in the header actions area. beforeunload flush.
- ⌘K conflict: tiptap has no default ⌘K binding in starter-kit (link is manual) — the global palette keeps ⌘K; do NOT bind link to ⌘K.

### 4. "Open in Editor" from the assistant

- Assistant message actions gain "Open in Editor": converts the message markdown to HTML via `marked` (already a dep), creates an `editor_docs` record (`title` = chat title or first heading, content = tiptap-parsed HTML), navigates to the editor. (tiptap parses HTML natively via `editor.commands.setContent`.)

### 5. Export / Save to Files

- **Download .md** (turndown? no — keep the original markdown when created from chat is lost after edits; instead export HTML→. Simplest robust set): Download **.html** (serialize `editor.getHTML()` into a minimal styled document) and **.txt** (plain text). 
- **Save to Files**: uploads the HTML export as a `.html` file into the case `documents` collection root (same record shape as vault uploads) so it appears in Files/vault and is previewable later. (DOCX export is a future enhancement — requires a converter dependency; out of scope.)

## Out of scope

DOCX export, collaborative cursors/multiplayer, comments, agent-driven edits inside the editor, mobile-optimized toolbar.

## Verification

tsc/vitest green; live pass: create doc, type with formatting, autosave indicator, reload persists, rename, Open-in-Editor from a chat answer, export downloads, Save to Files appears in vault, ⌘K still opens palette inside the editor, both themes. NOTE: requires `setup:pb` against the connected PB for the new collection — if unavailable live, verify create/save flows fail gracefully with a clear toast.
