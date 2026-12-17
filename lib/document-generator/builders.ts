import {
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  BorderStyle,
  TableCell,
  TableRow,
  Table,
  WidthType,
  IRunPropertiesOptions,
  LineRuleType,
  convertInchesToTwip,
  ImageRun,
  ExternalHyperlink,
  InternalHyperlink,
  Bookmark,
  FootnoteReferenceRun,
  TableOfContents,
  TabStopType,
  TabStopPosition,
  SectionType,
} from 'docx';
import type { DocumentSection } from './types';
import {
  LEGAL_FONT,
  LEGAL_FONT_SIZE,
  LEGAL_TITLE_SIZE,
  LEGAL_HEADING1_SIZE,
  LEGAL_HEADING2_SIZE,
  LEGAL_COLOR,
  DOUBLE_SPACING,
  SINGLE_SPACING,
  FIRST_LINE_INDENT,
  BLOCK_QUOTE_INDENT,
  PARAGRAPH_SPACING_BEFORE,
  PARAGRAPH_SPACING_AFTER,
  CONTENT_WIDTH_LETTER,
  DEFAULT_CELL_MARGINS,
} from './constants';

// ============================================================================
// Text Utilities
// ============================================================================

/**
 * Clean text content - remove excessive newlines and clean up whitespace.
 * Critical for legal documents: no random line breaks within paragraphs.
 */
export function cleanTextContent(text: string): string {
  if (!text) return '';
  return text
    .replace(/\n{2,}/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/##/g, '')
    .replace(/\*/g, '')
    .trim();
}

/**
 * Convert alignment string to docx AlignmentType.
 */
export function getAlignment(align?: string): typeof AlignmentType[keyof typeof AlignmentType] {
  switch (align) {
    case 'center': return AlignmentType.CENTER;
    case 'right': return AlignmentType.RIGHT;
    case 'justify': return AlignmentType.JUSTIFIED;
    case 'left':
    default: return AlignmentType.LEFT;
  }
}

/**
 * Create styled text run with legal formatting.
 */
export function createTextRun(
  text: string,
  options?: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    allCaps?: boolean;
    size?: number;
    smallCaps?: boolean;
  }
): TextRun {
  const cleanText = cleanTextContent(text);
  const runOptions: IRunPropertiesOptions & { text: string } = {
    text: options?.allCaps ? cleanText.toUpperCase() : cleanText,
    bold: options?.bold,
    italics: options?.italic,
    underline: options?.underline ? {} : undefined,
    size: options?.size || LEGAL_FONT_SIZE,
    font: LEGAL_FONT,
    color: LEGAL_COLOR,
    smallCaps: options?.smallCaps,
  };
  return new TextRun(runOptions);
}

// ============================================================================
// Core Section Builders (existing)
// ============================================================================

/**
 * Create a paragraph with legal document styling.
 */
export function createParagraph(
  content: string,
  options?: {
    style?: DocumentSection['style'];
    heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel];
    spacingBefore?: number;
    spacingAfter?: number;
    lineSpacing?: number;
    fontSize?: number;
    keepNext?: boolean;
    firstLineIndent?: boolean;
    singleSpaced?: boolean;
  }
): Paragraph {
  const cleanContent = cleanTextContent(content);
  const isSingleSpaced = options?.singleSpaced || options?.style?.singleSpaced;

  return new Paragraph({
    children: [createTextRun(cleanContent, {
      bold: options?.style?.bold,
      italic: options?.style?.italic,
      underline: options?.style?.underline,
      allCaps: options?.style?.allCaps,
      size: options?.fontSize,
    })],
    alignment: getAlignment(options?.style?.alignment),
    spacing: {
      before: options?.spacingBefore ?? PARAGRAPH_SPACING_BEFORE,
      after: options?.spacingAfter ?? PARAGRAPH_SPACING_AFTER,
      line: isSingleSpaced ? SINGLE_SPACING : (options?.lineSpacing ?? DOUBLE_SPACING),
      lineRule: LineRuleType.AUTO,
    },
    heading: options?.heading,
    keepNext: options?.keepNext,
    keepLines: options?.keepNext,
    indent: options?.firstLineIndent !== false ? { firstLine: FIRST_LINE_INDENT } : undefined,
  });
}

/**
 * Create document title paragraph(s).
 */
