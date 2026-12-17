# Unified Document Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge the Editor into Files as a canonical editable-document model with a Word-like editor, real-time Yjs co-editing (presence, cursors, comments), .docx export ("Open in Word"), and Claude-unified AI (Haiku proactive checks, Sonnet doc chat + live redlining).

**Architecture:** The `documents` (vault) collection stays the catalog; `editor_docs` becomes the editable body linked by `fileId`. A new `/dashboard/[caseId]/docs/[docId]` route hosts the editing surface. Phase 3 adds a Hocuspocus websocket endpoint to the agent-worker persisting Yjs state to `editor_docs.ydoc` (+ derived tiptap JSON). Phase 4 adds `doc_check` / `doc_edit` job kinds to the agent-worker (Haiku / Sonnet via the Agent SDK), with results streamed through PocketBase realtime on `agent_runs`.

**Tech Stack:** Next.js 16 App Router, TipTap v3, PocketBase, Yjs + Hocuspocus (self-hosted in agent-worker, Bun/Express on Cloud Run), `docx` + existing `lib/document-generator`, Anthropic Agent SDK (existing tier config), vitest.

## Global Constraints

- Keep the defensive collection-missing pattern: 404 → `NOT_SET_UP_MESSAGE` (`lib/edit-as-doc.ts:39`); all new collections added to `agent-worker/scripts/setup-pocketbase.mjs`.
- All new UI follows shadcn/Tailwind v4 conventions; icons from lucide-react.
- Dynamic-import heavy libs (mammoth pattern) — `docx`, converters, Yjs provider must not enter the base client bundle.
- Editable docs use tiptap JSON as the derived/query format everywhere (search, export, AI) even after Yjs becomes source of truth.
- PDFs/images stay preview-only.
- Never break existing vitest suites.

---

## Phase 1 — Unify (canonical model, docs route, kill Editor tab, docx export)

### Task 1.1: Schema + linkage groundwork

**Files:**
- Modify: `agent-worker/scripts/setup-pocketbase.mjs` (editor_docs entry + new collections)
- Modify: `lib/edit-as-doc.ts`

Add fields: `editor_docs.fileId` (text), `editor_docs.ydoc` (text, base64 — used Phase 3), `documents` is NOT in the setup script (pre-existing collection) → add an entry that only ADDS `docKind` (text) mirroring the `intakeSessions` pattern. New collections:
- `doc_versions`: `docId` (text), `caseId` (text), `content` (json 2MB), `label` (text), `createdBy` (text), created/updated. Owner rules like editor_docs (`createRule`/`listRule` etc. `@request.auth.id != "" && createdBy = @request.auth.id` for create; list/view by `@request.auth.id != ""` filtered client-side by caseId — follow editor_docs OWNER convention).
- `doc_comments`: `docId`, `caseId`, `authorId`, `body` (text), `anchor` (json), `parentId` (text), `resolvedAt` (date). Auth-scoped rules (any signed-in user; case scoping client-side, matching existing conventions).

**Interfaces (produces):**
- `createEditorDocFromFile(pb, {caseId, userId, doc, fileId?})` — now records `fileId`.
- `findOrCreateEditorDocForFile(pb, {caseId, userId, doc, fileId}): Promise<string>` — returns existing `editor_docs` id with matching `fileId`, else converts+creates. Used by vault/drawer/viewer open flows.

Steps: write vitest for `findOrCreateEditorDocForFile` with a mocked pb (existing-found path, create path); implement; run; commit.

### Task 1.2: Docs route (move the doc page)

**Files:**
- Create: `app/dashboard/[caseId]/docs/[docId]/page.tsx` (adapted from `app/dashboard/[caseId]/editor/[docId]/page.tsx`)
- Modify: `app/dashboard/[caseId]/editor/[docId]/page.tsx` → client redirect to `/docs/[docId]`
- Modify: `app/dashboard/[caseId]/editor/page.tsx` → client redirect to `/vault`
- Modify: `components/app-sidebar.tsx` (remove Editor nav item, drop PenLineIcon import)
- Modify: `components/site-header.tsx` (route title map: `docs` → "Documents"; remove `editor` entries if present)
- Modify: `lib/edit-as-doc.ts` `routeToEditor` → pushes `/dashboard/${caseId}/docs/${docId}`
- Modify: `components/editor/editor-pane.tsx:230` "Back to Editor" → back to vault ("Back to Files")

