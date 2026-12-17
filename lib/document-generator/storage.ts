import type PocketBase from 'pocketbase';

const pocketbaseUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';

/**
 * Upload document to PocketBase.
 */
export async function uploadToPocketBase(
  pb: PocketBase,
  buffer: Buffer,
  filename: string,
  caseId: string,
  uploadedBy: string,
  parentId: string = ''
): Promise<{ id: string; url: string; fileSize: number }> {
  const uint8Array = new Uint8Array(buffer);
  const mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const blob = new Blob([uint8Array], { type: mimeType });
  const file = new File([blob], filename, { type: mimeType });

  const formData = new FormData();
  formData.append('file', file);
  formData.append('name', filename);
  formData.append('caseId', caseId);
  formData.append('uploadedBy', uploadedBy);
  formData.append('fileType', mimeType);
  formData.append('fileSize', buffer.length.toString());
  // The vault is a folder tree: it lists documents by caseId + parent, where
  // the root view filters on parent="" || parent=null. Every other upload path
  // sets this. Without it, a generated document is created in PocketBase but
  // never participates in the folder hierarchy, so it never shows in the vault.
  // Default '' places it at the case root, matching manual uploads.
  formData.append('parent', parentId);

  const document = await pb.collection('documents').create(formData);

  let fileUrl = '';
  if (document.file) {
    if (typeof document.file === 'string') {
      fileUrl = `${pocketbaseUrl}/api/files/documents/${document.id}/${document.file}`;
    } else if ((document.file as any).url) {
      fileUrl = (document.file as any).url;
    } else if ((document.file as any).filename) {
      fileUrl = `${pocketbaseUrl}/api/files/documents/${document.id}/${(document.file as any).filename}`;
    }
  }

  return { id: document.id, url: fileUrl, fileSize: buffer.length };
}

/**
 * Sanitize filename for use in file system.
 */
export function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9\s-_]/g, '')
    .replace(/\s+/g, '_')
    .substring(0, 100);
}