export function createTitleParagraph(title: string, subtitle?: string): Paragraph[] {
  const paragraphs: Paragraph[] = [];

  paragraphs.push(new Paragraph({
    children: [new TextRun({
      text: cleanTextContent(title).toUpperCase(),
      bold: true,
      font: LEGAL_FONT,
      size: LEGAL_TITLE_SIZE,
      color: LEGAL_COLOR,
    })],
    alignment: AlignmentType.CENTER,
    spacing: {
      before: DOUBLE_SPACING,
      after: subtitle ? SINGLE_SPACING / 2 : DOUBLE_SPACING,
      line: SINGLE_SPACING,
    },
  }));

  if (subtitle) {
    paragraphs.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(subtitle),
        font: LEGAL_FONT,
        size: LEGAL_FONT_SIZE,
        color: LEGAL_COLOR,
        italics: true,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { after: DOUBLE_SPACING },
    }));
  }

  return paragraphs;
}

/**
 * Create heading paragraph.
 * Level 1: Bold, ALL CAPS, centered. Level 2: Bold, left-aligned.
 */
export function createHeadingParagraph(content: string, level: 1 | 2 = 1): Paragraph {
  const cleanContent = cleanTextContent(content);

  if (level === 1) {
    return new Paragraph({
      children: [new TextRun({
        text: cleanContent.toUpperCase(),
        bold: true,
        font: LEGAL_FONT,
        size: LEGAL_HEADING1_SIZE,
        color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING, line: SINGLE_SPACING },
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      keepLines: true,
    });
  } else {
    return new Paragraph({
      children: [new TextRun({
        text: cleanContent,
        bold: true,
        font: LEGAL_FONT,
        size: LEGAL_HEADING2_SIZE,
        color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.LEFT,
      spacing: { before: DOUBLE_SPACING, after: SINGLE_SPACING, line: SINGLE_SPACING },
      heading: HeadingLevel.HEADING_2,
      keepNext: true,
      keepLines: true,
    });
  }
}

/**
 * Create a case caption for court documents.
 */
export function createCaseCaption(caseCaption: {
  courtName?: string;
  plaintiff?: string;
  defendant?: string;
  caseNumber?: string;
  documentType?: string;
}): (Paragraph | Table)[] {
  const elements: (Paragraph | Table)[] = [];

  if (caseCaption.courtName) {
    elements.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(caseCaption.courtName).toUpperCase(),
        bold: true,
        font: LEGAL_FONT,
        size: LEGAL_FONT_SIZE,
        color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { after: DOUBLE_SPACING },
    }));
  }

  if (caseCaption.plaintiff || caseCaption.defendant) {
    const captionTable = new Table({
      rows: [
        new TableRow({
          children: [
            new TableCell({
              children: [
                new Paragraph({
                  children: [new TextRun({
                    text: cleanTextContent(caseCaption.plaintiff || 'PLAINTIFF'),
                    font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
                  })],
                  spacing: { after: SINGLE_SPACING / 2 },
                }),
                new Paragraph({
                  children: [new TextRun({
                    text: 'Plaintiff,', font: LEGAL_FONT, size: LEGAL_FONT_SIZE,
                    color: LEGAL_COLOR, italics: true,
                  })],
                  spacing: { after: SINGLE_SPACING },
                }),
                new Paragraph({
                  children: [new TextRun({
                    text: 'v.', font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
                  })],
                  alignment: AlignmentType.CENTER,
                  spacing: { after: SINGLE_SPACING },
                }),
                new Paragraph({
                  children: [new TextRun({
                    text: cleanTextContent(caseCaption.defendant || 'DEFENDANT'),
                    font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
                  })],
                  spacing: { after: SINGLE_SPACING / 2 },
                }),
                new Paragraph({
                  children: [new TextRun({
                    text: 'Defendant.', font: LEGAL_FONT, size: LEGAL_FONT_SIZE,
                    color: LEGAL_COLOR, italics: true,
                  })],
                }),
              ],
              width: { size: 50, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.SINGLE, size: 1, color: LEGAL_COLOR },
              },
            }),
            new TableCell({
              children: [
                new Paragraph({
                  children: [new TextRun({
                    text: `Case No. ${cleanTextContent(caseCaption.caseNumber || '___________')}`,
                    font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
                  })],
                  spacing: { after: DOUBLE_SPACING },
                }),
                ...(caseCaption.documentType ? [new Paragraph({
                  children: [new TextRun({
                    text: cleanTextContent(caseCaption.documentType).toUpperCase(),
                    bold: true, font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
                  })],
                })] : []),
              ],
              width: { size: 50, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.NONE },
                bottom: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
              verticalAlign: 'center' as any,
            }),
          ],
        }),
      ],
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE },
        bottom: { style: BorderStyle.NONE },
        left: { style: BorderStyle.NONE },
        right: { style: BorderStyle.NONE },
        insideHorizontal: { style: BorderStyle.NONE },
        insideVertical: { style: BorderStyle.NONE },
      },
    });

    elements.push(captionTable);
    elements.push(new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }));
  }

  return elements;
}

