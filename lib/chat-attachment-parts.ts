/**
 * Attachments as MESSAGE PARTS.
 *
 * Attachments used to exist only in `attachedDocsRef` — a ref drained into the
 * request at send time and then cleared. Nothing about them ever landed on the
 * message itself, which caused two bugs:
 *
 *   • The chips vanished the moment a message was sent. The sent-message
 *     renderer reads `message.parts` for `file`/`image` entries, and there were
 *     none, so a message with ten attachments rendered as bare text.
 *   • Editing a message re-sent only the text. The edit path calls `sendMessage`
 *     again, but the ref had been emptied by the original send, so the run went
 *     out with `attachedDocs: []` and the agent silently lost the files.
 *
 * Both are the same missing fact: which documents this message carries. Putting
 * that on the message as `file` parts fixes the display path for free (the
 * renderer already looks there) and gives the edit path something to recover
 * from. `saveChatMessages` persists `file` parts verbatim and `loadChatMessages`
 * restores them, so the chips survive a reload too.
 *
 * The vault id rides as `docId`, NOT `id`: the persistence layer strips `id`
 * from every part, so an id stored there would not survive a round-trip.
 */
import pb from '@/lib/pocketbase';
import { pocketbaseUrl } from '@/lib/assistant-utils';

/** A vault reference attached to a message. Mirrors assistant-chat's AttachedDoc. */
export interface AttachedDocRef {
  id: string;
  name: string;
  fileType?: string;
}

/**
 * A `file` part that remembers which vault document it came from. `url` is the
 * plain (unsigned) vault URL — `lib/pb-files.ts` attaches a short-lived token at
 * the moment bytes are fetched, so it stays stable and safe to persist.
 */
export interface AttachmentFilePart {
  type: 'file';
  mediaType: string;
  filename: string;
  url: string;
  /** PocketBase `documents` record id. Empty-safe: '' means not re-sendable. */
  docId: string;
}

/**
 * Build the `file` parts for a set of vault references.
 *
 * Looks the records up in one request to recover the stored filename (needed for
 * a previewable URL) and the real MIME type (needed for image thumbnails). The
 * lookup is best-effort: a folder has no bytes, and a record may be unreadable,
 * but the user still attached it — so a chip is always produced, just without a
 * URL. Losing the chip would be worse than losing the preview.
 */
export async function buildAttachmentFileParts(
  docs: AttachedDocRef[],
): Promise<AttachmentFilePart[]> {
  if (!docs.length) return [];

  const byId = new Map<string, { file?: string; fileType?: string }>();
  try {
    // PocketBase rejects filters longer than 3501 characters, so a big folder
    // expansion would otherwise lose every preview at once. Chunk the lookup.
    const CHUNK = 50;
    for (let index = 0; index < docs.length; index += CHUNK) {
      const chunk = docs.slice(index, index + CHUNK);
      const filter = chunk.map((d) => `id="${d.id}"`).join(' || ');
      const list = await pb.collection('documents').getList(1, chunk.length, {
        filter,
        fields: 'id,file,fileType',
        $autoCancel: false,
      } as Record<string, unknown>);
      for (const item of (list?.items ?? []) as Array<Record<string, unknown>>) {
        byId.set(String(item.id), {
          file: typeof item.file === 'string' ? item.file : '',
          fileType: typeof item.fileType === 'string' ? item.fileType : '',
        });
      }
    }
  } catch {
    // Fall through: chips without URLs still beat no chips at all.
  }

  // Map over `docs`, never over the response — the caller's order is the order
  // the user attached them in, and PocketBase does not preserve it.
  return docs.map((doc) => {
    const record = byId.get(doc.id);
    const stored = record?.file ?? '';
    const fileType = doc.fileType || record?.fileType || '';
    const isFolder = fileType === 'folder';
    return {
      type: 'file' as const,
      mediaType: fileType || 'application/octet-stream',
      filename: doc.name,
      url: isFolder || !stored ? '' : `${pocketbaseUrl}/api/files/documents/${doc.id}/${stored}`,
      docId: doc.id,
    };
  });
}

/**
 * Recover the vault references from a message's parts — the inverse of
 * `buildAttachmentFileParts`, used when re-sending an edited message.
 *
 * Parts without a `docId` are dropped: they predate this change or came from
 * somewhere else, and without an id the worker cannot fetch them, so re-sending
 * them would claim attachments that never arrive.
 */
export function filePartsToAttachedDocs(parts: unknown): AttachedDocRef[] {
  if (!Array.isArray(parts)) return [];
  const docs: AttachedDocRef[] = [];
  for (const raw of parts) {
    const part = raw as Record<string, unknown>;
    if (!part || (part.type !== 'file' && part.type !== 'image')) continue;
    const docId = typeof part.docId === 'string' ? part.docId : '';
    if (!docId) continue;
    const name =
      (typeof part.filename === 'string' && part.filename) ||
      (typeof part.name === 'string' && part.name) ||
      'Attachment';
    const mediaType = typeof part.mediaType === 'string' ? part.mediaType : '';
    docs.push({
      id: docId,
      name,
      ...(mediaType === 'folder' ? { fileType: 'folder' } : {}),
    });
  }
  return docs;
}
