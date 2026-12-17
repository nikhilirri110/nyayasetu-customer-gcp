/**
 * Reading and rewriting .docx containers.
 *
 * A .docx is a ZIP. In a large one nearly all the bytes are `word/media/` — the
 * text in `word/document.xml` is typically a few hundred KB even for a 50MB file.
 * So an edit should touch exactly one entry and copy every other entry through
 * untouched: that is what preserves styles, numbering, headers/footers, footnotes,
 * comments, embedded images and section properties, and what keeps memory and time
 * proportional to the document's TEXT rather than its size.
 *
 * JSZip keeps each entry's already-compressed bytes and reuses them at generate
 * time when the entry was not modified and the compression method matches, so
 * loading with `DEFLATE` and regenerating with `DEFLATE` copies media through
 * without a decompress/recompress cycle.
 */
import JSZip from 'jszip';

/** The part holding the document body — the only entry an edit rewrites. */
export const DOCUMENT_PART = 'word/document.xml';

export interface DocxContainer {
  zip: JSZip;
  /** `word/document.xml` as text. */
  documentXml: string;
}

/** True when the buffer looks like a ZIP — the cheap guard before parsing. */
export function looksLikeZip(buffer: Uint8Array): boolean {
  // Local file header signature "PK\x03\x04"; an empty archive uses "PK\x05\x06".
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06)
  );
}

/**
 * Open a .docx and read its document part. Throws a message meant to be shown to
 * the agent (and through it, the user) rather than a raw library error.
 */
export async function openDocx(buffer: Uint8Array): Promise<DocxContainer> {
  if (!looksLikeZip(buffer)) {
    throw new Error('this file is not a .docx (it is not a ZIP container) — a .doc or RTF file must be converted to .docx first');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (err) {
    throw new Error(`could not open the .docx container: ${(err as Error).message}`);
  }

  const part = zip.file(DOCUMENT_PART);
  if (!part) {
    throw new Error(`the .docx has no ${DOCUMENT_PART} — it may be a different Office format (.dotx template, .odt) renamed to .docx`);
  }

  return { zip, documentXml: await part.async('string') };
}

/**
 * Write a modified document part back into the container and serialize it.
 * Every other entry — including all of `word/media/` — is carried through as-is.
 */
// The ArrayBuffer type argument is explicit because @types/node 26 widened a bare
// Uint8Array to Uint8Array<ArrayBufferLike>, which is not a valid BlobPart — the
// callers that wrap this in a File would otherwise stop typechecking.
export async function writeDocx(
  container: DocxContainer,
  documentXml: string,
): Promise<Uint8Array<ArrayBuffer>> {
  container.zip.file(DOCUMENT_PART, documentXml);
  const bytes = await container.zip.generateAsync({
    type: 'uint8array',
    // Word will not open a stored-uncompressed .docx reliably; DEFLATE also matches
    // how the entries were loaded, which is what lets untouched entries pass through
    // without being recompressed.
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  // JSZip allocates a plain ArrayBuffer here. Its declared ArrayBufferLike also
  // admits SharedArrayBuffer, which it never returns, so narrowing is safe.
  return bytes as Uint8Array<ArrayBuffer>;
}

/** Names of every entry in the container — useful for reporting what was preserved. */
export function entryNames(zip: JSZip): string[] {
  const names: string[] = [];
  zip.forEach((path) => names.push(path));
  return names.sort();
}

/**
 * Total bytes held under `word/media/`. Reported so it's visible that a large file's
 * size lives in its media, none of which enters the model's context.
 */
export async function mediaBytes(zip: JSZip): Promise<number> {
  let total = 0;
  const files: JSZip.JSZipObject[] = [];
  zip.forEach((path, file) => {
    if (path.startsWith('word/media/') && !file.dir) files.push(file);
  });
  for (const file of files) {
    const data = await file.async('uint8array');
    total += data.byteLength;
  }
  return total;
}
