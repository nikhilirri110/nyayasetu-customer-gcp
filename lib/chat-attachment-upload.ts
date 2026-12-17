// Chat attachment upload — the replacement for the inline-base64 attachment path.
//
// Files dropped straight onto a message used to be base64'd into a `data:` URL and
// posted inside the request body, which landed in `agent_runs.input_message`. That
// field is capped at 5,000,000 bytes, and base64 + JSON escaping inflates ~1.37x, so
// the effective ceiling for ALL attachments combined was ~3.6MB — well under the 50MB
// a user can upload to the Vault. Past it, `createRun` threw a PocketBase validation
// error and the route returned an opaque 500.
//
// Now a dropped file is uploaded to PocketBase as an ordinary `documents` record and
// the message carries only its `{id, name}` reference — the exact shape the Vault
// picker already sends. Direct-attach and Vault-attach become one code path, the
// request body stays a few hundred bytes, and uploads go browser -> PocketBase
// directly, so Cloud Run's 32MiB request limit never applies.
//
// File record shape must match lib/folder-upload.ts and the vault page exactly, since
// existing UI and queries rely on it.

import pb from "@/lib/pocketbase"

/** Folder that chat-dropped files land in, so they're findable in the Vault. */
export const CHAT_ATTACHMENTS_FOLDER = "Chat attachments"

/**
 * Per-file ceiling. Matches the `documents.file` PocketBase field maxSize (50MB);
 * anything larger is rejected by PocketBase anyway, so catch it in the UI where we
 * can say something useful. The nginx (openresty) proxy in front of PocketBase
 * rejects bodies over ~80-85MB with a 413, so 50MB clears it comfortably.
 */
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024

/** Bound on files per message — keeps one drop from queuing a hundred uploads. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 25

/** How many uploads run at once. Enough to saturate a link without stampeding PB. */
const UPLOAD_CONCURRENCY = 4

export interface UploadedAttachment {
  id: string
  name: string
}

export interface AttachmentUploadProgress {
  /** Files finished (successfully or not). */
  done: number
  total: number
  /** Name of the file that just finished, for a live status line. */
  current?: string
}

export interface AttachmentUploadResult {
  attached: UploadedAttachment[]
  /** Files that could not be uploaded, with a reason suitable for a toast. */
  failed: { name: string; reason: string }[]
}

/**
 * The composer holds attachments as `FileUIPart`s whose `url` is a `blob:` URL
 * (an object URL for the file the user dropped) — the original `File` object is
 * not retained. Both `blob:` and `data:` URLs are fetchable, so this recovers real
 * `File`s for upload without going through base64 either way.
 *
 * Must be called before the composer clears its attachments, since `clear()`
 * revokes the object URLs. PromptInput only clears after `onSubmit` resolves.
 */
export async function filesFromAttachments(
  parts: { url?: string; filename?: string; mediaType?: string }[],
): Promise<{ files: File[]; unreadable: string[] }> {
  const files: File[] = []
  const unreadable: string[] = []

  for (const part of parts) {
    const name = part.filename || "attachment"
    if (!part.url) {
      unreadable.push(name)
      continue
    }
    try {
      const response = await fetch(part.url)
      const blob = await response.blob()
      files.push(new File([blob], name, { type: part.mediaType || blob.type || "application/octet-stream" }))
    } catch (error) {
      console.error("Could not read attachment back from its object URL:", name, error)
      unreadable.push(name)
    }
  }

  return { files, unreadable }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB"]
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
}

/**
 * Reject files the upload would fail on anyway, so the user gets a specific message
 * instead of a 500. Returns the files worth uploading plus per-file rejections.
 */
export function validateAttachments(files: File[]): {
  accepted: File[]
  rejected: { name: string; reason: string }[]
} {
  const accepted: File[] = []
  const rejected: { name: string; reason: string }[] = []

  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      rejected.push({
        name: file.name,
        reason: `${formatBytes(file.size)} exceeds the ${formatBytes(MAX_ATTACHMENT_BYTES)} limit`,
      })
      continue
    }
    if (file.size === 0) {
      rejected.push({ name: file.name, reason: "file is empty" })
      continue
    }
    if (accepted.length >= MAX_ATTACHMENTS_PER_MESSAGE) {
      rejected.push({
        name: file.name,
        reason: `over the ${MAX_ATTACHMENTS_PER_MESSAGE}-file limit for one message`,
      })
      continue
    }
    accepted.push(file)
  }

  return { accepted, rejected }
}

