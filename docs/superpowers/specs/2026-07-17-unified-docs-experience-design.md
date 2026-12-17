# Unified Document Experience ("Docs") — Design

**Date:** 2026-07-17
**Status:** Approved
**Supersedes (partially):** `2026-07-04-editor-design.md`, `2026-07-04-in-context-editing-design.md`

## Problem

The current editor lives behind a separate "Editor" tab, disconnected from Files. Editing a
docx creates a silent copy (`editor_docs`) that never flows back to the file. The editing
surface doesn't feel like Word/Google Docs, there is no real-time collaboration (no presence,
no live cursors, no comments), export is HTML/TXT only, and editor AI runs on OpenAI —
separate from the Claude agent-worker and its Haiku/Sonnet tier config. Target experience:
Legora/Harvey-grade document work.

## Decisions (user-approved)

1. **Full co-editing** (Google-Docs-level, Yjs CRDT) — not presence-only.
2. **Self-hosted Hocuspocus** sync backend inside the agent-worker service (no vendor).
3. **Editable-is-canonical** document model: opening a docx converts once; the editable
   version is the working truth; the original upload is kept immutable as "source file".
4. **"Open in Word" = .docx export** (no OneDrive/WOPI integration in this project).
5. **All editor AI unified onto the Claude agent-worker** — Haiku for proactive checks,
   Sonnet for user questions/edits, via existing tier config and `agent_runs` streaming.

## 1. Document model — one document, one truth

- The `Editor` nav item and `/dashboard/[caseId]/editor` list page are removed.
  `/editor/[docId]` redirects to the new doc route.
- `editor_docs` gains `fileId` (text, id of `documents` record). `documents` gains
  `docKind` (`uploaded` | `editable`; folders keep `fileType: "folder"`).
- First open of an uploaded docx/html/md/txt converts it (existing mammoth path in
  `lib/edit-as-doc.ts`) into the linked editable doc — exactly once; subsequent opens load
  the editable doc. The upload stays downloadable, marked "source file", immutable.
- "New document" lives in Files (vault page + files drawer): creates the `documents`
  record (`docKind: "editable"`) and the `editor_docs` record atomically.
- PDFs and images remain preview-only in the existing viewer.
- **Versions:** new `doc_versions` collection — `docId`, `caseId`, `content` (tiptap JSON),
  `label`, `createdBy`, `created`. Snapshots written on export, on explicit "Save version",
  and at most once per day when content changed. Restore = load snapshot into editor.
- Re-uploading a Word-edited file over an existing doc offers "new version of this
  document" (writes a `doc_versions` snapshot, re-converts, replaces editable content)
  instead of creating a duplicate.

## 2. Opening & editing UX — Word on the web

- New route: `dashboard/[caseId]/docs/[docId]` — full-page doc view. Clicking an editable
  or convertible file in Files/drawer navigates here; the overlay viewer remains
  quick-look, and its "Edit" action navigates here too. Users land directly in the editor;
  users without edit permission get the same surface in read-only mode.
- **Canvas:** centered fixed-width page (A4 proportions, ~794px content width), document
  typography, page-break markers (not true pagination), print CSS so print/PDF matches.
- **Toolbar ribbon:** font family + size, text/highlight color, styles dropdown
  (Normal/H1–H3/Quote), bold/italic/underline/strikethrough, lists + indent/outdent,
  tables (TipTap table extensions), alignment, undo/redo, find & replace, clear
  formatting. Word/GDocs keyboard shortcuts.
- **Header:** inline title rename, save/sync state, presence avatars, "Open in Word"
  button, Export menu (.docx/.pdf/.html/.txt), overflow (rename, save version, versions,
  delete).

## 3. Collaboration — presence, live cursors, co-editing

- **Transport:** Hocuspocus server mounted on the agent-worker (Bun/Express on Cloud Run,
  websocket upgrade on `/collab`). Client: `@hocuspocus/provider` +
  `@tiptap/extension-collaboration` + collaboration-cursor.