/**
 * Create block quote paragraph (single-spaced, indented).
 */
export function createBlockQuote(content: string): Paragraph {
  return new Paragraph({
    children: [createTextRun(content, { italic: true })],
    alignment: AlignmentType.LEFT,
    spacing: {
      before: SINGLE_SPACING,
      after: SINGLE_SPACING,
      line: SINGLE_SPACING,
      lineRule: LineRuleType.AUTO,
    },
    indent: { left: BLOCK_QUOTE_INDENT, right: BLOCK_QUOTE_INDENT },
  });
}

/**
 * Create bullet list paragraphs.
 */
export function createBulletList(items: string[]): Paragraph[] {
  return items.map(item => new Paragraph({
    children: [createTextRun(item)],
    bullet: { level: 0 },
    spacing: {
      before: 0, after: SINGLE_SPACING / 2,
      line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO,
    },
    indent: { left: convertInchesToTwip(0.5) },
  }));
}

/**
 * Create numbered list paragraphs.
 */
export function createNumberedList(items: string[]): Paragraph[] {
  return items.map((item, index) => new Paragraph({
    children: [createTextRun(`${index + 1}. ${item}`)],
    spacing: {
      before: 0, after: SINGLE_SPACING / 2,
      line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO,
    },
    indent: { left: convertInchesToTwip(0.5) },
  }));
}

/**
 * Create a table from data (black and white only).
 * CRITICAL per Anthropic DOCX Skill:
 * - Always use WidthType.DXA (never PERCENTAGE — breaks in Google Docs)
 * - Tables need dual widths: columnWidths on table AND width on each cell
 * - Table width = sum of columnWidths
 * - Always add cell margins
 */
export function createTable(tableData: { headers?: string[]; rows?: string[][] }): Table {
  const tableRows: TableRow[] = [];
  const columnCount = tableData.headers?.length || tableData.rows?.[0]?.length || 1;
  const tableWidth = CONTENT_WIDTH_LETTER;
  const columnWidth = Math.floor(tableWidth / columnCount);
  const columnWidths = Array(columnCount).fill(columnWidth);
  // Adjust last column to absorb rounding remainder
  columnWidths[columnCount - 1] = tableWidth - columnWidth * (columnCount - 1);

  const border = { style: BorderStyle.SINGLE, size: 1, color: LEGAL_COLOR };
  const borders = { top: border, bottom: border, left: border, right: border };

  if (tableData.headers && tableData.headers.length > 0) {
    tableRows.push(new TableRow({
      children: tableData.headers.map((header, i) => new TableCell({
        children: [new Paragraph({
          children: [new TextRun({
            text: cleanTextContent(header), bold: true,
            font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
          })],
          alignment: AlignmentType.CENTER,
          spacing: { before: 60, after: 60 },
        })],
        width: { size: columnWidths[i], type: WidthType.DXA },
        borders,
        margins: DEFAULT_CELL_MARGINS,
      })),
      tableHeader: true,
    }));
  }

  if (tableData.rows) {
    for (const row of tableData.rows) {
      tableRows.push(new TableRow({
        children: row.map((cell, i) => new TableCell({
          children: [new Paragraph({
            children: [new TextRun({
              text: cleanTextContent(cell),
              font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
            })],
            spacing: { before: 60, after: 60 },
          })],
          width: { size: columnWidths[i] || columnWidth, type: WidthType.DXA },
          borders,
          margins: DEFAULT_CELL_MARGINS,
        })),
      }));
    }
  }

  return new Table({
    rows: tableRows,
    width: { size: tableWidth, type: WidthType.DXA },
    columnWidths,
  });
}

