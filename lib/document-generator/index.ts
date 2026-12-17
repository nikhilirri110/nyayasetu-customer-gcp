/**
 * Document Generator Module
 *
 * Dynamic, skill-based legal document generation system.
 * Generates ANY legal document type with proper formatting using AI-driven
 * structured output conversion and the docx npm package.
 *
 * Supports both Gemini (fast) and Claude (superior legal reasoning) providers.
 */

import type PocketBase from 'pocketbase';
import { convertToStructuredDocument } from './structure-converter';
import { generateWordDocument } from './assembler';
import { uploadToPocketBase, sanitizeFilename } from './storage';

// Re-export types for external use
export type { DocumentStructure, DocumentSection } from './types';
export { DocumentStructureSchema, DocumentSectionSchema } from './types';
export { LEGAL_DOCUMENT_SKILL } from './legal-document-skill';
export { generateWordDocument } from './assembler';
export { convertToStructuredDocument } from './structure-converter';

/**
 * Document generation result with file attachment metadata for UI.
 */
export interface DocumentGenerationResult {
  success: boolean;
  documentId?: string;
  documentUrl?: string;
  documentTitle?: string;
  error?: string;
  fileAttachment?: {
    name: string;
    contentType: string;
    url: string;
    size: number;
  };
}

/**
 * Main function to generate a professional legal document from draft text.
 *
 * This is the backward-compatible entry point. It:
 * 1. Converts draft text to structured format using AI (Gemini or Claude)
 * 2. Generates a professionally formatted Word document
 * 3. Uploads to PocketBase
 *
 * @param pb - PocketBase instance
 * @param draft - Draft text or markdown to convert
 * @param caseId - Case ID for file association
 * @param uploadedBy - User ID who generated the document
 * @param customFilename - Optional custom filename (without .docx extension)
 * @param provider - AI provider for structure conversion ('gemini' | 'claude')
 */
export async function generateLegalDocument(
  pb: PocketBase,
  draft: string,
  caseId: string,
  uploadedBy: string,
  customFilename?: string,
  provider: 'gemini' | 'claude' = 'gemini',
  parentId: string = ''
): Promise<DocumentGenerationResult> {
  try {
    // Step 1: Convert draft to structured format using AI
    console.log(`Converting draft to structured document format (${provider})...`);
    const structure = await convertToStructuredDocument(draft, provider);

    // Normalize: ensure documentTitle is always populated
    if (!structure.documentTitle || structure.documentTitle.trim() === '') {
      const titleSection = structure.sections.find(s => s.type === 'title' && s.content);
      if (titleSection) {
        structure.documentTitle = titleSection.content!;
      } else {
        structure.documentTitle = structure.metadata?.documentType || 'Legal Document';
      }
    }

    // Step 2: Generate Word document
    console.log('Generating Word document with legal formatting...');
    const buffer = await generateWordDocument(structure);

    // Step 3: Create filename
    const timestamp = new Date().toISOString().split('T')[0];
    const sanitizedTitle = sanitizeFilename(structure.documentTitle);
    const filename = customFilename
      ? `${sanitizeFilename(customFilename)}.docx`
      : `${sanitizedTitle}_${timestamp}.docx`;

    // Step 4: Upload to PocketBase
    console.log('Uploading document to PocketBase...');
    const { id, url, fileSize } = await uploadToPocketBase(pb, buffer, filename, caseId, uploadedBy, parentId);

    console.log('Document generated successfully:', { id, url, title: structure.documentTitle });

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
    console.error('Error generating document:', error);
    return {
      success: false,
      error: error?.message || 'Failed to generate document',
    };
  }
}
