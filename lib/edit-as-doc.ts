// "Edit" on a document (Phase 2.6 Task 3): converts a stored file into an
// `editor_docs` record so it can be opened in the tiptap-based editor, plus
// the shared routing handshake that decides whether that record opens in the
// assistant's side panel (Task 2's `open-editor-pane` listener) or a full
// page navigation.
//
// Mirrors assistant-chat.tsx's `handleOpenInEditor` ("Open in Editor" on a
// chat answer) so both flows produce `editor_docs` records EditorPane can
// open interchangeably: same extension set (`getEditorExtensions`), same
// `deriveSnippet`/`generateText` snippet derivation, same field names.

import type PocketBase from "pocketbase"
import { marked } from "marked"
import { generateJSON, generateText } from "@tiptap/core"
import { getEditorExtensions } from "@/components/editor/extensions"
import { deriveSnippet } from "@/components/editor/use-editor-doc"
import { withFileToken } from "@/lib/pb-files"

/** The metadata needed just to *classify* a file (name + mime/fileType) —
 * satisfied by both `ViewerDoc` (has a `url` already) and the drawer's
 * `DrawerDoc` (which doesn't; it builds a url lazily only when needed).
 * Structural on purpose so this module has no dependency on either caller's
 * doc type. */
export type EditableFileMeta = {
  name: string
  fileType?: string
}

/** Adds the fetchable `url` — required once we actually convert the file. */
export type EditableFile = EditableFileMeta & {
  url: string
}

export type EditableKind = "docx" | "html" | "md" | "txt"

/** Same 404-means-collection-missing convention as
 * components/editor/use-editor-doc.ts and assistant-chat.tsx's
 * handleOpenInEditor — the `editor_docs` collection may not exist yet on
 * every deployment (pending the one-time `setup:pb` run). */
export const NOT_SET_UP_MESSAGE = "Editor isn't set up on this workspace yet"

export function isNotSetUp(error: unknown): boolean {
  const status =
    (error as { status?: number; response?: { status?: number } } | null)?.status ??
    (error as { response?: { status?: number } } | null)?.response?.status
  return status === 404
}

function getExtension(name: string): string {
  const idx = name.lastIndexOf(".")
  return idx === -1 ? "" : name.slice(idx + 1).toLowerCase()
}

/** Classifies a file as an editable kind, or `null` if editing isn't
 * supported (pdf, images, pptx/xlsx, etc. — PDF/tracked-changes round-trip is
 * out of scope per the Phase 2.6 spec). Extends the extension/mime heuristics
 * in components/document-viewer/viewer-content.tsx's `categorize` — that
 * helper lumps html/md/txt into "other" since it only needs to pick a
 * preview renderer; editing needs to tell them apart. */
export function getEditableKind(doc: EditableFileMeta): EditableKind | null {
  const ft = (doc.fileType ?? "").toLowerCase()
  const ext = getExtension(doc.name)

  if (
    ft.includes("wordprocessingml") ||
    ft.includes("msword") ||
    ft.includes("ms-word.document.macroenabled") ||
    ext === "docx" ||
    ext === "docm"
  ) {
    return "docx"
  }
  if (ft.includes("html") || ext === "html" || ext === "htm") return "html"
  if (ft.includes("markdown") || ext === "md" || ext === "markdown") return "md"
  if (ft.startsWith("text/") || ext === "txt") return "txt"
  return null
}

export function isEditableDoc(doc: EditableFileMeta): boolean {
  return getEditableKind(doc) !== null
}

/** Title editor_docs records get when created from a file — exported so
 * callers can pass the exact same string into the `open-editor-pane` event
 * without re-fetching the record just created. */
export function editedDocTitle(name: string): string {
  return `${name} (edit)`
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

// Plain text -> one <p> per line (blank lines become an empty paragraph with
// a <br> so they don't collapse to nothing under tiptap's HTML parser).
function txtToHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => `<p>${line.length ? escapeHtml(line) : "<br>"}</p>`)
    .join("")
}

/** Fetches `doc`'s bytes, converts them to HTML by type, then to tiptap JSON
 * via `generateJSON(html, getEditorExtensions())`, and creates a new
 * `editor_docs` record. Returns the new record's id. Throws
 * `Error("This file type can't be edited")` for unsupported types, or the
 * raw PocketBase error on fetch/create failure (check `isNotSetUp` for the
 * collection-missing case). */
