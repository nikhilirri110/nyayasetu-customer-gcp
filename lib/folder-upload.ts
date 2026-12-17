// Shared folder-drop upload helper.
//
// Extracted from the vault page's original "Upload Folder" flow
// (app/dashboard/[caseId]/vault/page.tsx / components/file-upload.tsx), which
// used `webkitdirectory` input selection + `webkitRelativePath` to recreate
// folder structure. This module does the same thing for native drag-and-drop
// (`DataTransferItemList` + `webkitGetAsEntry`) so both entry points create
// identical `documents` records.
//
// Folder record shape (must match components/file-upload.tsx's
// `getOrCreateFolder` exactly, since existing UI/queries rely on it):
//   name, caseId, uploadedBy, fileType: 'folder', fileSize: '0',
//   category: 'Folder', parent (empty string for root)
//
// File record shape (must match handleFileUpload / handleUpload exactly):
//   file, name, caseId, uploadedBy, fileType (mime or 'application/octet-stream'),
//   fileSize, parent (empty string for root)

import pb from "@/lib/pocketbase"

export type DroppedEntry = { file: File; relativePath: string }

// Minimal shape of the (non-standard but universally supported in Chromium/
// WebKit) File and Directory Entries API. Not in lib.dom.d.ts, so we type
// only what we use.
interface FileSystemEntryLike {
  isFile: boolean
  isDirectory: boolean
  fullPath: string
  file(successCallback: (file: File) => void, errorCallback?: (err: unknown) => void): void
  createReader(): FileSystemDirectoryReaderLike
}

interface FileSystemDirectoryReaderLike {
  readEntries(
    successCallback: (entries: FileSystemEntryLike[]) => void,
    errorCallback?: (err: unknown) => void
  ): void
}

function readEntryAsFile(entry: FileSystemEntryLike): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject))
}

function readDirectoryBatch(reader: FileSystemDirectoryReaderLike): Promise<FileSystemEntryLike[]> {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject))
}

// `readEntries` only returns entries in batches and must be called
// repeatedly until it resolves an empty array. Failure-tolerant: skips
// failed batches with a warning.
async function readAllDirectoryEntries(reader: FileSystemDirectoryReaderLike): Promise<{ entries: FileSystemEntryLike[]; skipped: number }> {
  const all: FileSystemEntryLike[] = []
  let skipped = 0
  let batch: FileSystemEntryLike[] = []

  try {
    batch = await readDirectoryBatch(reader)
  } catch (error) {
    console.warn("Failed to read initial directory batch:", error)
    return { entries: all, skipped: 1 }
  }

  while (batch.length > 0) {
    all.push(...batch)
    try {
      batch = await readDirectoryBatch(reader)
    } catch (error) {
      console.warn("Failed to read subsequent directory batch:", error)
      skipped++
      break
    }
  }
  return { entries: all, skipped }
}

async function walkEntry(entry: FileSystemEntryLike, out: DroppedEntry[], skippedTracker: { count: number }): Promise<void> {
  if (entry.isFile) {
    try {
      const file = await readEntryAsFile(entry)
      // fullPath is always leading-slash-prefixed, e.g. "/sub/dir/name.pdf".
      const relativePath = entry.fullPath.replace(/^\/+/, "")
      out.push({ file, relativePath })
    } catch (error) {
      console.warn(`Failed to read file entry ${entry.fullPath}:`, error)
      skippedTracker.count++
    }
  } else if (entry.isDirectory) {
    try {
      const result = await readAllDirectoryEntries(entry.createReader())
      skippedTracker.count += result.skipped
      for (const child of result.entries) {
        await walkEntry(child, out, skippedTracker)
      }
    } catch (error) {
      console.warn(`Failed to walk directory ${entry.fullPath}:`, error)
      skippedTracker.count++
    }
  }
}

/**
 * Recursively walks a native drop's `DataTransferItemList`, resolving any
 * directories via the WebKit File System Entry API, and returns a flat list
 * of files with folder-relative paths preserved (so callers can recreate the
 * folder structure). Plain files (no directory) get their bare name as the
 * relative path.
 *
 * Failure-tolerant: any `entry.file()` or `readEntries()` failure is logged
 * and that entry/subtree is skipped, allowing the walk to continue. Returns
 * both the collected entries and a count of skipped entries due to errors.
 */
export async function collectDroppedEntries(items: DataTransferItemList): Promise<{ entries: DroppedEntry[]; skipped: number }> {
  const out: DroppedEntry[] = []
  const topLevelEntries: FileSystemEntryLike[] = []
  const skippedTracker = { count: 0 }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.kind !== "file") continue

    const getAsEntry = (item as unknown as { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry
    const entry = getAsEntry?.call(item) ?? null

    if (entry) {
      topLevelEntries.push(entry)
    } else {
      // Fallback for browsers without the Entries API — treat as a flat file.
      const file = item.getAsFile()
      if (file) out.push({ file, relativePath: file.name })
    }
  }

  for (const entry of topLevelEntries) {
    await walkEntry(entry, out, skippedTracker)
  }

  return { entries: out, skipped: skippedTracker.count }
}

