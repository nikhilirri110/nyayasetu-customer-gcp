# In-Context Editing Implementation Plan (Phase 2.6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drawer→chat drag-and-drop attachment; a reusable EditorPane hosted by the artifact panel (editor mode); "Edit" on docx/html/txt/md documents creating editable copies; AI redlining with per-block accept/reject.

**Architecture:** EditorPane extracted from the editor page and reused by both the page and the artifact panel's new editor mode. Drag uses a custom mime type into the assistant's existing attached-docs state. Redlining = app-side revise route (OpenAI light-route pattern) + block-level LCS/word diff in `lib/redline.ts` + a review overlay inside EditorPane.

**Tech Stack:** existing tiptap/marked/mammoth deps + new `diff` npm package; 2.2 viewer/drawer, 2.4 panel, 2.5 editor modules.

**Spec:** `docs/superpowers/specs/2026-07-04-in-context-editing-design.md`

## Global Constraints

- Legora-neutral tokens; redline tints quiet (e.g. `bg-green-500/10 text-green-700` ins, `bg-red-500/10 text-red-700 line-through` del, dark-mode variants).
- All editor persistence stays inside `useEditorDoc`/existing PB paths; the revise route NEVER writes — the client applies accepted content through the normal autosave.
- assistant-chat.tsx is huge: surgical edits only; new logic lives in new modules.
- `lib/redline.ts` is PURE (no React/DOM globals beyond DOMParser injected/guarded) and unit-tested with vitest at the repo root (`__tests__/redline.test.ts` — root vitest currently covers lib logic; follow existing test-file conventions there).
- Conventions as prior phases; trailer `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`; `bunx tsc --noEmit` clean per task; PB-missing flows degrade with the existing not-set-up toast.

---

### Task 1: Drawer→assistant drag-and-drop

**Files:** Modify `components/files-drawer.tsx`, `components/assistant-chat.tsx` (drop target only)

- [ ] Drawer file rows: `draggable`, `onDragStart` sets `application/x-lisa-doc` = JSON `{ id, name }` + `text/plain` = name; subtle grab cursor. Check the Sheet's modality — if Radix's modal Sheet traps pointer events on the page beneath, pass `modal={false}` to this Sheet (verify open/close still works).
- [ ] Assistant: find the attached-vault-docs state used by "Select from Vault" (grep attachedDocs / _attachedDocs in assistant-chat.tsx). Wrap the prompt-input region with dragover/drop handlers: accept only `application/x-lisa-doc`; show a ring (`ring-2 ring-primary/40`) while a valid drag hovers; on drop, parse, dedupe by id, append `{ id, name }`, toast `Attached "{name}"`. No behavior change for file-from-OS drags (those keep their existing handling if any — check first).
- [ ] `bunx tsc --noEmit`; commit `feat(assistant): drag files from the drawer into the chat as context`

### Task 2: EditorPane extraction + artifact-panel editor mode + Open-in-Editor routing

**Files:** Create `components/editor/editor-pane.tsx`; Modify `app/dashboard/[caseId]/editor/[docId]/page.tsx` (thin shell), `components/assistant-artifact-panel.tsx`, `components/assistant-chat.tsx` (Open-in-Editor routing + `open-editor-pane` event listener)

- [ ] Extract EditorPane per spec §2 (props `{ docId, compact?, onTitleChange? }`): move useEditor setup, toolbar, save indicator, content sheet out of the page; compact variant tightens paddings and lets the toolbar wrap. Page keeps: header hooks (title/actions incl. Export/Save-to-Files/Rename/Delete — those stay page-level; the PANE carries only save-state + toolbar + content; expose `getEditorInstance`-style ref only if the page needs it for export — check what export needs and thread minimally).
- [ ] Artifact panel: discriminated `artifact` union per spec (`{kind:'doc',doc}` | `{kind:'editor',docId,title}`); editor mode renders EditorPane compact with slim header (title, "Open full page" → router push to `/editor/[docId]`, close). Preview mode unchanged.
- [ ] assistant-chat: `handleOpenInEditor` on lg+ sets the editor-mode artifact instead of `router.push`; below lg keeps navigation. Add a window `open-editor-pane` CustomEvent listener (`{docId,title}`) doing the same (used by Task 3 flows). Panel close/chat-switch semantics unchanged.
- [ ] `bunx tsc --noEmit`; commit `feat(editor): reusable editor pane hosted in the assistant side panel`

### Task 3: "Edit" on documents

**Files:** Create `lib/edit-as-doc.ts`; Modify `components/document-viewer/document-viewer.tsx` (toolbar Edit), `components/files-drawer.tsx` (row Edit action)