/**
 * Create professional signature block using invisible table.
 */
export function createSignatureBlock(signatureData?: {
  title?: string;
  name?: string;
  organization?: string;
  barNumber?: string;
  address?: string;
  phone?: string;
  email?: string;
  additionalLines?: string[];
}, fallbackContent?: string): Table {
  const title = signatureData?.title || 'Respectfully submitted,';
  const name = signatureData?.name || fallbackContent || '[Name]';
  const organization = signatureData?.organization || '';
  const barNumber = signatureData?.barNumber || '';
  const address = signatureData?.address || '';
  const phone = signatureData?.phone || '';
  const email = signatureData?.email || '';
  const additionalLines = signatureData?.additionalLines || [];

  const signatureParagraphs: Paragraph[] = [
    new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(title), font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: '_'.repeat(40), font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 2, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(name), font: LEGAL_FONT, size: LEGAL_FONT_SIZE,
        color: LEGAL_COLOR, bold: true,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }),
  ];

  if (barNumber) {
    signatureParagraphs.push(new Paragraph({
      children: [new TextRun({
        text: `Bar No. ${cleanTextContent(barNumber)}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }));
  }
  if (organization) {
    signatureParagraphs.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(organization),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }));
  }
  if (address) {
    signatureParagraphs.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(address),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }));
  }
  if (phone) {
    signatureParagraphs.push(new Paragraph({
      children: [new TextRun({
        text: `Tel: ${cleanTextContent(phone)}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }));
  }
  if (email) {
    signatureParagraphs.push(new Paragraph({
      children: [new TextRun({
        text: `Email: ${cleanTextContent(email)}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }));
  }
  for (const line of additionalLines) {
    signatureParagraphs.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(line),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }));
  }

  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  return new Table({
    rows: [
      new TableRow({
        children: [
          new TableCell({
            children: [new Paragraph({ children: [] })],
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
          }),
          new TableCell({
            children: signatureParagraphs,
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
          }),
        ],
      }),
    ],
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: noBorder, bottom: noBorder, left: noBorder, right: noBorder,
      insideHorizontal: noBorder, insideVertical: noBorder,
    },
  });
}

/**
 * Create date paragraph.
 */
export function createDateParagraph(content?: string): Paragraph {
  const dateText = content || `Date: ${new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  })}`;

  return new Paragraph({
    children: [new TextRun({
      text: cleanTextContent(dateText),
      font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
    })],
    alignment: AlignmentType.LEFT,
    spacing: { before: SINGLE_SPACING, after: SINGLE_SPACING, line: SINGLE_SPACING },
  });
}

// ============================================================================
// New Legal Section Builders
// ============================================================================

/**
 * Create an exhibit header (e.g., "EXHIBIT A").
 */
export function createExhibitHeader(exhibitData: {
  label: string;
  title?: string;
}): Paragraph[] {
  const elements: Paragraph[] = [];

  elements.push(new Paragraph({
    children: [new TextRun({
      text: `EXHIBIT ${cleanTextContent(exhibitData.label).toUpperCase()}`,
      bold: true, font: LEGAL_FONT, size: LEGAL_TITLE_SIZE, color: LEGAL_COLOR,
    })],
    alignment: AlignmentType.CENTER,
    spacing: { before: DOUBLE_SPACING, after: SINGLE_SPACING, line: SINGLE_SPACING },
  }));

  if (exhibitData.title) {
    elements.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(exhibitData.title),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR, italics: true,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { after: DOUBLE_SPACING },
    }));
  }

  return elements;
}

/**
 * Create an affidavit jurat/notary block.
 */
export function createAffidavitBlock(declarationData?: {
  declarantName: string;
  jurisdiction?: string;
  county?: string;
  date?: string;
}): Paragraph[] {
  const name = declarationData?.declarantName || '[Affiant Name]';
  const state = declarationData?.jurisdiction || '[State]';
  const county = declarationData?.county || '[County]';
  const date = declarationData?.date || new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  return [
    new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }),
    new Paragraph({
      children: [new TextRun({
        text: `STATE OF ${cleanTextContent(state).toUpperCase()}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `COUNTY OF ${cleanTextContent(county).toUpperCase()}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `Subscribed and sworn to (or affirmed) before me on this ${date}, by ${cleanTextContent(name)}, proved to me on the basis of satisfactory evidence to be the person who appeared before me.`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING * 2, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { firstLine: FIRST_LINE_INDENT },
    }),
    new Paragraph({
      children: [new TextRun({
        text: '_'.repeat(40),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.RIGHT,
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: 'Notary Public',
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.RIGHT,
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: 'My commission expires: _______________',
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.RIGHT,
      spacing: { line: SINGLE_SPACING },
    }),
  ];
}

/**
 * Create a declaration under penalty of perjury.
 */
export function createDeclarationBlock(declarationData?: {
  declarantName: string;
  jurisdiction?: string;
  date?: string;
}): Paragraph[] {
  const name = declarationData?.declarantName || '[Declarant Name]';
  const jurisdiction = declarationData?.jurisdiction || 'the United States of America';
  const date = declarationData?.date || new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  return [
    new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }),
    new Paragraph({
      children: [new TextRun({
        text: `I, ${cleanTextContent(name)}, declare under penalty of perjury under the laws of ${cleanTextContent(jurisdiction)} that the foregoing is true and correct.`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { firstLine: FIRST_LINE_INDENT },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `Executed on ${date}.`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING * 2, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { firstLine: FIRST_LINE_INDENT },
    }),
    new Paragraph({
      children: [new TextRun({
        text: '_'.repeat(40),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(name),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR, bold: true,
      })],
      spacing: { line: SINGLE_SPACING },
    }),
  ];
}

/**
 * Create a certificate of service.
 */
export function createCertificateOfService(serviceData?: {
  date?: string;
  method?: string;
  servedParties?: string[];
}): Paragraph[] {
  const date = serviceData?.date || new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });
  const method = serviceData?.method || 'electronic filing and service';
  const parties = serviceData?.servedParties || ['all parties of record'];

  const partyList = parties.map(p => cleanTextContent(p)).join('; ');

  return [
    new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }),
    new Paragraph({
      children: [new TextRun({
        text: 'CERTIFICATE OF SERVICE',
        bold: true, font: LEGAL_FONT, size: LEGAL_HEADING1_SIZE, color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `I hereby certify that on ${date}, a true and correct copy of the foregoing was served upon ${partyList} via ${cleanTextContent(method)}.`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING * 2, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { firstLine: FIRST_LINE_INDENT },
    }),
    new Paragraph({
      children: [new TextRun({
        text: '_'.repeat(40),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: '[Attorney Name]',
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR, bold: true,
      })],
      spacing: { line: SINGLE_SPACING },
    }),
  ];
}

/**
 * Create a table of authorities.
 */
export function createTableOfAuthorities(authoritiesData?: {
  entries?: { citation: string; pages?: string }[];
}): (Paragraph | Table)[] {
  const elements: (Paragraph | Table)[] = [];

  elements.push(new Paragraph({
    children: [new TextRun({
      text: 'TABLE OF AUTHORITIES',
      bold: true, font: LEGAL_FONT, size: LEGAL_HEADING1_SIZE, color: LEGAL_COLOR,
    })],
    alignment: AlignmentType.CENTER,
    spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING, line: SINGLE_SPACING },
  }));

  if (authoritiesData?.entries && authoritiesData.entries.length > 0) {
    const rows: TableRow[] = authoritiesData.entries.map(entry => new TableRow({
      children: [
        new TableCell({
          children: [new Paragraph({
            children: [new TextRun({
              text: cleanTextContent(entry.citation),
              font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR, italics: true,
            })],
            spacing: { before: 60, after: 60 },
          })],
          width: { size: 75, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
            left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
          },
        }),
        new TableCell({
          children: [new Paragraph({
            children: [new TextRun({
              text: entry.pages || '',
              font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
            })],
            alignment: AlignmentType.RIGHT,
            spacing: { before: 60, after: 60 },
          })],
          width: { size: 25, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
            left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
          },
        }),
      ],
    }));

    elements.push(new Table({
      rows,
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
        left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
        insideHorizontal: { style: BorderStyle.NONE }, insideVertical: { style: BorderStyle.NONE },
      },
    }));
  }

  return elements;
}

/**
 * Create a verification block (statement under oath).
 */
export function createVerificationBlock(declarationData?: {
  declarantName: string;
  jurisdiction?: string;
  county?: string;
}): Paragraph[] {
  const name = declarationData?.declarantName || '[Affiant Name]';
  const state = declarationData?.jurisdiction || '[State]';
  const county = declarationData?.county || '[County]';

  return [
    new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }),
    new Paragraph({
      children: [new TextRun({
        text: 'VERIFICATION',
        bold: true, font: LEGAL_FONT, size: LEGAL_HEADING1_SIZE, color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `STATE OF ${cleanTextContent(state).toUpperCase()}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `COUNTY OF ${cleanTextContent(county).toUpperCase()}`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: `I, ${cleanTextContent(name)}, being duly sworn, depose and state that I have read the foregoing document and that the facts stated therein are true to the best of my knowledge, information, and belief.`,
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: DOUBLE_SPACING * 2, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { firstLine: FIRST_LINE_INDENT },
    }),
    new Paragraph({
      children: [new TextRun({
        text: '_'.repeat(40),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { after: SINGLE_SPACING / 4, line: SINGLE_SPACING },
    }),
    new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(name),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR, bold: true,
      })],
      spacing: { line: SINGLE_SPACING },
    }),
  ];
}

/**
 * Create recitals section ("WHEREAS" clauses for contracts).
 */
export function createRecitals(content: string): Paragraph {
  return new Paragraph({
    children: [new TextRun({
      text: cleanTextContent(content),
      font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
    })],
    spacing: {
      before: PARAGRAPH_SPACING_BEFORE,
      after: PARAGRAPH_SPACING_AFTER,
      line: DOUBLE_SPACING,
      lineRule: LineRuleType.AUTO,
    },
    indent: { firstLine: FIRST_LINE_INDENT },
  });
}

/**
 * Create a clause section with clause number and title.
 */
export function createClauseSection(clauseData?: {
  clauseNumber?: string;
  clauseTitle?: string;
}, content?: string): Paragraph[] {
  const elements: Paragraph[] = [];
  const number = clauseData?.clauseNumber || '';
  const title = clauseData?.clauseTitle || '';

  const headerParts: TextRun[] = [];
  if (number) {
    headerParts.push(new TextRun({
      text: `${cleanTextContent(number)}. `,
      bold: true, font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
    }));
  }
  if (title) {
    headerParts.push(new TextRun({
      text: cleanTextContent(title),
      bold: true, underline: {}, font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
    }));
  }

  if (headerParts.length > 0) {
    elements.push(new Paragraph({
      children: headerParts,
      spacing: { before: DOUBLE_SPACING, after: SINGLE_SPACING / 2, line: DOUBLE_SPACING },
      keepNext: true,
    }));
  }

  if (content) {
    elements.push(new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(content),
        font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
      })],
      spacing: { line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { firstLine: FIRST_LINE_INDENT },
    }));
  }

  return elements;
}

