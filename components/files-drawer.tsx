"use client"

// Global "Files" slide-over: browse the active case's vault as a lazy TREE,
// search across the whole case, multi-select rows, open a file in the tabbed
// document viewer, drag files or whole folders onto the assistant chat, and
// upload/drop files into the vault. Opened from anywhere via
// `window.dispatchEvent(new CustomEvent("open-files-drawer"))` (site-header's
// Files button, the command palette's "Browse files" action).
//
// Mirrors the vault page's query conventions exactly: folders are `documents`
// records with `fileType: "folder"`, root-level items have an empty/null
// `parent`, and file URLs are built the same way vault page's `getDocuments`
// builds them.
//
// The tree replaced breadcrumb drill-down: with the assistant reorganizing files
// live, being able to see a folder's contents in place — and select across
// levels — matters more than a one-level-at-a-time view. Rows update in real
// time via useVaultRealtime, so an agent creating folders and moving files into
// them is visible as it happens.

import * as React from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { formatDistanceToNow } from "date-fns"
import { toast } from "sonner"
import {
  ChevronRightIcon,
  ImageIcon,
  Loader2,
  PenLine,
  Search,
  UploadIcon,
} from "lucide-react"
import pb from "@/lib/pocketbase"
import { isDocxMime } from "@/lib/acceptable-file-types"
import { cn } from "@/lib/utils"
import { useCase } from "@/components/case-context"
import { useUser } from "@/components/user-context"
import { useCollaboration } from "@/components/collaboration-context"
import { useDocumentViewer } from "@/components/document-viewer"
import { useVaultRealtime } from "@/hooks/use-vault-realtime"
import { collectDroppedEntries, uploadWithFolders, type DroppedEntry } from "@/lib/folder-upload"
import {
  findOrCreateEditorDocForFile,
  isEditableDoc,
  isNotSetUp,
  NOT_SET_UP_MESSAGE,
} from "@/lib/edit-as-doc"
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"

interface DrawerDoc {
  id: string
  name: string
  file: string
  fileType: string
  docKind?: string
  parent?: string
  created: string
}

/** One row of the flattened tree, with the depth needed to indent it. */
interface TreeRow {
  doc: DrawerDoc
  depth: number
}

/** PocketBase stores a root-level item's parent as "" — used as the tree's root key. */
const ROOT = ""

function buildFileUrl(doc: DrawerDoc): string {
  if (!doc.file) return ""
  return (
    (process.env.NEXT_PUBLIC_POCKETBASE_URL || "https://us.councilgpt.com") +
    "/api/files/documents/" +
    doc.id +
    "/" +
    doc.file
  )
}

function getTypeLabel(fileType: string, name: string): string {
  if (fileType === "application/pdf") return "PDF"
  if (isDocxMime(fileType, name)) return "Word"
  if (fileType.startsWith("image/")) return "Image"
  const ext = name.includes(".") ? name.split(".").pop() : undefined
  return ext ? ext.toUpperCase() : "File"
}

function FileTypeIcon({ fileType, name }: { fileType: string; name: string }) {
  if (fileType === "folder") return <img src="/folder.svg" alt="" className="size-4 shrink-0" />
  if (fileType === "application/pdf") return <img src="/pdf.svg" alt="" className="size-4 shrink-0" />
  if (isDocxMime(fileType, name)) return <img src="/word.svg" alt="" className="size-4 shrink-0" />
  if (fileType.startsWith("image/")) return <ImageIcon className="size-4 shrink-0 text-blue-500" />
  return <img src="/file.svg" alt="" className="size-4 shrink-0" />
}