function parseFolderPath(relativePath: string): string[] {
  const parts = relativePath.split("/").filter((part) => part.length > 0)
  return parts.slice(0, -1)
}

/**
 * Gets or creates the `documents` folder record chain for `folderPath`
 * (an array of folder names, root-to-leaf), returning the id of the deepest
 * folder. Mirrors components/file-upload.tsx's `getOrCreateFolder` record
 * shape and existing-folder lookup exactly, so folders created via drag-drop
 * are indistinguishable from ones created via the "Upload Folder" menu.
 */
async function getOrCreateFolder(
  caseId: string,
  folderPath: string[],
  baseParentId: string | null,
  folderCache: Map<string, string>
): Promise<string | null> {
  if (folderPath.length === 0) {
    return baseParentId
  }

  let currentParentId = baseParentId || ""
  let fullPath = ""

  for (const folderName of folderPath) {
    fullPath = fullPath ? `${fullPath}/${folderName}` : folderName
    const cacheKey = `${currentParentId || "root"}/${fullPath}`

    if (folderCache.has(cacheKey)) {
      currentParentId = folderCache.get(cacheKey) || ""
      continue
    }

    try {
      let filter = `caseId="${caseId}" && name="${folderName}" && fileType="folder"`
      filter += currentParentId ? ` && parent="${currentParentId}"` : ` && (parent="" || parent=null)`

      const existingFolders = await pb.collection("documents").getFullList({
        filter,
        $autoCancel: false,
      })

      if (existingFolders.length > 0) {
        currentParentId = existingFolders[0].id
        folderCache.set(cacheKey, currentParentId)
        continue
      }
    } catch (error) {
      console.error("Error checking for existing folder:", error)
    }

    try {
      const folderData = new FormData()
      folderData.append("name", folderName)
      folderData.append("caseId", caseId)
      folderData.append("uploadedBy", pb.authStore.model?.id || "")
      folderData.append("fileType", "folder")
      folderData.append("fileSize", "0")
      folderData.append("category", "Folder")
      folderData.append("parent", currentParentId || "")

      const newFolder = await pb.collection("documents").create(folderData)
      currentParentId = newFolder.id
      folderCache.set(cacheKey, currentParentId)
    } catch (error) {
      console.error(`Failed to create folder ${folderName}:`, error)
      throw new Error(`Failed to create folder: ${folderName}`)
    }
  }

  return currentParentId
}

/**
 * Uploads a flat list of dropped entries, recreating any folder structure
 * implied by `relativePath` under `parentId`, then uploading each file
 * sequentially with `parent` set to its resolved folder id. Folder and file
 * `documents` records use the exact same field shape as the existing
 * "Upload Folder" menu / plain-file upload flows.
 */
export async function uploadWithFolders(opts: {
  caseId: string
  parentId: string | null
  entries: DroppedEntry[]
  onProgress?: (done: number, total: number) => void
}): Promise<{ uploaded: number; failed: number }> {
  const { caseId, parentId, entries, onProgress } = opts
  const total = entries.length
  let done = 0
  let uploaded = 0
  let failed = 0

  const folderCache = new Map<string, string>()

  // Pre-create the folder structure depth-first so every file that shares a
  // folder resolves to the same (already-created) folder id instead of
  // racing to create duplicates.
  const folderPaths = new Set<string>()
  for (const entry of entries) {
    const path = parseFolderPath(entry.relativePath)
    if (path.length > 0) folderPaths.add(path.join("/"))
  }
  const sortedPaths = Array.from(folderPaths).sort(
    (a, b) => a.split("/").length - b.split("/").length
  )
  for (const pathStr of sortedPaths) {
    try {
      await getOrCreateFolder(caseId, pathStr.split("/"), parentId, folderCache)
    } catch (error) {
      console.error("Failed to create folder structure for", pathStr, error)
    }
  }

  for (const entry of entries) {
    try {
      const folderPath = parseFolderPath(entry.relativePath)
      const fileParentId =
        folderPath.length > 0
          ? (await getOrCreateFolder(caseId, folderPath, parentId, folderCache)) || ""
          : parentId || ""

      const formData = new FormData()
      formData.append("file", entry.file)
      formData.append("name", entry.file.name)
      formData.append("caseId", caseId)
      formData.append("uploadedBy", pb.authStore.model?.id || "")
      formData.append("fileType", entry.file.type || "application/octet-stream")
      formData.append("fileSize", entry.file.size.toString())
      formData.append("parent", fileParentId)

      await pb.collection("documents").create(formData)
      uploaded++
    } catch (error) {
      console.error("Upload error for file:", entry.file.name, error)
      failed++
    } finally {
      done++
      onProgress?.(done, total)
    }
  }

  return { uploaded, failed }
}