export async function createEditorDocFromFile(
  pb: PocketBase,
  { caseId, userId, doc, fileId }: { caseId: string; userId: string; doc: EditableFile; fileId?: string }
): Promise<string> {
  const kind = getEditableKind(doc)
  if (!kind) {
    throw new Error("This file type can't be edited")
  }

  const res = await fetch(await withFileToken(doc.url))
  if (!res.ok) {
    throw new Error(`Failed to fetch document: ${res.status}`)
  }

  let html: string
  switch (kind) {
    case "docx": {
      const arrayBuffer = await res.arrayBuffer()
      // Dynamic import: mammoth pulls in jszip/xmlbuilder/etc., which we
      // don't want in the main client bundle for users who never edit a
      // docx. Plain `"mammoth"` (not `mammoth/mammoth.browser`) is correct
      // here — its package.json `browser` field remaps two internal
      // submodules (unzip, docx/files) to browser-safe versions, which
      // Next.js's webpack applies automatically for client bundles; the
      // README documents `require("mammoth")` as "the usual way" in both
      // node and the browser. `mammoth/mammoth.browser` is a separate
      // standalone UMD bundle meant for script-tag (no-bundler) use.
      const mammoth = (await import("mammoth")).default
      const converted = await mammoth.convertToHtml({ arrayBuffer })
      html = converted.value
      break
    }
    case "md": {
      html = await marked.parse(await res.text())
      break
    }
    case "html": {
      html = await res.text()
      break
    }
    case "txt": {
      html = txtToHtml(await res.text())
      break
    }
  }

  const json = generateJSON(html, getEditorExtensions())
  const plainText = generateText(json, getEditorExtensions())
  const snippet = deriveSnippet(plainText)
  const title = editedDocTitle(doc.name)

  const created = await pb.collection("editor_docs").create({
    caseId,
    userId,
    title,
    content: json,
    snippet,
    ...(fileId ? { fileId } : {}),
  })

  return created.id
}

/**
 * Unified-docs open path (2026-07-17 spec §1): a vault file's canonical
 * editable version. Returns the already-linked `editor_docs` id if one
 * exists for `fileId`; otherwise converts the file exactly once (via
 * `createEditorDocFromFile`) and marks the source `documents` record
 * `docKind: "uploaded"` (best-effort — older deployments may not have the
 * field yet, and the linkage itself doesn't depend on it).
 */
export async function findOrCreateEditorDocForFile(
  pb: PocketBase,
  { caseId, userId, doc, fileId }: { caseId: string; userId: string; doc: EditableFile; fileId: string }
): Promise<string> {
  try {
    // fileId is a PocketBase record id (alphanumeric) — safe to inline.
    const existing = await pb.collection("editor_docs").getFirstListItem(`fileId = "${fileId}"`)
    return existing.id
  } catch (err) {
    const status =
      (err as { status?: number; response?: { status?: number } } | null)?.status ??
      (err as { response?: { status?: number } } | null)?.response?.status
    // 404 = no linked doc yet (or collection missing — createEditorDocFromFile
    // will surface that case properly). Anything else is a real failure.
    if (status !== 404) throw err
  }

  const id = await createEditorDocFromFile(pb, { caseId, userId, doc, fileId })
  try {
    await pb.collection("documents").update(fileId, { docKind: "uploaded" })
  } catch {
    // best-effort — see docstring
  }
  return id
}

/**
 * "New document" (unified-docs spec §1): creates the Files catalog entry
 * (`documents`, docKind "editable", no stored file) and its editable body
 * (`editor_docs`) together, returning the editor doc id to navigate to.
 * If the editor_docs create fails the orphaned catalog entry is removed so
 * Files never shows a doc that can't open.
 */
export async function createBlankEditableDoc(
  pb: PocketBase,
  { caseId, userId, title = "Untitled document" }: { caseId: string; userId: string; title?: string }
): Promise<string> {
  const file = await pb.collection("documents").create({
    name: title,
    caseId,
    uploadedBy: userId,
    fileType: "doc",
    fileSize: 0,
    docKind: "editable",
    parent: "",
  })
  try {
    const created = await pb.collection("editor_docs").create({
      caseId,
      userId,
      title,
      content: { type: "doc", content: [] },
      snippet: "",
      fileId: file.id,
    })
    return created.id
  } catch (err) {
    await pb.collection("documents").delete(file.id).catch(() => {})
    throw err
  }
}

/** The Task 2/3 routing handshake: dispatches `open-editor-pane` with
 * `{docId, title, handled: false}`; a listener (assistant-chat.tsx, when
 * mounted and on lg+) synchronously flips `detail.handled = true` if it
 * opens the pane. `dispatchEvent` is synchronous, so `detail.handled` is
 * already final by the time it returns — no timers needed. Falls back to a
 * page navigation when nothing handled it (below lg, or the assistant isn't
 * mounted at all — e.g. Edit from the vault page). */
export function routeToEditor(
  router: { push: (href: string) => void },
  caseId: string,
  docId: string,
  title: string
): void {
  const detail: { docId: string; title: string; handled: boolean } = { docId, title, handled: false }
  window.dispatchEvent(new CustomEvent("open-editor-pane", { detail }))
  if (!detail.handled) {
    router.push(`/dashboard/${caseId}/docs/${docId}`)
  }
}
