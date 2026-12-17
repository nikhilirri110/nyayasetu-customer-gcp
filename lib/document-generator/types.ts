import { z } from 'zod';

// ============================================================================
// Document Section Schema
// Supports any legal document type dynamically via section composition
// ============================================================================

export const DocumentSectionSchema = z.object({
  type: z.enum([
    // Core types (existing)
    'title', 'heading', 'subheading', 'paragraph', 'blockQuote',
    'bulletList', 'numberedList', 'table', 'signature', 'date',
    'footer', 'pageBreak', 'blankLine', 'caseCaption',
    // New legal-specific types
    'exhibit',              // "EXHIBIT A" header with exhibit marking
    'affidavit',            // Jurat/notary block
    'declaration',          // Declaration under penalty of perjury
    'certificateOfService', // Standard certificate of service
    'tableOfAuthorities',   // Case citations table
    'verificationBlock',    // Verification statement under oath
    'recitals',             // Contract recitals ("WHEREAS" clauses)
    'definitionList',       // Contract definitions section
    'clauseSection',        // Contract clause with clause number
    'scheduleHeader',       // Contract schedule/appendix header
    'lineNumbers',          // Court filing line numbering indicator
    'captionBlock',         // Enhanced caption with full party listing
    // Extended types (from Anthropic DOCX Skill integration)
    'image',                // Image insertion with dimensions and alt text
    'hyperlink',            // External URL or internal bookmark link
    'footnote',             // Footnote reference with content
    'tableOfContents',      // Automatic table of contents
    'columnBreak',          // Force column break in multi-column layout
  ]),
  content: z.string().optional(),
  items: z.array(z.string()).optional(),
  tableData: z.object({
    headers: z.array(z.string()).optional(),
    rows: z.array(z.array(z.string())).optional(),
  }).optional(),
  signatureBlock: z.object({
    title: z.string().optional(),
    name: z.string().optional(),
    organization: z.string().optional(),
    barNumber: z.string().optional(),
    address: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().optional(),
    additionalLines: z.array(z.string()).optional(),
  }).optional(),
  caseCaption: z.object({
    courtName: z.string().optional(),
    plaintiff: z.string().optional(),
    defendant: z.string().optional(),
    caseNumber: z.string().optional(),
    documentType: z.string().optional(),
  }).optional(),
  // New: exhibit metadata
  exhibitData: z.object({
    label: z.string().describe('Exhibit label, e.g. "A", "B", "1"'),
    title: z.string().optional().describe('Exhibit title/description'),
  }).optional(),
  // New: declaration/affidavit metadata
  declarationData: z.object({
    declarantName: z.string(),
    jurisdiction: z.string().optional(),
    county: z.string().optional(),
    date: z.string().optional(),
  }).optional(),
  // New: certificate of service metadata
  serviceData: z.object({
    date: z.string().optional(),
    method: z.string().optional().describe('e.g., "electronic filing", "first-class mail"'),
    servedParties: z.array(z.string()).optional(),
  }).optional(),
  // New: clause section metadata
  clauseData: z.object({
    clauseNumber: z.string().optional().describe('e.g., "1.1", "2.3(a)"'),
    clauseTitle: z.string().optional(),
  }).optional(),
  // New: table of authorities data
  authoritiesData: z.object({
    entries: z.array(z.object({
      citation: z.string(),
      pages: z.string().optional(),
    })).optional(),
  }).optional(),
  // Image data (from Anthropic DOCX Skill)
  imageData: z.object({
    data: z.string().describe('Base64-encoded image data or file path'),
    type: z.enum(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg']).describe('Image format'),
    width: z.number().describe('Width in pixels'),
    height: z.number().describe('Height in pixels'),
    altText: z.string().optional().describe('Alt text description'),
  }).optional(),
  // Hyperlink data (from Anthropic DOCX Skill)
  hyperlinkData: z.object({
    text: z.string().describe('Display text for the link'),
    url: z.string().optional().describe('External URL (for external links)'),
    anchor: z.string().optional().describe('Bookmark ID (for internal links)'),
  }).optional(),
  // Footnote data (from Anthropic DOCX Skill)
  footnoteData: z.object({
    id: z.number().describe('Unique footnote ID'),
    content: z.string().describe('Footnote text content'),
  }).optional(),
  // Table of contents data (from Anthropic DOCX Skill)
  tocData: z.object({
    headingRange: z.string().optional().describe('Heading level range, e.g. "1-3"'),
  }).optional(),
  style: z.object({
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    alignment: z.enum(['left', 'center', 'right', 'justify']).optional(),
    allCaps: z.boolean().optional(),
    singleSpaced: z.boolean().optional(),
  }).optional(),
});

export const DocumentStructureSchema = z.object({
  documentTitle: z.string(),
  documentSubtitle: z.string().optional(),
  sections: z.array(DocumentSectionSchema),
  pageSize: z.object({
    width: z.number().optional().describe('Page width in DXA (1440 = 1 inch). Default: 12240 (US Letter)'),
    height: z.number().optional().describe('Page height in DXA. Default: 15840 (US Letter)'),
    orientation: z.enum(['portrait', 'landscape']).optional().describe('Page orientation. Default: portrait'),
  }).optional(),
  metadata: z.object({
    isCourtFiling: z.boolean().describe('True ONLY for documents filed with a court (motions, briefs, complaints, petitions, court orders). False for letters, memos, contracts, agreements, reports, etc.'),
    documentType: z.string().optional(),
    jurisdiction: z.string().optional(),
    courtName: z.string().optional(),
    dateGenerated: z.string().optional(),
    caseNumber: z.string().optional(),
    docketNumber: z.string().optional(),
    parties: z.array(z.string()).optional(),
    plaintiff: z.string().optional(),
    defendant: z.string().optional(),
  }).optional(),
});

export type DocumentStructure = z.infer<typeof DocumentStructureSchema>;
export type DocumentSection = z.infer<typeof DocumentSectionSchema>;