- [ ] `createEditorDocFromFile(pb, { caseId, userId, doc })` per spec §3: fetch url → by extension/fileType: docx→mammoth.convertToHtml (dynamic `import("mammoth/mammoth.browser")` — CHECK the correct browser entry for the installed mammoth version; if the package root works in the browser use it), md→marked, txt→escape+`<p>` per line, html→as-is; `generateJSON(html, getEditorExtensions())`; create editor_docs record (title `"{name} (edit)"`, snippet via deriveSnippet(generateText(...)) like Open-in-Editor does — reuse those exports); return id. Unsupported → throw Error('This file type can't be edited').
- [ ] Viewer toolbar: Edit button visible only for editable categories; onClick → helper → close overlay → `window.dispatchEvent(new CustomEvent('open-editor-pane', {detail}))` if a listener flag exists else router push — SIMPLER: always dispatch the event AND, if `document.visibilityState`... no: implement as: dispatch the event; the assistant page listens (Task 2); non-assistant pages have no listener, so ALSO pass a fallback — the helper's callers receive `{opened: boolean}`? Keep deterministic: viewer's Edit accepts an optional prop from context — the viewer is global; simplest deterministic routing: dispatch `open-editor-pane`; after 50ms, if no listener marked the event handled (listener sets `detail.handled = true` synchronously), router.push to the editor page. Implement exactly that handshake.
- [ ] Drawer row: hover Edit icon (only editable types) → same flow (drawer closes itself on success).
- [ ] Both surfaces need caseId/userId: viewer has neither — thread minimally: `useCase()` + `useUser()` inside the viewer/drawer components (they're client components under the providers).
- [ ] `bunx tsc --noEmit`; commit `feat(editor): edit documents as editor copies from viewer and drawer`

### Task 4: Redline engine (TDD) + revise route

**Files:** Create `lib/redline.ts`, `__tests__/redline.test.ts`, `app/api/editor/revise/route.ts`; Modify `package.json` (add `diff`)

- [ ] `bun add diff @types/diff` (root).
- [ ] TDD `lib/redline.ts` per spec §4: `parseBlocks(html): string[]` (top-level element outerHTML list via DOMParser — accept a `DOMParser`-compatible ctor param defaulting to `globalThis.DOMParser` so tests can pass one (vitest node env: use `linkedom`? NO — keep it simple: vitest environment for this file can be jsdom if the repo supports it; CHECK root vitest.config.ts environment; if node, implement parseBlocks with a small regex-free state machine? That's error-prone. DECISION: implement parseBlocks using DOMParser and configure this ONE test file with `// @vitest-environment jsdom` pragma — vitest supports per-file environment pragmas; add jsdom devDep if absent).
  Tests: identical html → all 'same'; single word change → one 'changed' block with correct ins/del word runs; block added/removed; reordered-ish content degrades gracefully (LCS pairs by normalized text equality); empty inputs.
- [ ] Implement: LCS over block text-normalized arrays → same/changed(paired via adjacency between LCS anchors)/added/removed; `diffWords` from `diff` for changed pairs' textContent; export types per spec.
- [ ] `applyRedlineDecisions(blocks, rejectedIndices: Set<number>): string` — rebuilds final HTML honoring per-block reject (rejected changed/added blocks contribute old content; rejected removed blocks are restored). Unit-test it.
- [ ] Revise route per spec §4 (auth pattern from sibling routes; strict prompt; returns `{ html }`; 402 quota mapping if the light routes do that — check siblings).
- [ ] `bunx tsc --noEmit && bunx vitest run` (new tests pass); commit `feat(editor): redline diff engine + revise API`

### Task 5: Redline review UI in EditorPane

**Files:** Create `components/editor/redline-review.tsx`; Modify `components/editor/editor-pane.tsx`

- [ ] "Ask LISA to edit" (Sparkles icon) in the pane header/toolbar → inline instruction bar (Input + submit/cancel, disabled while running, `Loader2` while awaiting).
- [ ] On response: editor becomes read-only; `RedlineReview` renders `computeRedline(currentHtml, revisedHtml)`: same-blocks rendered normal (slightly dimmed), changed blocks with word-level `<del>`/`<ins>` styling per Global Constraints, added/removed blocks tinted; hover ✓/✕ per non-same block toggling rejection (rejected = shows old content, muted badge "kept original"). Footer bar: "N changes · Accept remaining" primary + "Reject all" ghost.
- [ ] Accept: `applyRedlineDecisions` → `generateJSON` → `editor.commands.setContent` → scheduleSave; exit review. Reject all: exit review untouched. Failures toast; instruction preserved for retry.
- [ ] `bunx tsc --noEmit`; commit `feat(editor): ask-LISA redline review with per-block accept`

### Task 6: Live pass (controller-led)

- [ ] Drag drawer→chat attach; Open-in-Editor → side pane; viewer/drawer Edit on a DOCX (needs editor_docs collection — graceful otherwise); Ask-LISA redlines end-to-end (OPENAI_API_KEY present in .env? check — the app's light routes need it locally; if absent, verify the route errors gracefully and defer); both themes; gates; fixes.

## Self-review notes
- Spec §1→T1, §2→T2, §3→T3, §4→T4+T5, verification→T6. The parseBlocks environment decision (jsdom pragma) is made explicitly in T4. Event-handshake routing for Edit (T3) specified deterministically.
