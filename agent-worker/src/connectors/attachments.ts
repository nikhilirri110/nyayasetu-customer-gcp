/**
 * Resolves vault document references (approved by the user as part of an
 * email_send / email_create_draft connector action) into the actual file
 * bytes needed to attach them to a Google or Microsoft message.
 *
 * Runs against the user's own PocketBase client so PocketBase's own access
 * rules bound which documents can be read — the same rule the vault tools
 * (fetch_file_content, list_vault) rely on.
 */
import type PocketBase from 'pocketbase';
import { signedFileUrl } from '../lib/vault-files.js';

export interface EmailAttachmentRef {
  documentId: string;
  filename?: string;
}

export interface ResolvedAttachment {
  filename: string;
  mimeType: string;
  contentBase64: string;
}

export interface ResolvedVaultDocumentBytes {
  id: string;
  name: string;
  filename: string;
  fileType: string;
  approved?: boolean;
  approvedBy?: string;
  approvedAt?: string;
  bytes: Buffer;
  contentBase64: string;
}

// Keeps the resolved payload comfortably under Microsoft Graph's ~4MB limit
// for attachments sent inline with sendMail/create-message (no resumable
// upload session), which is the tighter of the two providers' limits.
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function safeFilename(value: string): string {
  return value.replace(/[\r\n"]+/g, ' ').trim() || 'attachment';
}

function fileNameFor(doc: any): string | null {
  return typeof doc.file === 'string' ? doc.file : doc.file?.filename || doc.file?.name || null;
}

// Confirms a case-vault document id is real and visible to this user, before
// any approval card is ever shown for it — the request-time half of the same
// check resolveEmailAttachments does at execution time. Runs against the
// user's own PocketBase client so the same access rules apply here too.
export async function verifyVaultDocument(pb: PocketBase, documentId: string): Promise<{ id: string; name: string; fileType?: string; file?: unknown; approved?: boolean; approvedBy?: string; approvedAt?: string }> {
  let doc: any;
  try {
    doc = await pb.collection('documents').getOne(documentId, { fields: 'id,name,fileType,file,approved,approvedBy,approvedAt' });
  } catch {
    throw new Error(
      `Document "${documentId}" was not found in the case vault, or is not accessible to you. ` +
        'It must be a real vault document id returned by save_to_vault, list_vault, or ' +
        'search_case_files — never invented or guessed.',
    );
  }
  if (doc.fileType === 'folder') {
    throw new Error(`"${doc.name}" is a folder, not a document, and cannot be used here.`);
  }
  return {
    id: doc.id,
    name: doc.name,
    fileType: doc.fileType,
    file: doc.file,
    approved: Boolean(doc.approved),
    approvedBy: typeof doc.approvedBy === 'string' ? doc.approvedBy : '',
    approvedAt: typeof doc.approvedAt === 'string' ? doc.approvedAt : '',
  };
}

export async function resolveVaultDocumentBytes(pb: PocketBase, documentId: string): Promise<ResolvedVaultDocumentBytes> {
  const doc = await verifyVaultDocument(pb, documentId);
  const filename = fileNameFor(doc);
  if (!filename) throw new Error(`"${doc.name}" has no file attached.`);
  const url = await signedFileUrl(pb, doc);
  if (!url) throw new Error(`"${doc.name}" has no file attached.`);

  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download "${doc.name}" (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error(`"${doc.name}" is empty and cannot be used.`);

  return {
    id: doc.id,
    name: doc.name,
    filename,
    fileType: doc.fileType && doc.fileType !== 'folder' ? doc.fileType : 'application/octet-stream',
    approved: doc.approved,
    approvedBy: doc.approvedBy,
    approvedAt: doc.approvedAt,
    bytes,
    contentBase64: bytes.toString('base64'),
  };
}

export async function resolveEmailAttachments(
  pb: PocketBase,
  refs: EmailAttachmentRef[] | undefined,
): Promise<ResolvedAttachment[]> {
  if (!refs || !refs.length) return [];

  const resolved: ResolvedAttachment[] = [];
  let totalBytes = 0;
  for (const ref of refs) {
    let doc: any;
    try {
      doc = await pb.collection('documents').getOne(ref.documentId);
    } catch {
      throw new Error(`Attachment document ${ref.documentId} was not found or is not accessible.`);
    }
    if (doc.fileType === 'folder') {
      throw new Error(`"${doc.name}" is a folder and cannot be attached to an email.`);
    }
    const filename = fileNameFor(doc);
    if (!filename) throw new Error(`"${doc.name}" has no file to attach.`);
    const url = await signedFileUrl(pb, doc);
    if (!url) throw new Error(`"${doc.name}" has no file to attach.`);

    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not download "${doc.name}" to attach (HTTP ${response.status}).`);
    const buffer = Buffer.from(await response.arrayBuffer());

    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new Error(
        `"${doc.name}" is ${(buffer.length / 1024 / 1024).toFixed(1)}MB, over the ${MAX_ATTACHMENT_BYTES / 1024 / 1024}MB email attachment limit.`,
      );
    }
    totalBytes += buffer.length;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      throw new Error(`Attachments total more than ${MAX_TOTAL_ATTACHMENT_BYTES / 1024 / 1024}MB, over the email size limit.`);
    }

    resolved.push({
      filename: safeFilename(ref.filename?.trim() || doc.name || `attachment-${doc.id}`),
      mimeType: doc.fileType && doc.fileType !== 'folder' ? doc.fileType : 'application/octet-stream',
      contentBase64: buffer.toString('base64'),
    });
  }
  return resolved;
}
