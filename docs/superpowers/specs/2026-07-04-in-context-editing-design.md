# Phase 2.6 — In-context editing: drawer→chat drag, editor pane, redlining

**Date:** 2026-07-04
**Status:** Approved (user-directed with reference screenshots). Extends 2.2 (FilesDrawer/viewer), 2.4 (artifact panel), 2.5 (editor).

## Goal

Make documents first-class *inside* the assistant: drag files from the Files drawer into the chat as context; edit documents in a right-side editor pane (not a separate page trip); AI-proposed edits reviewed as redlines with accept/reject.

## Design

### 1. Drag files from the drawer into the assistant

- FilesDrawer file rows become `draggable`; dragstart sets `application/x-lisa-doc` JSON `{ id, name }` (+ `text/plain` fallback of the name).
- The assistant page's prompt-input region becomes a drop target: dragover with that type shows an "Attach to chat" ring; drop adds the doc to the existing **attached-vault-docs** state (exact same path as "Select from Vault" — find its state/setter in assistant-chat and reuse; dedupe by id; toast confirm). Worker behavior unchanged (`_attachedDocs` already supported end-to-end).
- The drawer stays open during drag (Sheet must not be modal-blocking for this; verify/adjust `modal` prop so the chat remains interactive underneath, Legora-style — the drawer already overlays; if Radix modality blocks drop targets, set `modal={false}` on this Sheet).

### 2. Reusable `EditorPane` + artifact-panel editor mode

- Extract `components/editor/editor-pane.tsx` from the editor page: props `{ docId, compact?: boolean, onTitleChange? }`; internally `useEditorDoc` + tiptap + `EditorToolbar` (compact variant: smaller, wraps) + save-state text. The `/editor/[docId]` page becomes a thin shell around it (header hooks + full-width layout).
- `components/assistant-artifact-panel.tsx` gains a second mode: `artifact = { kind: 'doc', doc: ViewerDoc } | { kind: 'editor', docId: string, title: string }`. Editor mode renders `EditorPane` with a slim header (PenLine icon + title + "Open full page" + close).
- **"Open in Editor" from chat answers**: on lg+ it now opens the editor-mode panel in place (no navigation); below lg it navigates to the page as today.

### 3. "Edit" on documents (viewer + drawer)

- New helper `lib/edit-as-doc.ts`: `createEditorDocFromFile(pb, { caseId, userId, doc: ViewerDoc }): Promise<string /* editor doc id */>` — fetches the file; converts by type: docx → `mammoth.convertToHtml({ arrayBuffer })` (mammoth is a dependency; verify browser build works — it does, mammoth supports browser); html → text as-is; txt/md → `marked` for md, `<p>`-wrapped text for txt; then `generateJSON(html, getEditorExtensions())` → creates an `editor_docs` record titled `"{name} (edit)"`. Unsupported types (pdf/images) → throw with a clear message (PDF editing out of scope).
- Viewer toolbar gains **Edit** (PenLine) for docx/html/txt/md tabs: runs the helper → closes the overlay → opens the editor (artifact panel when inside the assistant — expose via a window CustomEvent `open-editor-pane` with `{docId,title}` that assistant listens for; otherwise router push to the editor page).
- FilesDrawer row hover gains an Edit icon action with the same behavior.

### 4. Redlining — "Ask LISA to edit"

- **API**: `app/api/editor/revise/route.ts` (maxDuration 60): body `{ html, instruction }` → `generateText` (gatewayModel, same OpenAI setup as other light routes) with a strict system prompt: return the COMPLETE revised HTML document body, change only what the instruction requires, preserve all other content/structure verbatim, no commentary. Returns `{ html }`. Auth: Bearer PB token like sibling routes.
- **Diff**: add the `diff` npm package (word-level `diffWords` on plain-text-with-markers is lossy for HTML; instead diff at the **block level**: parse both HTML strings into block sequences (split on top-level elements via DOMParser), pair them with an LCS over normalized text, then word-diff changed pairs' text content). Deliverable `lib/redline.ts`: `computeRedline(oldHtml, newHtml): RedlineBlock[]` where `RedlineBlock = { type: 'same'|'changed'|'added'|'removed', oldHtml?, newHtml?, wordDiff?: Array<{ kind: 'same'|'ins'|'del', text }> }`.
- **UI**: in `EditorPane`, a sparkle "Ask LISA to edit" button opens an instruction input bar; submit → loading state → `RedlineReview` rendering: unchanged blocks dimmed-normal; changed blocks show word-level redlines (`<del>` red strikethrough / `<ins>` green underline, Legora-quiet tints); added/removed blocks tinted whole. Footer: **Accept all** (sets editor content to the revised HTML via `setContent(generateJSON(newHtml))`, autosaves) / **Reject** (discard, back to editing). Per-block accept: each changed/added/removed block gets hover ✓/✕ to keep or drop that block's change; Accept-all applies the remaining per-block choices (blocks individually rejected revert to old content). Editor is read-only while reviewing.
- Cost path: same OpenAI budget as other light routes; failures toast and return to editing with content untouched.

### Out of scope (recorded for the roadmap)

True DOCX tracked-changes round-trip; the agent-driven multi-document edit/save queue (worker protocol + chat save-queue card — the Legora screenshot's "5 files suggested to save") — this spec builds the editing+redline foundation it will sit on; collaborative cursors.

## Verification

tsc/vitest green; live: drag drawer file → chip appears in chat input context; Open-in-Editor opens the right-pane editor; edit a DOCX from the viewer (converted copy); Ask-LISA-to-edit produces visible redlines, per-block reject works, Accept all persists; both themes. Requires `editor_docs` on the PB for editor flows (pending setup:pb — graceful otherwise).