- **Auth:** client sends its PocketBase auth token as the Hocuspocus token;
  `onAuthenticate` verifies against PB, loads the case's collaboration roles, and returns
  read-only vs read-write. Doc name = `editor_docs` id; access resolved via its `caseId`.
- **Persistence:** new `ydoc` field on `editor_docs` (base64 Yjs update). Hocuspocus
  `onLoadDocument` seeds from `ydoc`, else from existing tiptap JSON `content` (no
  migration script). Debounced `onStoreDocument` writes `ydoc` + derived `content` JSON +
  `snippet`, so search/export/AI keep reading JSON.
- **Presence UI:** stacked avatars atop the doc with live status (viewing / editing +
  current section derived from cursor heading context); named cursors and selection
  highlights in-text; "N people in this doc" indicator in Files rows via awareness.
- **Comments & mentions:** `doc_comments` collection — `docId`, `caseId`, `authorId`,
  `body`, `anchor` (Yjs relative-position JSON), `resolvedAt`, `parentId` (threading).
  Sidebar + inline highlights; @mention case collaborators → in-app notification
  (existing notifications pattern if present, else PB record + header badge).
- **Degradation:** if the websocket is unreachable, the editor stays usable single-user
  with local persistence and a visible "offline" badge; syncs when reconnected. The
  legacy debounced-autosave path is retired for editable docs.

## 4. AI layer — Haiku watches, Sonnet answers

All through the agent-worker with existing tier config (`SUBAGENT_MODEL` haiku,
`ORCHESTRATOR_MODEL` sonnet) and `agent_runs` streaming.

- **Proactive check (Haiku):** triggered on doc open, once per content hash (cached in a
  `doc_checks` record or `agent_runs` kind). Prompt: scan for inconsistent defined terms,
  missing standard clauses for the doc type, odd dates/amounts, unresolved placeholders.
  UI: dismissible banner "LISA noticed N issues" → checklist; each issue can one-click
  into a redline suggestion.
- **Doc chat (Sonnet):** right-side panel scoped to the doc — Q&A, edit requests, clause
  cross-search across the case's Files (agent-worker vault tools), Claude skills as in
  the main assistant. New `agent_runs` kind `doc_chat` with doc context injected.
- **Redlining:** AI-proposed edits land as tracked changes via `lib/redline.ts` +
  `redline-review.tsx`, upgraded to apply per-suggestion into the live Yjs doc without
  freezing the editor (apply accepted blocks as a transaction against current state).
- `app/api/editor/revise` (OpenAI) is retired. `gatewayModel` remains for intake/review
  until their own migrations.

## 5. Open in Word & export

- **tiptap JSON → .docx converter** in `lib/document-generator/` (finally wiring in the
  orphaned module; reuse its builders/formatting constants + `docx` Packer). Powers the
  "Open in Word" button and Export → .docx. Served by a Next.js API route
  (`app/api/docs/export`) returning the file.
- PDF export via print stylesheet (browser print-to-PDF), HTML/TXT via existing
  `lib/editor-export.ts`.

## Phasing

1. **Unify** — schema/linkage, kill Editor tab, docs route + open-into-editor UX,
   docx export / "Open in Word".
2. **Word-like editor** — ribbon, fonts, tables, page canvas, find/replace.
3. **Collaboration** — Hocuspocus, Yjs storage, presence + cursors, comments/mentions.
4. **AI** — Claude unification, Haiku proactive checks, Sonnet doc chat, live redlining.

## Error handling

- Keep the defensive "collection not set up" pattern (404 → friendly message) for all new
  collections; schema additions go into `agent-worker/scripts/setup-pocketbase.mjs`.
- Conversion failures (mammoth) fall back to the preview viewer with an error toast.
- Export failures return typed errors; the button surfaces a toast, never a blank file.
- Collab websocket failures degrade to offline single-user editing (see §3).

## Testing

- Unit (vitest): tiptap→docx converter mapping, redline apply-to-live-doc, version
  snapshot logic, conversion linkage (`edit-as-doc`).
- Integration: Hocuspocus onAuthenticate (valid/invalid token, role → rw/ro),
  onLoad/onStore round-trip seeded from legacy JSON.
- Existing suites must stay green.
