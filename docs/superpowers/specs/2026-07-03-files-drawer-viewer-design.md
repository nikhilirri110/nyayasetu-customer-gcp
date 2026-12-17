# Phase 2.2 — Files drawer & tabbed document viewer

**Date:** 2026-07-03
**Status:** Approved under the user's blanket Phase-2 go-ahead ("complete all"). Second of five sub-projects; builds on the 2.1 shell primitives.

## Goal

Legora-grade document handling: one **tabbed document viewer** replacing the three divergent preview drawers, a **global files slide-over drawer** reachable from anywhere, and **first-class drag-and-drop** (including folders, which the vault currently rejects with a toast).

## Design

### 1. `DocumentViewer` — one tabbed overlay for all documents

New `components/document-viewer/` module replacing `pdf-preview-drawer.tsx`, `pdf-preview-drawer-simple.tsx`, and `docx-preview-drawer.tsx` at every call site (`vault-table`, `table-review-data-table`, `review-table`, `assistant-chat`).

- **API:** `DocumentViewerProvider` mounted in the dashboard layout; `useDocumentViewer()` returns `{ open(doc: ViewerDoc), close() }` with `ViewerDoc = { id?: string; name: string; url: string; fileType?: string }`. Opening a second document adds a **tab** (Legora style — tabs across the top); re-opening an already-open doc focuses its tab. Tabs are session-scoped (cleared on close).
- **Chrome:** near-fullscreen overlay (Radix Dialog, ~95vw/95vh, quiet border/shadow per 2.1 tokens): tab strip on top; toolbar right — Download, Print, Open in tab, Close. Content area per file type:
  - **PDF** → `<iframe>` of a blob URL (Chrome's native viewer already provides thumbnails, zoom, search, print — matches the Legora reference without shipping react-pdf).
  - **DOCX/DOCM** → `docx-preview` render (port the existing logic).
  - **Images** (png/jpg/webp/gif) → centered `<img>` with zoom-to-fit.
  - Anything else → "No inline preview" panel with Download / Open in tab.
- Blob URLs are revoked on tab close/unmount. Loading state = centered spinner; fetch failure = inline error with retry.
- The vault page's `openPreviewForDoc` imperative-handle path and the ⌘K `?file=` flow route through the new viewer (the vault-table handle's implementation swaps internally; its signature stays).
- The two old PDF drawers and the DOCX drawer are **deleted** once call sites migrate.

### 2. `FilesDrawer` — global slide-over file panel

New `components/files-drawer.tsx`: right-side Sheet (~420px) in the dashboard layout, opened via a new ⌘K action ("Browse files") and a paperclip/folder button surfaced in the site header actions area on every case page (small ghost icon button, always present when a case is selected).

- Header: "Files in {case}" + close; search input filtering by name (server query on the case, ≥2 chars, like the palette).
- Body: folder navigation (breadcrumb row + folder rows first, then file rows: icon, name, meta line "DOCX · 2 days ago"). Clicking a file opens it in `DocumentViewer`. Data via the same `documents` collection queries the vault uses (`caseId` + `parent` filters).
- Footer: full-width **"Upload or sync files"** primary button (black/near-black per Legora reference → use `--foreground`-on-`--background` inverted button) → opens the existing upload dialog flow scoped to the current drawer folder.
- The whole drawer is a **drop zone**: dropping files uploads into the current folder; dropping **folders** recreates the folder structure (see §3).
- Realtime-lite: refresh the listing after uploads complete; no PB realtime subscription needed in this pass.

### 3. Folder drag-and-drop (vault + drawer)

The vault currently detects folder drags via `webkitGetAsEntry` and rejects them. Extract the recursive traversal that the "Upload Folder" menu path already uses into a shared helper `lib/folder-upload.ts` (`collectDroppedEntries(dataTransfer): Promise<{files: File[], paths: string[]}>` + `uploadWithFolders(caseId, parentId, entries, onProgress)` creating PB folder records as needed), and use it in BOTH the vault page's drop handler and the FilesDrawer drop zone. Dropping a mixed selection (files + folders) works. Progress via the existing upload toast/dialog patterns.

### 4. Detail-page title adoption (small)

Vault: when inside a folder, call `useHeaderTitle(folderName)` so the breadcrumb reads `Case / Files / {folder}`. (Review/intake detail titles come with 2.3.)

## Out of scope

Tabular-review internals (2.3), chat layout changes (2.4 — chat keeps calling the viewer overlay), editor (2.5), PB schema changes (none needed — documents collection already supports folders via `parent`).

## Verification

tsc/lint/vitest green; live browser pass: open PDFs + DOCX from vault, review citations, chat file cards, and palette — all land in the tabbed viewer; multi-tab behavior; files drawer browse/search/upload; folder drop creating structure; both themes.