export function FilesDrawer() {
  const { selectedCase } = useCase()
  const { user } = useUser()
  const { hasPermission } = useCollaboration()
  const viewer = useDocumentViewer()
  const router = useRouter()
  const canUpload = hasPermission("canUploadDocuments")

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [childrenByParent, setChildrenByParent] = useState<Record<string, DrawerDoc[]>>({})
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [loadingParents, setLoadingParents] = useState<Set<string>>(() => new Set())
  const [searchResults, setSearchResults] = useState<DrawerDoc[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [searching, setSearching] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const lastClickedRef = useRef<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener("open-files-drawer", onOpen)
    return () => window.removeEventListener("open-files-drawer", onOpen)
  }, [])

  // Reset navigation whenever the active case changes so a stale folder from
  // a different case's vault can never leak into view.
  useEffect(() => {
    setChildrenByParent({})
    setExpanded(new Set())
    setSelectedIds(new Set())
    setQuery("")
  }, [selectedCase?.id])

  const isSearching = query.trim().length >= 2

  /** Fetch one level of the tree. Folders sort before files, then by name. */
  const loadChildren = useCallback(
    async (parentId: string) => {
      if (!selectedCase) return
      setLoadingParents((prev) => new Set(prev).add(parentId))
      try {
        const filter =
          parentId === ROOT
            ? `caseId="${selectedCase.id}" && (parent="" || parent=null)`
            : `caseId="${selectedCase.id}" && parent="${parentId}"`
        const res = await pb.collection("documents").getList<DrawerDoc>(1, 200, { filter, sort: "name" })
        const sorted = [...res.items].sort((a, b) => {
          if ((a.fileType === "folder") !== (b.fileType === "folder")) {
            return a.fileType === "folder" ? -1 : 1
          }
          return a.name.localeCompare(b.name)
        })
        setChildrenByParent((prev) => ({ ...prev, [parentId]: sorted }))
      } catch (error) {
        console.error("Failed to load vault level:", error)
        setChildrenByParent((prev) => ({ ...prev, [parentId]: [] }))
      } finally {
        setLoadingParents((prev) => {
          const next = new Set(prev)
          next.delete(parentId)
          return next
        })
      }
    },
    [selectedCase]
  )

  /** Reload every level currently on screen — the realtime refetch path. */
  const reloadTree = useCallback(async () => {
    const parents = new Set<string>([ROOT, ...expanded])
    await Promise.all([...parents].map((p) => loadChildren(p)))
  }, [expanded, loadChildren])

  const changedIds = useVaultRealtime(selectedCase?.id, reloadTree, { enabled: open })

  const runSearch = useCallback(async () => {
    if (!selectedCase) return
    const q = query.trim()
    if (q.length < 2) return
    setSearching(true)
    try {
      const safe = q.replace(/"/g, "")
      const res = await pb.collection("documents").getList<DrawerDoc>(1, 50, {
        filter: `caseId="${selectedCase.id}" && name~"${safe}" && fileType!="folder"`,
        sort: "-updated",
      })
      setSearchResults(res.items)
    } catch (error) {
      console.error("Failed to search vault:", error)
      setSearchResults([])
    } finally {
      setSearching(false)
    }
  }, [selectedCase, query])

  // Load the root level when the drawer opens. Kept separate from the search
  // effect below: sharing one effect meant every keystroke under the 2-character
  // search threshold refetched the whole root level.
  useEffect(() => {
    if (!open) return
    void loadChildren(ROOT)
  }, [open, loadChildren])

  useEffect(() => {
    if (!open || !isSearching) return
    const t = setTimeout(runSearch, 250)
    return () => clearTimeout(t)
  }, [open, isSearching, runSearch])

  /** Depth-first flatten of the expanded tree — the render list and the unit
   * shift-select ranges over. */
  const rows: TreeRow[] = useMemo(() => {
    if (isSearching) return searchResults.map((doc) => ({ doc, depth: 0 }))
    const out: TreeRow[] = []
    const walk = (parentId: string, depth: number) => {
      for (const doc of childrenByParent[parentId] ?? []) {
        out.push({ doc, depth })
        if (doc.fileType === "folder" && expanded.has(doc.id)) walk(doc.id, depth + 1)
      }
    }
    walk(ROOT, 0)
    return out
  }, [isSearching, searchResults, childrenByParent, expanded])

  const toggleExpanded = useCallback(
    (doc: DrawerDoc) => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(doc.id)) {
          next.delete(doc.id)
        } else {
          next.add(doc.id)
          if (!childrenByParent[doc.id]) void loadChildren(doc.id)
        }
        return next
      })
    },
    [childrenByParent, loadChildren]
  )

  /** Checkbox click. Shift extends from the last clicked row over what's visible. */
  const toggleSelected = useCallback(
    (id: string, shiftKey: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        const anchor = lastClickedRef.current
        if (shiftKey && anchor) {
          const ids = rows.map((r) => r.doc.id)
          const from = ids.indexOf(anchor)
          const to = ids.indexOf(id)
          if (from !== -1 && to !== -1) {
            const [lo, hi] = from < to ? [from, to] : [to, from]
            for (let i = lo; i <= hi; i++) next.add(ids[i])
            return next
          }
        }
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      lastClickedRef.current = id
    },
    [rows]
  )

  /**
   * Dragging a row that is part of the selection drags the whole selection;
   * dragging one that isn't drags only it and replaces the selection, matching
   * Finder and Explorer. Folders travel as a single reference — the worker
   * expands them (expandAttachmentRefs), so dropping a 40-file folder does not
   * fire 40 client queries.
   */
  const handleRowDragStart = useCallback(
    (e: React.DragEvent, doc: DrawerDoc) => {
      let payload: Array<{ id: string; name: string; fileType: string }>
      if (selectedIds.has(doc.id) && selectedIds.size > 1) {
        const byId = new Map(rows.map((r) => [r.doc.id, r.doc]))
        payload = [...selectedIds]
          .map((id) => byId.get(id))
          .filter((d): d is DrawerDoc => Boolean(d))
          .map((d) => ({ id: d.id, name: d.name, fileType: d.fileType }))
      } else {
        setSelectedIds(new Set([doc.id]))
        payload = [{ id: doc.id, name: doc.name, fileType: doc.fileType }]
      }
      // Custom mime type the assistant chat's drop target reads to attach these
      // docs by reference (id + name) — no bytes on the wire.
      e.dataTransfer.setData("application/x-lisa-doc", JSON.stringify(payload))
      e.dataTransfer.setData("text/plain", payload.map((p) => p.name).join(", "))
      e.dataTransfer.effectAllowed = "copy"
    },
    [rows, selectedIds]
  )

  // Row "Edit" / opening an editable file: resolve the file's canonical
  // editable doc (converting exactly once — unified-docs spec §1) and
  // navigate to the doc view. The drawer closes itself once the handoff
  // succeeds rather than leaving it open behind the editor.
  const handleEditFile = useCallback(
    async (item: DrawerDoc) => {
      if (!selectedCase) return
      const userId = user?.id
      if (!userId) {
        toast.error("Session expired. Please log in again.")
        return
      }
      const url = buildFileUrl(item)
      if (!url && item.docKind !== "editable") {
        toast.error("This file has no stored content")
        return
      }
      setEditingId(item.id)
      try {
        const docId = await findOrCreateEditorDocForFile(pb, {
          caseId: selectedCase.id,
          userId,
          doc: { name: item.name, url, fileType: item.fileType },
          fileId: item.id,
        })
        setOpen(false)
        router.push(`/dashboard/${selectedCase.id}/docs/${docId}`)
      } catch (err) {
        console.error("Failed to edit document:", err)
        if (err instanceof Error && err.message === "This file type can't be edited") {
          toast.error(err.message)
        } else if (isNotSetUp(err)) {
          toast.error(NOT_SET_UP_MESSAGE)
        } else {
          toast.error("Failed to edit document")
        }
      } finally {
        setEditingId(null)
      }
    },
    [selectedCase, user, router]
  )

  const handleFileOpen = useCallback(
    (item: DrawerDoc) => {
      // Editable docs open straight into the editor (same as Files rows).
      if (item.docKind === "editable" || isEditableDoc(item)) {
        void handleEditFile(item)
        return
      }
      const url = buildFileUrl(item)
      if (!url) {
        toast.error("This file has no stored content")
        return
      }
      viewer.open({ id: item.id, name: item.name, url, fileType: item.fileType })
      setOpen(false)
    },
    [handleEditFile, viewer]
  )

  /** With no breadcrumb there is no "current folder": an upload lands in the one
   * selected folder if there is exactly one, otherwise at the case root. */
  const uploadTargetId = useMemo(() => {
    if (selectedIds.size !== 1) return null
    const onlyId = [...selectedIds][0]
    const only = rows.find((r) => r.doc.id === onlyId)
    return only?.doc.fileType === "folder" ? only.doc.id : null
  }, [rows, selectedIds])

  const runUpload = useCallback(
    async (entries: DroppedEntry[], skipped = 0) => {
      if (!selectedCase) return
      if (!pb.authStore.isValid || !pb.authStore.model?.id) {
        toast.error("Please ensure you are logged in")
        return
      }
      if (entries.length === 0) {
        toast.error("Could not read the dropped items")
        return
      }

      const label = (done: number, total: number) =>
        skipped > 0
          ? `Uploading ${done} / ${total} file(s)... (${skipped} could not be read)`
          : `Uploading ${done} / ${total} file(s)...`

      const toastId = toast.loading(label(0, entries.length))
      try {
        const { uploaded, failed } = await uploadWithFolders({
          caseId: selectedCase.id,
          parentId: uploadTargetId,
          entries,
          onProgress: (done, total) => toast.loading(label(done, total), { id: toastId }),
        })
        if (failed === 0) {
          const msg = skipped > 0
            ? `${uploaded} file(s) uploaded successfully (${skipped} could not be read)`
            : `${uploaded} file(s) uploaded successfully`
          toast.success(msg, { id: toastId })
        } else if (uploaded === 0) {
          const msg = skipped > 0
            ? `Failed to upload ${failed} file(s) (${skipped} could not be read)`
            : `Failed to upload ${failed} file(s)`
          toast.error(msg, { id: toastId })
        } else {
          const msg = skipped > 0
            ? `${uploaded} file(s) uploaded, ${failed} failed (${skipped} could not be read)`
            : `${uploaded} file(s) uploaded, ${failed} failed`
          toast.warning(msg, { id: toastId })
        }
      } catch (error) {
        console.error("Files drawer upload failed:", error)
        toast.error("Upload failed", { id: toastId })
      } finally {
        void reloadTree()
      }
    },
    [selectedCase, uploadTargetId, reloadTree]
  )

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const entries: DroppedEntry[] = Array.from(fileList).map((file) => ({ file, relativePath: file.name }))
    runUpload(entries)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    // Gate on "Files" so the drawer's own row drags (custom
    // "application/x-lisa-doc" mime type, used to attach a doc to the
    // assistant chat — see assistant-chat.tsx) don't get treated as an OS
    // file drop and trigger a spurious upload of nothing.
    if (!e.dataTransfer.types.includes("Files")) return
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (!canUpload) {
      toast.error("You do not have permission to upload documents")
      return
    }
    const dtItems = e.dataTransfer?.items
    if (!dtItems || dtItems.length === 0) return
    void (async () => {
      const { entries, skipped } = await collectDroppedEntries(dtItems)
      await runUpload(entries, skipped)
    })()
  }

  const loading = isSearching ? searching : loadingParents.has(ROOT) && rows.length === 0

  return (
    // modal={false}: lets the drawer stay open while the user drags a file row
    // out of it and onto the assistant chat underneath (Radix's modal Sheet
    // otherwise disables outside pointer events, which would swallow the drop).
    // This also drops the dimming overlay (Radix skips it in non-modal mode) —
    // the panel still reads as a layer via its own border-l/shadow-lg.
    <Sheet open={open} onOpenChange={setOpen} modal={false}>
      <SheetContent side="right" className="w-full max-w-[420px] gap-0 p-0 sm:max-w-[420px]">
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col transition-shadow",
            dragActive && "ring-2 ring-inset ring-primary"
          )}
          onDragOver={(e) => {
            // Same "Files"-only gate as handleDrop — ignore the drawer's own
            // row drags (application/x-lisa-doc) so the upload ring doesn't
            // light up while a row is being dragged out to the chat.
            if (!e.dataTransfer.types.includes("Files")) return
            e.preventDefault()
            if (canUpload) setDragActive(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragActive(false)
          }}
          onDrop={handleDrop}
        >
          <SheetHeader className="gap-3 border-b">
            <SheetTitle>Files in {selectedCase?.name}</SheetTitle>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search files…"
                className="pl-9"
              />
            </div>
          </SheetHeader>

          {selectedIds.size > 0 && (
            <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-sm">
              <span className="text-muted-foreground">
                {selectedIds.size} selected — drag onto the chat to attach
              </span>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
                Clear
              </Button>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center text-sm text-muted-foreground">
                {isSearching ? "No files match your search." : "This case has no files yet."}
              </div>
            ) : (
              <ul className="divide-y">
                {rows.map(({ doc: item, depth }) => {
                  const isFolder = item.fileType === "folder"
                  const editable = !isFolder && isEditableDoc(item)
                  return (
                    <li key={item.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        draggable
                        onDragStart={(e) => handleRowDragStart(e, item)}
                        onClick={() => (isFolder ? toggleExpanded(item) : handleFileOpen(item))}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" && e.key !== " ") return
                          e.preventDefault()
                          if (isFolder) toggleExpanded(item)
                          else handleFileOpen(item)
                        }}
                        style={{ paddingLeft: `${16 + depth * 16}px` }}
                        className={cn(
                          "group flex w-full cursor-grab items-center gap-2 py-2.5 pr-4 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent active:cursor-grabbing",
                          selectedIds.has(item.id) && "bg-accent/60",
                          changedIds.has(item.id) && "bg-primary/10"
                        )}
                      >
                        <Checkbox
                          draggable={false}
                          checked={selectedIds.has(item.id)}
                          aria-label={`Select ${item.name}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleSelected(item.id, e.shiftKey)
                          }}
                          className="shrink-0"
                        />
                        {isFolder && !isSearching ? (
                          <ChevronRightIcon
                            className={cn(
                              "size-3.5 shrink-0 text-muted-foreground transition-transform",
                              expanded.has(item.id) && "rotate-90"
                            )}
                          />
                        ) : (
                          <span className="size-3.5 shrink-0" />
                        )}
                        <FileTypeIcon fileType={item.fileType} name={item.name} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{item.name}</div>
                          {!isFolder && (
                            <div className="truncate text-xs text-muted-foreground">
                              {getTypeLabel(item.fileType, item.name)} ·{" "}
                              {formatDistanceToNow(new Date(item.created), { addSuffix: true })}
                            </div>
                          )}
                        </div>
                        {loadingParents.has(item.id) && (
                          <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                        )}
                        {editable && (
                          <button
                            type="button"
                            aria-label={`Edit ${item.name}`}
                            disabled={editingId === item.id}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleEditFile(item)
                            }}
                            className="hidden shrink-0 rounded p-1.5 text-muted-foreground hover:bg-background hover:text-foreground group-hover:flex group-focus-visible:flex"
                          >
                            {editingId === item.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <PenLine className="size-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {canUpload && (
            <SheetFooter className="border-t p-4">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleFilesSelected(e.target.files)
                  e.target.value = ""
                }}
              />
              <Button
                className="w-full bg-foreground text-background hover:bg-foreground/90"
                onClick={() => fileInputRef.current?.click()}
                disabled={!selectedCase}
              >
                <UploadIcon className="size-4" />
                Upload or sync files
              </Button>
            </SheetFooter>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
