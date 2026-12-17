# Vault organization, live files, and sandbox-ready attachments

**Date:** 2026-07-31
**Status:** Approved design

## Problem

Three defects, all visible in one screenshot: the user asked the assistant to
"clean up the files and organize them as per folders," and the assistant
correctly reported that it could not.

1. **The agent cannot reorganize the vault.** `agent-worker/src/tools/pocketbase-tools.ts`
   exposes seven tools, every one of them read-only or additive. There is no way
   to create a folder, move a file, rename anything, or remove a duplicate. The
   agent's refusal was accurate, not a prompt failure.

2. **The vault UI is not live.** `components/files-drawer.tsx` fetches once when
   opened and again after an upload. It holds no realtime subscription, so a
   change made by the agent — or by a collaborator — is invisible until the
   drawer is closed and reopened. `app/dashboard/[caseId]/vault/page.tsx` (the
   sidebar's "Files") has the same gap.

3. **Attached files never reach the agent's sandbox.** `prepareAttachments`
   inlines up to 3 native document blocks and 8 extracted-text sections, then
   tells the agent to "use `materialize_document`" for the rest
   (`message-attachments.ts:21`, `:209`, `:215`). **That tool does not exist.**
   It is named in three notes the agent actually reads and was never built.
   Separately, a dragged folder is discarded outright at line 157
   (`if (doc.fileType === 'folder') continue`), and the drawer does not permit
   dragging folders at all.

The drawer is also a flat, single-level, breadcrumb-navigated list with no
multi-select, so there is no way to act on more than one file at a time.

## Non-goals

- No hard deletes. Nothing in this design permanently destroys a vault record.
- No refactor of the vault table's selection/sorting internals.
- No change to the plan-approval flow beyond withholding the new write tools
  during a planning turn.

---

## Part 1 — Vault mutation tools

**New file:** `agent-worker/src/tools/vault-organize-tools.ts`.

`pocketbase-tools.ts` is 614 lines; five more tools would push it past the point
where it reads as one unit. The shared `ToolsContext` interface and the
`textResult` helper move to `agent-worker/src/tools/tool-result.ts`, imported by
both files. No behavior changes in that extraction.

All tools run on the existing **user-scoped** PocketBase client
(`server.ts:307`), so PocketBase's own access rules remain the authority — the
worker cannot touch a case the user cannot.

### `create_vault_folder(name, parentFolderId?)`

Creates a `documents` record with `fileType: "folder"`, `fileSize: 0`,
`category: "Folder"`, `caseId`, `uploadedBy`, `parent` — the same payload as
`app/api/mobile/vault/folder/route.ts:31-38`, which stays the schema reference.

Idempotent: if a folder with that name already exists under that parent, return
its id rather than creating a second one. An agent organizing in several passes
must not produce three folders called "Discovery."

### `move_vault_items(itemIds[], destinationFolderId | null)`

Updates `parent` on each item. `null` means case root.

Guards:
- Every item must belong to `ctx.caseId`. Cross-case moves are refused.
- The destination must be a folder in the same case, or root.
- A folder may not move into itself or into any of its own descendants. The
  cycle check walks the destination's ancestor chain before writing.
- Returns a per-item `{ id, ok, error? }` list so a partial failure is visible
  rather than swallowed.

Writes are **sequential**, not `Promise.all`. This is deliberate: it is what
makes Part 2 read as reorganization happening rather than one bulk snap, and it
keeps a 40-file move from opening 40 concurrent PocketBase writes.

### `rename_vault_item(itemId, newName)`

Updates `name`. Same-case check.

If the old name carried an extension and the new one does not, the old extension
is re-appended. `isDocxMime()` and `getTypeLabel()` both key off the filename, so
an agent renaming `deposition-summary.docx` to `Deposition Summary` would
silently break type detection and the editable-doc path.

### `trash_vault_items(itemIds[], reason?)`

Find-or-creates a case-root folder named `_Trash` and moves the items into it.
Never issues a PocketBase `delete`.

Guards: refuses to trash `_Trash` itself; same-case check as above. Returns the
trash folder id and the count moved. The user empties it from the vault UI, where
recursive delete already exists (`vault-table.tsx:204`).

This is the answer to "delete the 4 duplicate resumes and 6 empty placeholders":
the agent can act, and the action is reversible.

### `materialize_document(documentIds[])`

Downloads the **original bytes** of one or more vault documents into
`<cwd>/case/files/<safe-name>` and returns the workspace-relative paths.

`case/` currently holds extracted *text* only (`case-workspace.ts`), which is
right for grep but useless for anything that needs the real file — running
`pdftotext` on a specific page range, unzipping a `.docx`, reading a spreadsheet
with python. This tool closes that gap and is the tool the three orphaned notes
in `message-attachments.ts` have been pointing at all along.

Guards:
- Same-case check; folders are rejected with a message pointing at `list_vault`.
- Per-file and total byte budgets.
- **Streamed to disk** via `Readable.fromWeb(res.body)` → `createWriteStream`,
  never buffered whole. The worker runs at 1GiB with `/tmp` backed by RAM on
  Cloud Run; buffering large files is the documented OOM cause at
  `message-attachments.ts:145-150`.
- Filenames sanitized and deduplicated with the same approach as
  `textFileName()` so a hostile or colliding document name cannot escape
  `case/files/`.

### Wiring

- All five names added to `POCKETBASE_TOOL_NAMES` (the allowlist read by
  `agent.ts`).
- The four *mutating* tools (`create_vault_folder`, `move_vault_items`,
  `rename_vault_item`, `trash_vault_items`) are added to `PLANNING_WITHHELD`
  (`agent.ts:395`) alongside `Write`, `Edit`, `Bash`, and `save_to_vault`, so a
  plan-first turn stays genuinely read-only and cannot reorganize a vault before
  the user approves the plan. `materialize_document` is **not** withheld — it
  only reads, and a planning turn may legitimately need to open a file.
- A short paragraph in `agent.ts`'s `# TOOLS & WORKING STYLE` block states that
  the vault is writable, names the five tools, and states the rule that
  "delete" means trash, never destroy.

`list_vault` already emits folder ids alongside file ids, so the agent has
everything it needs to chain these without a new read tool.

---

## Part 2 — Live vault updates

**New hook:** `hooks/use-vault-realtime.ts`

```
useVaultRealtime(caseId, onChange, { enabled }) -> Set<string>  // recently-changed ids
```

- Subscribes `pb.collection("documents").subscribe("*", handler, { filter: 'caseId="…"' })`.
- On any create / update / delete: records the id in a `changed` set that
  auto-expires after ~1.6s (this drives the highlight), and schedules a
  **250ms-debounced** `onChange()`.
- Holds `onChange` in a ref so callers need not memoize it.
- Uses the `cancelled` flag + late-unsubscribe pattern already established at
  `realtime-notifications.tsx:319`, so a subscription resolving after unmount
  tears itself down.

The hook refetches through each component's **existing** load path rather than
patching rows in place. The vault table carries selection, sorting, and
optimistic bulk-delete state that surgical row patching would fight with, and
the debounce means an agent moving five files produces roughly one refetch
rather than five.

An app-wide `documents` subscription already exists in
`realtime-notifications.tsx:326` (create-only, for notifications). The
PocketBase JS SDK supports multiple listeners per collection with distinct
filter options, so the two coexist.

### Wired into

- **`components/files-drawer.tsx`** — drives the tree loader, gated on `open`.
  Changed rows get a brief `bg-primary/10` flash via the returned id set.
- **`app/dashboard/[caseId]/vault/page.tsx`** — drives
  `getDocuments(0, searchParams.get("folder"))`, the same entry point the manual
  refresh button uses (`page.tsx:964`). `changedIds` passes down to
  `components/vault-table.tsx` as an optional prop for row highlight.

Existing interactions, both benign: the vault page optimistically strips rows on
bulk delete (`page.tsx:625`) and uploads already call `getDocuments(0)`. The
debounced refetch coalesces with each and re-confirms server state.

This also delivers the collaboration case — a second lawyer's upload or move
appears without a manual refresh.

---

## Part 3 — Drawer: tree, bulk select, and drag

### Lazy tree

Root children load on open. Expanding a folder fetches its children once into a
`Map<parentId, DrawerDoc[]>` cache. A realtime event invalidates only the
affected parent, not the whole tree.

Breadcrumb drill-down is removed — it is redundant once the hierarchy is
visible. Search mode still renders a flat result list exactly as it does today
(`files-drawer.tsx:124-131`).

### Bulk select

A checkbox per row backed by `selectedIds: Set<string>`, with shift-click range
selection over the flattened list of currently-visible rows. When the selection
is non-empty, a bar appears at the top of the drawer: count · Clear · Attach to
chat.

### Drag

- Both files **and** folders become draggable. Today folders are excluded
  (`files-drawer.tsx:401`).
- `onDragStart`: if the dragged row is part of the current selection, the payload
  is the entire selection. Otherwise it is that row alone, and it replaces the
  selection — the behavior of Finder and Explorer.
- The `application/x-lisa-doc` payload becomes an **array** of
  `{ id, name, fileType }`. The parser at `assistant-chat.tsx:1317` is widened to
  accept both the old bare object and the new array, so any other surface still
  emitting the old shape keeps working.
- A dragged folder travels as a **single reference** and is expanded worker-side.
  Dropping a 40-file folder must not fire 40 client-side queries.
- The checkbox carries `draggable={false}` and stops propagation on pointer-down,
  so ticking it never initiates a drag.
- The existing `Files`-only gate on the upload drop-ring (`files-drawer.tsx:300`,
  `:333`) is untouched — the drawer's own row drags must not light it up.

### Attachment cap

`MAX_ATTACHED_DOCS = 10` (`assistant-chat.tsx:817`) is retained for **loose
files**: selecting more shows a toast, as it does today. A dropped or attached
**folder** is exempt — it occupies one chip regardless of how many files it
contains, because its expansion happens in the worker and its cost is bounded
there by the native/text budgets rather than by chip count.

---

## Part 4 — Attachments the agent can open

Two changes in `agent-worker/src/lib/message-attachments.ts`.

### Folder refs expand

A ref with `fileType === 'folder'` is currently discarded at line 157. Instead it
expands to its file descendants — recursively, from the document list already
being queried — and each descendant is treated as an attached ref. Expansion is
bounded by the same document cap the case workspace uses, and any truncation is
surfaced as a note rather than silently dropped.

### Every attachment is pre-staged on disk

Every attached ref, whether or not it wins a slot in the 3-native / 8-text
budget, has its original bytes written to `case/files/` (via the same streamed
writer `materialize_document` uses, under a shared total-byte budget). The
prompt's attachment section then lists each file's **workspace path** beside its
name.

Pre-staging stops when the total-byte budget is reached — it does not fail the
run. Files that were not staged are listed by name and id with a note saying to
call `materialize_document` for them, so nothing a user attached ever becomes
invisible to the agent.

The consequence is the point of this part: for the ordinary case the agent runs
nothing to get at what the user dragged in — the files are already sitting in its
sandbox, greppable and executable. `materialize_document` becomes the escape
hatch for what exceeded the budget, which is what those three orphaned notes
always meant.

`describeCaseCorpus()` (`case-workspace.ts:179`) gains a line documenting
`case/files/` and the tool.

---

## Testing

**`agent-worker/__tests__/vault-organize-tools.test.ts`** (vitest, fake
PocketBase client in the shape used by `documents.test.ts`):

- `create_vault_folder` returns the existing id for a duplicate name under the
  same parent, and creates a new one under a different parent.
- `move_vault_items` rejects an item from another case.
- `move_vault_items` rejects moving a folder into its own descendant.
- `move_vault_items` returns per-item results when one id is bad and the rest
  are good.
- `rename_vault_item` re-appends a dropped extension and leaves an
  intentionally-changed extension alone.
- `trash_vault_items` creates `_Trash` on first call and reuses it on the
  second, and refuses to trash `_Trash`.
- `materialize_document` rejects a cross-case id and a folder id, and sanitizes
  a name containing path separators.

**`agent-worker/__tests__/message-attachments.test.ts`** (extended or new):

- A folder ref expands to its file descendants.
- A ref beyond the native/text budget still yields a `case/files/` path in the
  prompt section.

`hooks/use-vault-realtime.ts` gets no unit test. It is a thin binding over the
PocketBase realtime client whose failure mode is immediately visible; it is
verified by running the app with the drawer open during an agent run.

## Verification

- `cd agent-worker && npm test`
- `npx tsc --noEmit` at the repo root (note: `npm run build` currently fails
  under bun on prosemirror types — a known lockfile divergence unrelated to this
  work).
- Manual: open the Files drawer beside the assistant, ask it to organize a case
  vault, and confirm folders appear and rows move live; then select several
  files plus a folder, drag them onto the chat, and confirm the agent reports
  reading them from `case/files/`.
