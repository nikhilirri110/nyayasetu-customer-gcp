/**
 * File types acceptable for the assistant chat.
 *
 * Natively supported by AI providers (sent as-is):
 * - Image inputs: PNG, JPEG, GIF, WebP
 * - PDF: sent as file part
 *
 * Converted to text on the backend before sending to the model:
 * - DOCX: extracted via mammoth, injected as text part
 */

/** MIME types accepted by the assistant (includes types converted server-side). */
export const ACCEPTABLE_FILE_MIME_TYPES: readonly string[] = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
] as const;

/** Extensions for display and validation. */
export const ACCEPTABLE_FILE_EXTENSIONS: readonly string[] = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.docx',
  '.doc',
];

/**
 * HTML `accept` attribute value for file inputs.
 * Use with <input type="file" accept={ACCEPTABLE_FILE_ACCEPT} />.
 */
export const ACCEPTABLE_FILE_ACCEPT =
  '.pdf,.docx,.doc,image/png,image/jpeg,image/jpg,image/gif,image/webp';

/** Human-readable label for toasts/UI. */
export const ACCEPTABLE_FILE_TYPES_LABEL = 'PDF, Word documents, and images (PNG, JPEG, GIF, WebP)';

/** MIME types that need server-side text extraction (not natively supported by AI providers). */
export const TEXT_EXTRACTION_MIME_TYPES: readonly string[] = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
] as const;

const acceptableSet = new Set<string>(
  ACCEPTABLE_FILE_MIME_TYPES.map((t) => t.toLowerCase())
);

/**
 * Returns whether a file is an acceptable type for the OpenAI provider.
 */
export function isAcceptableFileType(file: File | { type?: string }): boolean {
  const mime = (file.type || '').toLowerCase().split(';')[0].trim();
  if (!mime) return false;
  if (acceptableSet.has(mime)) return true;
  // image/jpg is often reported as image/jpeg
  if (mime === 'image/jpeg') return true;
  return false;
}

/**
 * Filter files to only those acceptable for the AI SDK (OpenAI).
 * Returns { accepted, rejected }.
 */
export function filterAcceptableFiles(files: File[]): {
  accepted: File[];
  rejected: File[];
} {
  const accepted: File[] = [];
  const rejected: File[] = [];
  for (const file of files) {
    if (isAcceptableFileType(file)) accepted.push(file);
    else rejected.push(file);
  }
  return { accepted, rejected };
}

/**
 * Check if a MIME type (e.g. from vault fileType) is acceptable.
 */
export function isAcceptableMimeType(mimeType: string): boolean {
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (!mime) return false;
  return acceptableSet.has(mime) || mime === 'image/jpeg';
}

/** Extension to MIME for inferring type from filename (e.g. vault files with missing fileType). */
const EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
};

/**
 * Infer acceptable MIME type from filename. Returns the MIME type or null if not acceptable.
 */
export function inferMimeFromFilename(filename: string): string | null {
  const name = (filename || '').toLowerCase();
  for (const [ext, mime] of Object.entries(EXT_TO_MIME)) {
    if (name.endsWith(ext)) return mime;
  }
  return null;
}

const extractionSet = new Set<string>(
  TEXT_EXTRACTION_MIME_TYPES.map((t) => t.toLowerCase())
);

/**
 * Returns true if the MIME type requires server-side text extraction
 * (i.e., cannot be sent directly to the AI model as a file part).
 */
export function needsTextExtraction(mimeType: string): boolean {
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  return extractionSet.has(mime);
}

/**
 * Check if a MIME type or filename indicates a DOCX/DOC file.
 */
export function isDocxMime(mimeType: string, filename?: string): boolean {
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (
    extractionSet.has(mime) ||
    ['doc', 'docx', 'docm'].includes(mime) ||
    mime.includes('wordprocessingml') ||
    mime.includes('msword') ||
    mime.includes('ms-word.document.macroenabled')
  ) {
    return true;
  }
  if (filename) {
    const name = filename.toLowerCase();
    return name.endsWith('.docx') || name.endsWith('.doc') || name.endsWith('.docm');
  }
  return false;
}