/**
 * Create a definition list for contracts.
 */
export function createDefinitionList(items: string[]): Paragraph[] {
  return items.map(item => {
    // Try to split on first colon or "means" to bold the term
    const colonIdx = item.indexOf(':');
    const meansIdx = item.toLowerCase().indexOf(' means ');
    const splitIdx = colonIdx > 0 ? colonIdx : meansIdx > 0 ? meansIdx : -1;

    if (splitIdx > 0) {
      const term = item.substring(0, splitIdx + (colonIdx > 0 ? 0 : 6));
      const definition = item.substring(splitIdx + (colonIdx > 0 ? 1 : 6)).trim();
      return new Paragraph({
        children: [
          new TextRun({
            text: `"${cleanTextContent(term)}"`,
            bold: true, font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
          }),
          new TextRun({
            text: colonIdx > 0 ? `: ${cleanTextContent(definition)}` : ` means ${cleanTextContent(definition)}`,
            font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
          }),
        ],
        spacing: { after: SINGLE_SPACING, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
        indent: { left: convertInchesToTwip(0.5) },
      });
    }

    return new Paragraph({
      children: [createTextRun(item)],
      spacing: { after: SINGLE_SPACING, line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO },
      indent: { left: convertInchesToTwip(0.5) },
    });
  });
}

/**
 * Create a schedule/appendix header.
 */
export function createScheduleHeader(content: string): Paragraph[] {
  return [
    new Paragraph({
      children: [new TextRun({
        text: cleanTextContent(content).toUpperCase(),
        bold: true, font: LEGAL_FONT, size: LEGAL_TITLE_SIZE, color: LEGAL_COLOR,
      })],
      alignment: AlignmentType.CENTER,
      spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING, line: SINGLE_SPACING },
    }),
  ];
}

