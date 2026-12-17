# Files Drawer & Document Viewer Implementation Plan (Phase 2.2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tabbed DocumentViewer replacing the three preview drawers everywhere; a global FilesDrawer slide-over with search/folders/upload; folder drag-and-drop accepted in both the vault and the drawer.

**Architecture:** A `DocumentViewerProvider` + `useDocumentViewer()` context hosts a tabbed near-fullscreen overlay; all preview call sites migrate to it and the old drawers are deleted. A `FilesDrawer` Sheet mounts in the dashboard layout, reusing the vault's documents queries and a new shared folder-upload helper extracted from the vault's existing recursive traversal.

**Tech Stack:** Next.js 16 app router, shadcn/Radix (Dialog, Sheet, Tabs primitives available), `docx-preview` (already a dep), react-dropzone (already a dep), PocketBase client.

**Spec:** `docs/superpowers/specs/2026-07-03-files-drawer-viewer-design.md`

## Global Constraints

- Follow the 2.1 Legora-neutral tokens: hairline borders, `--shadow-sm/md` only, forest-green accent sparingly; radii from `--radius`.
- App code: `@/` alias, `"use client"` where hooks are used, no `.js` import suffixes.
- `ViewerDoc = { id?: string; name: string; url: string; fileType?: string }` — exact shape; later sub-projects call `useDocumentViewer().open()` with it.
- The vault-table imperative handle `openPreviewForDoc(doc)` keeps its SIGNATURE (the `?file=` palette flow depends on it); only its implementation changes.
- Blob URLs must be revoked when a tab closes and on unmount.
- After every task: `bunx tsc --noEmit` clean, `bun run lint` no new errors.
- Commit trailer on every commit: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`
- No component unit-test infra exists; verification is typecheck + the final live pass (Task 5). Do not invent test scaffolding.

---

### Task 1: DocumentViewer module + provider

**Files:**
- Create: `components/document-viewer/viewer-context.tsx`, `components/document-viewer/document-viewer.tsx`, `components/document-viewer/viewer-content.tsx`, `components/document-viewer/index.ts`
- Modify: `app/dashboard/layout.tsx` (mount provider + overlay)

**Interfaces:**
- Produces (from `@/components/document-viewer`):
  ```ts
  type ViewerDoc = { id?: string; name: string; url: string; fileType?: string }
  function DocumentViewerProvider({ children }): JSX.Element   // state only
  function DocumentViewerOverlay(): JSX.Element                 // the Dialog; mounted once
  function useDocumentViewer(): { open: (doc: ViewerDoc) => void; close: () => void }
  ```

- [ ] **Step 1: `viewer-context.tsx`** — context with `tabs: ViewerDoc[]`, `activeIndex`, `open(doc)` (dedup by `id ?? url`, focus existing tab or append+focus), `closeTab(i)`, `closeAll()`. Follow the split-context pattern from `components/header-actions.tsx` (setters stable) so `open` has a stable identity.
- [ ] **Step 2: `viewer-content.tsx`** — renders one `ViewerDoc` by type:
  - Decide type from `fileType`/name extension: pdf → fetch the url to a blob (`fetch` → `blob()` → `URL.createObjectURL`) rendered in `<iframe title={name} className="h-full w-full">`; revoke on unmount/doc change. docx/docm → port the exact render logic from `components/docx-preview-drawer.tsx` (fetch arrayBuffer → `renderAsync` from `docx-preview` into a ref'd div, same options). png/jpg/jpeg/webp/gif → `<img className="max-h-full max-w-full object-contain mx-auto">`. Else → centered fallback panel: file icon, name, "No inline preview available", Download + Open in tab buttons.
  - States: loading spinner (centered, `Loader2`), error panel with Retry button (re-runs the fetch).
- [ ] **Step 3: `document-viewer.tsx`** — the overlay: Radix Dialog (`DialogContent` customized to `max-w-[95vw] h-[92vh] p-0 gap-0 flex flex-col`). Top bar: tab strip (each tab: file-type icon, truncated name, per-tab close ×; active tab = `bg-background` on `bg-muted` strip, hairline borders) + right toolbar: Download (anchor to `url` with `download` attr), Print (`iframe.contentWindow.print()` for pdf; `window.print()` fallback), Open in tab (`window.open(url)`), Close all (Dialog close). Body: `<ViewerContent doc={tabs[activeIndex]} />` (keep mounted per active tab only — simplest; re-fetch on tab switch is acceptable). Escape/overlay-click closes.
- [ ] **Step 4: mount** — in `app/dashboard/layout.tsx` wrap children with `DocumentViewerProvider` (inside HeaderActionsProvider) and render `<DocumentViewerOverlay />` next to `<CommandPalette />`.
- [ ] **Step 5:** `bunx tsc --noEmit && bun run lint` clean; commit `feat(viewer): tabbed document viewer overlay + provider`.

---

### Task 2: Migrate all preview call sites, delete old drawers

**Files:**
- Modify: `components/vault-table.tsx`, `components/table-review-data-table.tsx`, `components/review-table.tsx`, `components/assistant-chat.tsx`
- Delete: `components/pdf-preview-drawer.tsx`, `components/pdf-preview-drawer-simple.tsx`, `components/docx-preview-drawer.tsx`

**Interfaces:**
- Consumes: `useDocumentViewer` (Task 1). vault-table's `openPreviewForDoc(doc: Document)` signature unchanged.

- [ ] **Step 1:** grep each of the four components for `PDFPreviewDrawer` / `DocxPreviewDrawer` / `PdfPreviewDrawerSimple` usage: replace the drawer state + JSX with `const viewer = useDocumentViewer()` and `viewer.open({ id, name, url, fileType })` calls at the same trigger points. In vault-table, `openPreviewForDoc` + row click both call `viewer.open` (branching by type disappears — the viewer handles it; keep the `window.open` fallback ONLY for types the viewer also can't render? No — always `viewer.open`; the viewer's fallback panel covers unknown types).
- [ ] **Step 2:** delete the three drawer files; `grep -rn "preview-drawer" app components` → only historical docs allowed (no code hits).
- [ ] **Step 3:** `bunx tsc --noEmit && bun run lint` clean; `bun run dev` boots. Commit `refactor(viewer): all previews through the tabbed viewer; drop legacy drawers`.

---

### Task 3: Shared folder-upload helper + vault folder drop

**Files:**
- Create: `lib/folder-upload.ts`
- Modify: `app/dashboard/[caseId]/vault/page.tsx` (accept folder drops)

**Interfaces:**
- Produces:
  ```ts
  type DroppedEntry = { file: File; relativePath: string }  // "sub/dir/name.pdf"
  async function collectDroppedEntries(items: DataTransferItemList): Promise<DroppedEntry[]>
  async function uploadWithFolders(opts: {
    caseId: string; parentId: string | null; entries: DroppedEntry[];
    onProgress?: (done: number, total: number) => void;
  }): Promise<{ uploaded: number; failed: number }>
  ```

- [ ] **Step 1:** Read the vault page's existing "Upload Folder" menu implementation and `checkForFoldersInItems`/`webkitGetAsEntry` plumbing. Extract the recursive `FileSystemEntry` walk into `collectDroppedEntries` (files get `relativePath` from their entry `fullPath`, stripped of the leading slash). Implement `uploadWithFolders`: group entries by directory path, create missing folder records depth-first (`documents` records with `fileType:'folder'`? — match EXACTLY how the existing Upload Folder flow creates folder records: read it first and reuse its record shape/creation calls), then upload files with `parent` set to their folder's id, sequentially with `onProgress`.
- [ ] **Step 2:** In the vault page's native-drop handler, REMOVE the folder-rejection toast path: when dropped items contain directories, call `collectDroppedEntries` + `uploadWithFolders` (parent = current folder), with a progress toast (`toast.loading` → update → success/fail counts) and a `getDocuments` refresh after. Plain file drops keep the existing path.
- [ ] **Step 3:** `bunx tsc --noEmit && bun run lint`; commit `feat(files): folder drag-and-drop upload (shared helper)`.

---

### Task 4: FilesDrawer + entry points + vault folder title

**Files:**
- Create: `components/files-drawer.tsx`
- Modify: `app/dashboard/layout.tsx` (mount), `components/site-header.tsx` (files button), `components/command-palette.tsx` (Browse files action), `app/dashboard/[caseId]/vault/page.tsx` (useHeaderTitle for folder)

**Interfaces:**
- Consumes: `useDocumentViewer`, `collectDroppedEntries`/`uploadWithFolders` (Task 3), `useCase()`, Sheet from `components/ui/sheet.tsx`.
- Produces: `FilesDrawer` mounted once; opened via `window.dispatchEvent(new CustomEvent("open-files-drawer"))` (same pattern as the palette event).

- [ ] **Step 1: `components/files-drawer.tsx`** — Sheet side="right" `w-[420px] sm:max-w-[420px] p-0`. Listens for `"open-files-drawer"`. State: `folderId: string | null`, `path: {id,name}[]`, `query`. Header: `Files in {selectedCase?.name}` + search Input (icon-prefixed like ListShell's). Query: if `query.trim().length >= 2` → case-wide name search (`caseId="…" && name ~ "…"`, quotes stripped, limit 50, no folder rows); else folder listing (`parent` filter like the vault, folders sorted first — folders are records with `fileType:'folder'`; confirm the exact convention from the vault query and reuse). Rows: folder rows navigate deeper (chevron); a breadcrumb row (Home icon + path segments, clickable) sits under the search. File rows: type icon, truncated name, muted meta line ("PDF · {relative time}"); click → `viewer.open(...)` (build the file URL the way vault-table does). Footer: full-width inverted button (`bg-foreground text-background hover:bg-foreground/90`) "Upload or sync files" → programmatically triggers a hidden `<input type="file" multiple>`; uploads into the current drawer folder via the same create calls the vault upload uses (reuse `uploadWithFolders` with flat entries). Whole Sheet body wrapped in a drop zone (dragover ring highlight; drop → `collectDroppedEntries` → `uploadWithFolders(parent=current folder)` → refresh + toast).
- [ ] **Step 2: entry points** — site-header: add a ghost icon Button (FolderOpen icon, `aria-label="Files"`, only when `selectedCase`) BEFORE the actions slot that dispatches the event. command-palette Actions group: add `Browse files` item dispatching the same event. Mount `<FilesDrawer />` in the dashboard layout next to the palette.
- [ ] **Step 3: vault folder title** — in the vault page, `useHeaderTitle(folderPath.length ? folderPath[folderPath.length-1].name : undefined)`.
- [ ] **Step 4:** `bunx tsc --noEmit && bun run lint`; dev boots. Commit `feat(files): global files drawer with search, folders, drop-to-upload`.

---

### Task 5: Live visual + interaction pass (controller-led)

- [ ] Open vault → PDF and DOCX rows land in the tabbed viewer; open both → two tabs; Download/Print/Open-in-tab work; close behaviors correct.
- [ ] ⌘K → file search → preview via the new viewer (subfolder file too). Review detail → citation/source doc opens in viewer. Chat thread file card → viewer.
- [ ] Files drawer: open from header button + ⌘K; browse folders; search; open file; upload button; drop files AND a folder (structure recreated in PB); both themes.
- [ ] Fix regressions found; full gates (`bunx tsc --noEmit && bun run lint && bunx vitest run`); commit fixes.

## Self-review notes

- Spec §1→Tasks 1-2, §2→Task 4, §3→Task 3, §4→Task 4 Step 3, verification→Task 5. Folder-record shape deliberately deferred to reading the existing Upload Folder flow (verify-before-use, not a placeholder).