Read-only mode: page checks `useCollaboration().hasPermission('edit_documents')` (verify actual permission key in `lib/types/collaboration.ts`; use nearest equivalent) → `editor.setEditable(false)` + hide toolbar/AI bar via new `readOnly` prop on `EditorPane`.

### Task 1.3: Files opens docs (vault + drawer + viewer unification)

**Files:**
- Modify: `app/dashboard/[caseId]/vault/page.tsx` — row click on editable-kind file → `findOrCreateEditorDocForFile` → navigate `/docs/[id]`; non-editable → existing viewer. Add "New document" button (creates `documents` record `{name, fileType: "editable", docKind: "editable", caseId, uploadedBy}` + linked `editor_docs`, navigates).
- Modify: `components/files-drawer.tsx` — same open behavior; Edit action now navigates to the linked doc.
- Modify: `components/document-viewer/viewer-content.tsx` / `document-viewer.tsx` — "Edit" affordance for editable kinds navigates to `/docs/[id]` (viewer remains quick-look).
- Modify: `components/vault-table.tsx` if row-open logic lives there.

Uploaded originals stay immutable: once a linked editor_doc exists, vault row opens the editor; a row menu item "Download original" keeps the source accessible.

### Task 1.4: tiptap → docx converter + "Open in Word"

**Files:**
- Create: `lib/document-generator/tiptap-docx.ts`
- Test: `__tests__/tiptap-docx.test.ts`
- Modify: `app/dashboard/[caseId]/docs/[docId]/page.tsx` (header: "Open in Word" button + Export menu gains ".docx")
- Modify: `lib/editor-export.ts` (add `exportDocx(title, json)` helper, dynamic imports)

**Interfaces (produces):** `tiptapToDocx(json: JSONContent, opts: {title: string}): Promise<Blob>` — maps nodes: paragraph (+textAlign), heading 1–6, bulletList/orderedList/listItem (nested → docx numbering/levels), blockquote (indent + italic style), codeBlock (mono style), horizontalRule, hardBreak, table/tableRow/tableCell/tableHeader (Phase 2 nodes — converter written tolerant: unknown nodes render their text children as a plain paragraph); marks: bold, italic, underline, strike, link (hyperlink), textStyle color/fontFamily/fontSize, highlight (shading). Reuse formatting constants from `lib/document-generator/builders.ts` where applicable; Packer.toBlob (works in browser; dynamic import).

TDD: table-driven vitest over JSON fixtures asserting the docx XML (unzip via jszip, assert on `word/document.xml` contents).

### Task 1.5: Versions (doc_versions)

**Files:**
- Create: `lib/doc-versions.ts` (`saveVersion(pb, {docId, caseId, content, label})`, `listVersions`, `restoreVersion` returns content JSON)
- Create: `components/editor/versions-dialog.tsx` (list + restore)
- Modify: docs page header overflow menu: "Save version", "Version history"; export actions call `saveVersion` with label "Export".

---

## Phase 2 — Word-like editor

### Task 2.1: Extension upgrade

**Files:**
- Modify: `components/editor/extensions.ts`
- Add deps: `@tiptap/extension-table`, `@tiptap/extension-text-style` (TextStyleKit: FontFamily, FontSize, Color, BackgroundColor), `@tiptap/extension-highlight`, `@tiptap/extension-placeholder` (if not in starter-kit v3), `@tiptap/extension-character-count`

`getEditorExtensions()` gains: TextStyleKit (fontFamily, fontSize, color), Highlight (multicolor), TableKit (resizable). NOTE: `generateJSON` schema parity — edit-as-doc + agent paths use the same function, so imports update everywhere automatically.

### Task 2.2: Ribbon toolbar

**Files:**
- Rewrite: `components/editor/editor-toolbar.tsx`