// ============================================================================
// Extended Builders (from Anthropic DOCX Skill integration)
// ============================================================================

/**
 * Create an image paragraph.
 * Per Anthropic DOCX Skill: ImageRun requires `type`, always specify png/jpg/etc.
 * altText requires all three fields: title, description, name.
 */
export function createImageParagraph(imageData: {
  data: string;
  type: 'png' | 'jpg' | 'jpeg' | 'gif' | 'bmp' | 'svg';
  width: number;
  height: number;
  altText?: string;
}): Paragraph {
  // Convert base64 to Buffer if needed
  const imageBuffer = imageData.data.startsWith('data:')
    ? Buffer.from(imageData.data.split(',')[1], 'base64')
    : Buffer.from(imageData.data, 'base64');

  // docx package doesn't accept 'jpeg' — normalize to 'jpg'
  // Also exclude 'svg' since it requires a fallback image
  const normalizedType = imageData.type === 'jpeg' ? 'jpg' : imageData.type;
  const imageType = normalizedType === 'svg' ? 'png' : normalizedType;

  return new Paragraph({
    children: [new ImageRun({
      type: imageType as 'png' | 'jpg' | 'gif' | 'bmp',
      data: imageBuffer,
      transformation: { width: imageData.width, height: imageData.height },
      altText: {
        title: imageData.altText || 'Image',
        description: imageData.altText || 'Document image',
        name: imageData.altText || 'Image',
      },
    })],
    alignment: AlignmentType.CENTER,
    spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING },
  });
}

