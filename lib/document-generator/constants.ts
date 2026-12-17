import { convertInchesToTwip } from 'docx';

// ============================================================================
// LEGAL DOCUMENT FORMATTING CONSTANTS
// Based on court filing requirements and legal document standards
// ============================================================================

// Font Configuration
// Century Schoolbook is the preferred legal font, with Times New Roman as fallback
export const LEGAL_FONT = 'Century Schoolbook';
export const LEGAL_FONT_FALLBACK = 'Times New Roman';
export const LEGAL_FONT_SIZE = 24; // 12pt in half-points (docx uses half-points)
export const LEGAL_TITLE_SIZE = 28; // 14pt for document title
export const LEGAL_HEADING1_SIZE = 24; // 12pt for major headings (same as body, but bold/caps)
export const LEGAL_HEADING2_SIZE = 24; // 12pt for subheadings
export const LEGAL_SMALL_SIZE = 20; // 10pt for headers/footers

// Color - BLACK ONLY for legal documents
export const LEGAL_COLOR = '000000';

// Line Spacing (in twips: 1 line = 240 twips)
export const DOUBLE_SPACING = 480;  // Double-spacing (2.0) for main body text
export const SINGLE_SPACING = 240;  // Single-spacing (1.0) for block quotes, footnotes
export const ONE_HALF_SPACING = 360; // 1.5 spacing for some jurisdictions

// Margins (in twips: 1 inch = 1440 twips)
export const MARGIN_TOP = 1440;    // 1 inch
export const MARGIN_BOTTOM = 1440; // 1 inch
export const MARGIN_RIGHT = 1440;  // 1 inch
export const MARGIN_LEFT = 1800;   // 1.25 inch (extra for binding)

// Indentation
export const FIRST_LINE_INDENT = convertInchesToTwip(0.5); // 0.5" for paragraphs
export const BLOCK_QUOTE_INDENT = convertInchesToTwip(0.5); // 0.5" from both sides

// Spacing between paragraphs (no extra space in double-spaced docs)
export const PARAGRAPH_SPACING_BEFORE = 0;
export const PARAGRAPH_SPACING_AFTER = 0;

// Page Sizes (in DXA units: 1440 DXA = 1 inch)
// CRITICAL: docx-js defaults to A4. Always set page size explicitly.
export const PAGE_WIDTH_LETTER = 12240;   // 8.5 inches
export const PAGE_HEIGHT_LETTER = 15840;  // 11 inches
export const PAGE_WIDTH_A4 = 11906;
export const PAGE_HEIGHT_A4 = 16838;

// Content width = page width minus left and right margins
export const CONTENT_WIDTH_LETTER = 9000; // 12240 - 1800 (left) - 1440 (right)
export const CONTENT_WIDTH_A4 = 8466;     // 11906 - 1800 - 1440

// Default cell margins for tables (in DXA)
export const DEFAULT_CELL_MARGINS = { top: 80, bottom: 80, left: 120, right: 120 };
