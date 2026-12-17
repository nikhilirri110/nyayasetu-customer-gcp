/**
 * Live document text extraction for the worker.
 *
 * Ported from the app's lib/extract-document-text.ts. The vault stores the raw
 * file blob but does NOT store extracted text for ordinary user uploads
 * (content/summary are empty), so the agent must download the file and extract
 * its text on demand to actually read a document. Supports PDF (unpdf), DOCX/DOC
 * (mammoth), and plain-text formats. No OCR — scanned/image-only PDFs and images
 * yield no text, which callers must surface explicitly rather than treating as
 * "the document is empty."
 */
import mammoth from 'mammoth';

export interface ExtractResult {
  text: string;
  status: 'success' | 'unsupported' | 'error';
  error?: string;
}

/** Extract text from a file buffer based on its name/MIME type. Never throws. */
export async function extractTextFromBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  fileType: string,
): Promise<ExtractResult> {
  const lowerName = fileName.toLowerCase();
  const lowerType = (fileType || '').toLowerCase();
  const nodeBuffer = Buffer.from(buffer);

  // PDF — unpdf (pure JS, no worker threads needed in Node)
  if (lowerName.endsWith('.pdf') || lowerType.includes('pdf')) {
    try {
      const { extractText } = await import('unpdf');
      // unpdf (pdf.js) DETACHES the ArrayBuffer it's given (it transfers the
      // underlying memory), which would leave the caller's `buffer` unusable —
      // breaking the scanned-PDF OCR fallback that re-reads the SAME buffer with
      // vision. Hand pdf.js a private copy so the caller's buffer survives intact.
      const uint8 = new Uint8Array(buffer.slice(0));
      const result = await extractText(uint8);
      const text = Array.isArray(result.text) ? result.text.join('\n\n') : String(result.text || '');
      return { text, status: 'success' };
    } catch (err) {
      return { text: '', status: 'error', error: `PDF parse failed: ${(err as Error).message}` };
    }
  }

  // DOCX / DOC (Office Open XML)
  if (
    lowerName.endsWith('.docx') ||
    lowerName.endsWith('.doc') ||
    lowerType.includes('wordprocessingml') ||
    lowerType.includes('officedocument') ||
    lowerType.includes('msword')
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer: nodeBuffer });
      return { text: result.value || '', status: 'success' };
    } catch (err) {
      return { text: '', status: 'error', error: `DOCX parse failed: ${(err as Error).message}` };
    }
  }

  // Plain-text variants
  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.json') ||
    lowerName.endsWith('.xml') ||
    lowerName.endsWith('.log') ||
    lowerName.endsWith('.html') ||
    lowerType.includes('text/')
  ) {
    try {
      return { text: new TextDecoder('utf-8').decode(buffer), status: 'success' };
    } catch (err) {
      return { text: '', status: 'error', error: `Text decode failed: ${(err as Error).message}` };
    }
  }

  return { text: '', status: 'unsupported', error: `Unsupported file type: ${fileType || 'unknown'}` };
}

/** True if the buffer's first bytes look like decodable text (not binary). */
export function looksLikeText(buffer: ArrayBuffer): boolean {
  try {
    const sample = new TextDecoder('utf-8', { fatal: false }).decode(buffer.slice(0, 200));
    return sample.length > 0 && /[\x20-\x7E]/.test(sample);
  } catch {
    return false;
  }
}