/**
 * Create an external hyperlink paragraph.
 * Per Anthropic DOCX Skill: use ExternalHyperlink with style: "Hyperlink".
 */
export function createExternalHyperlinkParagraph(data: {
  text: string;
  url: string;
}): Paragraph {
  return new Paragraph({
    children: [new ExternalHyperlink({
      children: [new TextRun({
        text: cleanTextContent(data.text),
        style: 'Hyperlink',
        font: LEGAL_FONT,
        size: LEGAL_FONT_SIZE,
      })],
      link: data.url,
    })],
    spacing: { before: PARAGRAPH_SPACING_BEFORE, after: PARAGRAPH_SPACING_AFTER, line: DOUBLE_SPACING },
  });
}

/**
 * Create an internal hyperlink paragraph (bookmark cross-reference).
 * Per Anthropic DOCX Skill: use InternalHyperlink + Bookmark pair.
 */
export function createInternalHyperlinkParagraph(data: {
  text: string;
  anchor: string;
}): Paragraph {
  return new Paragraph({
    children: [new InternalHyperlink({
      children: [new TextRun({
        text: cleanTextContent(data.text),
        style: 'Hyperlink',
        font: LEGAL_FONT,
        size: LEGAL_FONT_SIZE,
      })],
      anchor: data.anchor,
    })],
    spacing: { before: PARAGRAPH_SPACING_BEFORE, after: PARAGRAPH_SPACING_AFTER, line: DOUBLE_SPACING },
  });
}

/**
 * Create a table of contents.
 * Per Anthropic DOCX Skill: headings MUST use HeadingLevel only (no custom styles).
 */
export function createTableOfContentsParagraph(tocData?: {
  headingRange?: string;
}): TableOfContents {
  const range = tocData?.headingRange || '1-3';
  return new TableOfContents('Table of Contents', {
    hyperlink: true,
    headingStyleRange: range,
  });
}

/**
 * Create a tab stop paragraph with left and right-aligned text on the same line.
 * Per Anthropic DOCX Skill: use tab stops for right-aligned text.
 */
export function createTabStopParagraph(
  leftText: string,
  rightText: string,
): Paragraph {
  return new Paragraph({
    children: [
      new TextRun({
        text: cleanTextContent(leftText),
        font: LEGAL_FONT,
        size: LEGAL_FONT_SIZE,
        color: LEGAL_COLOR,
      }),
      new TextRun({
        text: `\t${cleanTextContent(rightText)}`,
        font: LEGAL_FONT,
        size: LEGAL_FONT_SIZE,
        color: LEGAL_COLOR,
      }),
    ],
    tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
    spacing: { line: DOUBLE_SPACING },
  });
}