Groups: undo/redo · styles select (Normal, H1–H3, Quote) · font family select (Inter, Georgia, Times New Roman, Arial, Courier New) · font size select (10–24pt) · B I U S · text color + highlight (popovers with swatch grid) · lists + indent/outdent · align · table insert/menu · clear formatting. Word/GDocs shortcuts already come from tiptap defaults; add Cmd+Shift+7/8 list toggles if missing. Overflow behavior: `flex-wrap` on narrow widths (compact mode keeps the short toolbar).

### Task 2.3: Page canvas + print CSS

**Files:**
- Modify: `components/editor/editor-pane.tsx` (canvas container: centered 794px "page", `min-h-[1123px]`, shadow, page-guide background every 1123px)
- Modify: `app/globals.css` (`@media print` rules: hide chrome, A4 margins, `.doc-page` full-bleed)

### Task 2.4: Find & replace

**Files:**
- Create: `components/editor/find-replace.ts` (ProseMirror plugin: decorations for matches, `findNext`, `replaceOne`, `replaceAll`)
- Create: `components/editor/find-replace-popover.tsx` (Cmd+F opens; input, match count, prev/next, replace fields)
- Test: `__tests__/find-replace.test.ts` (pure match-computation over doc text with positions)

---

## Phase 3 — Collaboration

### Task 3.1: Hocuspocus server in agent-worker