/**
 * Resolve the case's "Chat attachments" folder, creating it on first use. Cached per
 * case for the page's lifetime so a burst of drops doesn't race to create duplicates.
 */
const folderCache = new Map<string, Promise<string | null>>()

async function getOrCreateChatFolder(caseId: string): Promise<string | null> {
  const cached = folderCache.get(caseId)
  if (cached) return cached

  const resolve = (async (): Promise<string | null> => {
    const filter = `caseId = "${caseId}" && fileType = "folder" && name = "${CHAT_ATTACHMENTS_FOLDER}"`
    try {
      const existing = await pb.collection("documents").getFullList({ filter, $autoCancel: false })
      if (existing.length > 0) return existing[0].id
    } catch (error) {
      console.warn("Could not look up the chat attachments folder:", error)
    }

    try {
      const folderData = new FormData()
      folderData.append("name", CHAT_ATTACHMENTS_FOLDER)
      folderData.append("caseId", caseId)
      folderData.append("uploadedBy", pb.authStore.model?.id || "")
      folderData.append("fileType", "folder")
      folderData.append("fileSize", "0")
      folderData.append("category", "Folder")
      folderData.append("parent", "")
      const created = await pb.collection("documents").create(folderData)
      return created.id
    } catch (error) {
      // A folder is a nicety, not a requirement — fall back to the case root so a
      // failure here never blocks the actual attachment.
      console.warn("Could not create the chat attachments folder:", error)
      return null
    }
  })()

  folderCache.set(caseId, resolve)
  // Don't cache a rejection — let the next drop retry.
  resolve.catch(() => folderCache.delete(caseId))
  return resolve
}

async function uploadOne(file: File, caseId: string, parentId: string | null): Promise<UploadedAttachment> {
  const formData = new FormData()
  formData.append("file", file)
  formData.append("name", file.name)
  formData.append("caseId", caseId)
  formData.append("uploadedBy", pb.authStore.model?.id || "")
  formData.append("fileType", file.type || "application/octet-stream")
  formData.append("fileSize", file.size.toString())
  formData.append("parent", parentId || "")

  const record = await pb.collection("documents").create(formData, { $autoCancel: false })
  return { id: record.id, name: file.name }
}

/**
 * Upload every dropped file into the case's "Chat attachments" folder and return the
 * `{id, name}` references to attach to the message. Never throws — a file that fails
 * is reported in `failed` so the message can still be sent with whatever succeeded.
 *
 * Results preserve the input order regardless of completion order, so the chips the
 * user sees match the order they dropped files in.
 */
export async function uploadChatAttachments(opts: {
  caseId: string
  files: File[]
  onProgress?: (progress: AttachmentUploadProgress) => void
  signal?: AbortSignal
}): Promise<AttachmentUploadResult> {
  const { caseId, files, onProgress, signal } = opts
  if (files.length === 0) return { attached: [], failed: [] }

  const parentId = await getOrCreateChatFolder(caseId)

  const attached: (UploadedAttachment | null)[] = new Array(files.length).fill(null)
  const failed: { name: string; reason: string }[] = []
  const total = files.length
  let done = 0
  let next = 0

  const worker = async () => {
    for (;;) {
      const index = next++
      if (index >= files.length) return
      if (signal?.aborted) return
      const file = files[index]
      try {
        attached[index] = await uploadOne(file, caseId, parentId)
      } catch (error: unknown) {
        const reason = (error as { message?: string })?.message || "upload failed"
        console.error("Chat attachment upload failed for", file.name, error)
        failed.push({ name: file.name, reason })
      } finally {
        done++
        onProgress?.({ done, total, current: file.name })
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(UPLOAD_CONCURRENCY, files.length) }, worker)
  )

  return { attached: attached.filter((a): a is UploadedAttachment => a !== null), failed }
}
