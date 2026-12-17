/**
 * Document Modification Pipeline
 *
 * Enables iterative document editing: fetch existing DOCX → extract text →
 * modify via AI → regenerate through DOCX builders → upload as new version.
 *
 * Design: Re-generation, not XML editing. Uses mammoth for extraction and
 * the existing assembler pipeline for output. Works in serverless.
 */

import mammoth from 'mammoth';
import type PocketBase from 'pocketbase';
import { convertToStructuredDocument } from './structure-converter';
import { generateWordDocument } from './assembler';
import { uploadToPocketBase, sanitizeFilename } from './storage';
import type { DocumentGenerationResult } from './index';

const pocketbaseUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';

/**
 * Fetch a document from PocketBase and extract its text content.
 */
export async function fetchAndExtractDocument(
  pb: PocketBase,
  documentId: string
): Promise<{ text: string; name: string; caseId: string; parent: string }> {
  const doc = await pb.collection('documents').getOne(documentId);

  const fileName =
    typeof doc.file === 'string'
      ? doc.file
      : (doc.file as any)?.filename || (doc.file as any)?.name || '';

  if (!fileName) {
    throw new Error('No file attached to this document record.');
  }

  const fileUrl = `${pocketbaseUrl}/api/files/documents/${documentId}/${fileName}`;
  const response = await fetch(fileUrl);

  if (!response.ok) {
    throw new Error(`Failed to download document (HTTP ${response.status}).`);
  }

  const buffer = await response.arrayBuffer();
  const lowerName = fileName.toLowerCase();

  let text = '';
  if (lowerName.endsWith('.docx') || (doc.fileType || '').includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    text = result.value;
  } else if (lowerName.endsWith('.pdf') || (doc.fileType || '').includes('pdf')) {
    const pdfParse = (await import('pdf-parse')).default;
    const data = await pdfParse(Buffer.from(buffer));
    text = data.text;
  } else if (lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
    text = new TextDecoder('utf-8').decode(buffer);
  } else {
    throw new Error(`Cannot extract text from file type: ${doc.fileType || fileName}`);
  }

  return { text, name: doc.name || fileName, caseId: doc.caseId, parent: (doc.parent as string) || '' };
}

/**
 * Modify an existing document: fetch → extract → AI modify → regenerate → upload.
 *
 * The AI receives the original document text plus modification instructions,
 * then produces a new structured document that gets converted to DOCX.
 */
export async function modifyDocument(
  pb: PocketBase,
  documentId: string,
  instructions: string,
  caseId: string,
  userId: string,
  customFilename?: string,
  provider: 'gemini' | 'claude' = 'gemini'
): Promise<DocumentGenerationResult> {
  try {
    // Step 1: Fetch and extract original document
    console.log('Fetching and extracting original document...');
    const { text: originalText, name: originalName, parent: originalParent } = await fetchAndExtractDocument(pb, documentId);

    if (!originalText || originalText.trim().length === 0) {
      return {
        success: false,
        error: 'Could not extract text from the original document. The document may be empty or in an unsupported format.',
      };
    }

    // Step 2: Build modification prompt — original text + instructions
    const modificationDraft = `ORIGINAL DOCUMENT:\n\n${originalText}\n\n---\n\nMODIFICATION INSTRUCTIONS:\n${instructions}\n\n---\n\nPlease apply the modification instructions to the original document. Output the COMPLETE modified document (not just the changes). Maintain the same document type, structure, and formatting as the original.`;

    // Step 3: Convert modified draft to structured format
    console.log('Applying modifications via AI...');
    const structure = await convertToStructuredDocument(modificationDraft, provider);

    // Normalize title
    if (!structure.documentTitle || structure.documentTitle.trim() === '') {
      const titleSection = structure.sections.find(s => s.type === 'title' && s.content);
      structure.documentTitle = titleSection?.content || originalName.replace(/\.docx$/i, '') || 'Modified Document';
    }

    // Step 4: Generate Word document
    console.log('Generating modified Word document...');
    const buffer = await generateWordDocument(structure);

    // Step 5: Create filename
    const timestamp = new Date().toISOString().split('T')[0];
    const sanitizedTitle = sanitizeFilename(structure.documentTitle);
    const filename = customFilename
      ? `${sanitizeFilename(customFilename)}.docx`
      : `${sanitizedTitle}_modified_${timestamp}.docx`;

    // Step 6: Upload to PocketBase
    console.log('Uploading modified document...');
    // Place the modified copy in the same vault folder as the original.
    const { id, url, fileSize } = await uploadToPocketBase(pb, buffer, filename, caseId, userId, originalParent);

    return {
      success: true,
      documentId: id,
      documentUrl: url,
      documentTitle: structure.documentTitle,
      fileAttachment: {
        name: filename,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        url,
        size: fileSize,
      },
    };
  } catch (error: any) {
    console.error('Error modifying document:', error);
    return {
      success: false,
      error: error?.message || 'Failed to modify document',
    };
  }
}