**Files:**
- Create: `agent-worker/src/collab.ts`
- Modify: `agent-worker/src/server.ts` (HTTP upgrade on path `/collab/:docId`)
- Modify: `agent-worker/package.json` (deps: `@hocuspocus/server`, `@hocuspocus/transformer`, `yjs`, plus tiptap packages matching the app's extension set for the transformer)
- Create: `agent-worker/src/collab-extensions.ts` (server-side mirror of `getEditorExtensions()` — StarterKit config + link/underline/text-align/text-style/highlight/table)
- Test: `agent-worker/src/__tests__/collab.test.ts` (onAuthenticate accept/reject/readonly; load-seed round trip)

**Interfaces:**
- `onAuthenticate({token, documentName})`: token = PB user token → `pbForUser(token).authStore` validate via `collection('users').authRefresh()`; load the `editor_docs` record (admin client), resolve its `caseId` → case record → owner/collaborator role → readOnly for `view` role, reject if no access.
- `onLoadDocument`: if `ydoc` field present → `Y.applyUpdate(doc, base64decode)`; else if `content` JSON → `TiptapTransformer.toYdoc(content, 'default', extensions)`.
- `onStoreDocument` (debounce 2000ms): store base64 `Y.encodeStateAsUpdate` + derived JSON (`TiptapTransformer.fromYdoc`) + snippet into `editor_docs`; daily `doc_versions` snapshot (compare `updated` date of latest auto version).

### Task 3.2: Client collaboration wiring

**Files:**
- Modify: `components/editor/editor-pane.tsx` (Yjs doc + `@hocuspocus/provider` + Collaboration + CollaborationCaret extensions; retire `useEditorDoc` autosave for content — title rename stays PB-direct; offline badge from provider status)
- Create: `components/editor/use-collab-doc.ts` (provider lifecycle, connection state, awareness user info `{name, color, avatar}` from `useUser`)
- Modify: `example.env.local` + `next.config.ts` env: `NEXT_PUBLIC_COLLAB_URL` (wss endpoint)

Fallback: if `NEXT_PUBLIC_COLLAB_URL` unset or provider errors → legacy `useEditorDoc` path (single-user autosave), "offline" badge.

### Task 3.3: Presence UI

**Files:**
- Create: `components/editor/presence-avatars.tsx` (stacked avatars from awareness states; tooltip: name + "viewing"/"editing §…" from cursor's nearest heading)
- Modify: docs page header (mount avatars)
- Modify: `components/files-drawer.tsx` + vault rows: "N in doc" badge — via a lightweight `doc_presence` awareness summary written by the collab server every 30s into `editor_docs` (field `activeUsers` json) — read with normal PB list queries.

### Task 3.4: Comments & mentions

**Files:**
- Create: `components/editor/comments-panel.tsx` (thread list, resolve, reply)
- Create: `components/editor/comment-mark.ts` (tiptap mark `comment` with `commentId` attr; click → focus thread)
- Create: `lib/doc-comments.ts` (CRUD on `doc_comments`; anchors = Yjs relative positions serialized JSON)
- Modify: docs page (right rail toggle: comments)
- Mentions: `@` in comment body → collaborator picker (reuse `searchUsers` from collaboration-context); notification = PB `notifications` record if collection exists, else skip gracefully (probe pattern).

---

## Phase 4 — AI layer (Claude unified)

### Task 4.1: doc_check job (Haiku proactive)

**Files:**
- Create: `agent-worker/src/jobs/doc-check.ts` (register in `agent-worker/src/jobs/dispatch.ts`)
- Create: `app/api/docs/check/route.ts` (POST {docId} → create `agent_runs` kind `doc_check` + enqueue, dedupe on content hash: skip if a completed check run exists with same `input_hash`)
- Create: `components/editor/doc-check-banner.tsx` (subscribes to the run record via PB realtime; renders "LISA noticed N issues" → expandable checklist; each issue has "Fix with redline" → prefills the revise flow)

Worker: single Agent SDK `query()` with `model: config.subagentModel` (haiku), no tools, `maxTurns: 1`, prompt = doc plain text + doc-type-aware checklist (defined terms, missing clauses, dates/amounts, placeholders), structured JSON output `{issues: [{severity, title, detail, quote}]}` stored in run `content_json`.

### Task 4.2: doc_edit job (Sonnet revise → redline)

**Files:**
- Create: `agent-worker/src/jobs/doc-edit.ts` (Sonnet `query()`, no tools, input {html, instruction}, returns full revised HTML in `content_json.html`)
- Create: `app/api/docs/revise/route.ts` (same create+enqueue pattern; replaces `/api/editor/revise`)
- Modify: `components/editor/editor-pane.tsx` `handleReviseSubmit` → new route + PB realtime wait; delete `app/api/editor/revise/route.ts`
- Modify: redline apply for live docs: on accept, apply via editor transaction against *current* content (compute redline old=captured, new=revised; apply accepted blocks with `setContent` only when doc unchanged, else re-diff against current HTML before applying) — editor stays editable during generation (only review mode locks).

### Task 4.3: Doc chat panel (Sonnet, full agent)

**Files:**
- Create: `components/editor/doc-chat-panel.tsx` (right rail tab "Ask LISA": message list + input; calls `/api/assistant` with `docContext: {docId, title}`; renders streamed markdown via existing assistant primitives)
- Modify: `app/api/assistant/route.ts` (accept optional `docContext`, persist on run)
- Modify: `agent-worker/src/chat.ts` `buildPrompt` (when run has `docContext`: inject current doc text (admin PB read of editor_docs content→plain text) + instructions: answer questions about THIS doc; for edit requests emit a ```revised-doc fenced block containing full revised HTML)
- Modify: `components/editor/doc-chat-panel.tsx`: detect `revised-doc` block in the final message → "Review changes" button → feeds the redline review in EditorPane (shared callback prop).

### Task 4.4: Cleanup + migration polish

- Remove dead code: `/api/editor/revise` route, "Ask LISA" gateway path; `app/dashboard/[caseId]/editor` list page internals (now a redirect).
- `docs/superpowers/specs` cross-reference note in the old editor specs.
- README/docs blurb for `NEXT_PUBLIC_COLLAB_URL` + new env vars; deploy notes: run `setup:pb`.

---

## Verification per phase

- Phase 1: vitest converter + linkage tests green; `bun run build` (or `npm run build`) passes; manual: open docx from Files → editor; export .docx opens in Word/Pages.
- Phase 2: toolbar drives all marks; existing docs render unchanged.
- Phase 3: two browsers same doc — live cursors, presence avatars, concurrent typing converges; kill collab server → offline badge, edits persist locally.
- Phase 4: check banner appears on open with seeded issue; revise round-trip produces redline; doc chat answers doc questions.
