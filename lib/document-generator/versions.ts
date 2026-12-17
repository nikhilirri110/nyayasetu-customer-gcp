/**
 * Document Version Management
 *
 * Tracks document versions by querying the documents collection.
 * Each modification creates a new document record linked to the same case,
 * enabling version history via creation timestamps and naming conventions.
 *
 * For text-level comparison, extracts text from two documents and produces
 * a simple diff summary.
 */

import mammoth from 'mammoth';
import type PocketBase from 'pocketbase';

const pocketbaseUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';

/**
 * List all versions/revisions of documents matching a name pattern in a case.
 * Searches by document name similarity to find related versions.
 */
export async function listDocumentVersions(
  pb: PocketBase,
  documentId: string
): Promise<{
  status: string;
  originalDocument?: any;
  versions?: any[];
  message?: string;
}> {
  try {
    // Get the original document to find its name
    const original = await pb.collection('documents').getOne(documentId);
    const baseName = original.name
      ?.replace(/\.docx$/i, '')
      ?.replace(/_modified_\d{4}-\d{2}-\d{2}$/i, '')
      ?.replace(/_\d{4}-\d{2}-\d{2}$/i, '')
      || '';

    if (!baseName || !original.caseId) {
      return {
        status: 'error',
        message: 'Could not determine document name or case.',
      };
    }

    // Search for all documents in the same case with similar names
    const escaped = baseName.replace(/"/g, '\\"');
    const filter = `caseId="${original.caseId}" && name~"${escaped}"`;

    const results = await pb.collection('documents').getList(1, 20, {
      filter,
      sort: '-created',
    });

    return {
      status: 'success',
      originalDocument: {
        id: original.id,
        name: original.name,
        created: original.created,
      },
      versions: results.items.map((doc: any, idx: number) => ({
        id: doc.id,
        name: doc.name,
        version: results.items.length - idx,
        created: doc.created,
        fileSize: doc.fileSize,
      })),
    };
  } catch (error: any) {
    return {
      status: 'error',
      message: `Failed to list versions: ${error?.message ?? String(error)}`,
    };
  }
}

/**
 * Compare two documents by extracting their text and producing a diff summary.
 */
export async function compareDocuments(
  pb: PocketBase,
  documentId1: string,
  documentId2: string
): Promise<{
  status: string;
  comparison?: {
    doc1: { id: string; name: string; wordCount: number };
    doc2: { id: string; name: string; wordCount: number };
    summary: string;
    addedSections: string[];
    removedSections: string[];
  };
  message?: string;
}> {
  try {
    // Fetch both documents
    const [doc1, doc2] = await Promise.all([
      pb.collection('documents').getOne(documentId1),
      pb.collection('documents').getOne(documentId2),
    ]);

    // Extract text from both
    const [text1, text2] = await Promise.all([
      extractDocumentText(doc1),
      extractDocumentText(doc2),
    ]);

    const words1 = text1.split(/\s+/).filter(Boolean);
    const words2 = text2.split(/\s+/).filter(Boolean);

    // Simple section-level comparison
    const sections1 = extractSectionHeadings(text1);
    const sections2 = extractSectionHeadings(text2);

    const addedSections = sections2.filter(s => !sections1.includes(s));
    const removedSections = sections1.filter(s => !sections2.includes(s));

    const wordDiff = words2.length - words1.length;
    const wordDiffStr = wordDiff > 0 ? `+${wordDiff}` : `${wordDiff}`;

    const summary = [
      `Document 1: "${doc1.name}" (${words1.length} words)`,
      `Document 2: "${doc2.name}" (${words2.length} words)`,
      `Word count change: ${wordDiffStr} words`,
      addedSections.length > 0 ? `Added sections: ${addedSections.join(', ')}` : null,
      removedSections.length > 0 ? `Removed sections: ${removedSections.join(', ')}` : null,
    ].filter(Boolean).join('\n');

    return {
      status: 'success',
      comparison: {
        doc1: { id: documentId1, name: doc1.name, wordCount: words1.length },
        doc2: { id: documentId2, name: doc2.name, wordCount: words2.length },
        summary,
        addedSections,
        removedSections,
      },
    };
  } catch (error: any) {
    return {
      status: 'error',
      message: `Failed to compare documents: ${error?.message ?? String(error)}`,
    };
  }
}

/** Extract text from a PocketBase document record. */
async function extractDocumentText(doc: any): Promise<string> {
  const fileName =
    typeof doc.file === 'string'
      ? doc.file
      : doc.file?.filename || doc.file?.name || '';

  if (!fileName) throw new Error(`No file attached to document ${doc.id}`);

  const fileUrl = `${pocketbaseUrl}/api/files/documents/${doc.id}/${fileName}`;
  const response = await fetch(fileUrl);
  if (!response.ok) throw new Error(`Failed to download document ${doc.id}`);

  const buffer = await response.arrayBuffer();

  if (fileName.toLowerCase().endsWith('.docx')) {
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    return result.value;
  } else if (fileName.toLowerCase().endsWith('.pdf')) {
    const pdfParse = (await import('pdf-parse')).default;
    const data = await pdfParse(Buffer.from(buffer));
    return data.text;
  } else {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

/** Extract section headings from document text (lines that look like headings). */
function extractSectionHeadings(text: string): string[] {
  const lines = text.split('\n');
  const headings: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    // Detect all-caps lines (likely headings) or lines starting with Roman numerals/numbers
    if (
      (trimmed.length > 3 && trimmed.length < 100 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed)) ||
      /^(I{1,3}|IV|V|VI{0,3}|IX|X)\.\s/.test(trimmed) ||
      /^\d+\.\s+[A-Z]/.test(trimmed)
    ) {
      headings.push(trimmed);
    }
  }

  return headings;
}
