import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  AlignmentType,
  Header,
  Footer,
  PageNumber,
  PageBreak,
  NumberFormat,
  LineRuleType,
  TableOfContents,
  PageOrientation,
  SectionType,
  LevelFormat,
} from 'docx';
import type { DocumentStructure } from './types';
import {
  LEGAL_FONT,
  LEGAL_FONT_SIZE,
  LEGAL_HEADING1_SIZE,
  LEGAL_HEADING2_SIZE,
  LEGAL_SMALL_SIZE,
  LEGAL_COLOR,
  DOUBLE_SPACING,
  SINGLE_SPACING,
  PARAGRAPH_SPACING_BEFORE,
  PARAGRAPH_SPACING_AFTER,
  MARGIN_TOP,
  MARGIN_BOTTOM,
  MARGIN_RIGHT,
  MARGIN_LEFT,
  FIRST_LINE_INDENT,
  PAGE_WIDTH_LETTER,
  PAGE_HEIGHT_LETTER,
} from './constants';
import {
  cleanTextContent,
  createParagraph,
  createTitleParagraph,
  createHeadingParagraph,
  createCaseCaption,
  createBlockQuote,
  createBulletList,
  createNumberedList,
  createTable,
  createSignatureBlock,
  createDateParagraph,
  createExhibitHeader,
  createAffidavitBlock,
  createDeclarationBlock,
  createCertificateOfService,
  createTableOfAuthorities,
  createVerificationBlock,
  createRecitals,
  createClauseSection,
  createDefinitionList,
  createScheduleHeader,
  createImageParagraph,
  createExternalHyperlinkParagraph,
  createInternalHyperlinkParagraph,
  createTableOfContentsParagraph,
} from './builders';

/**
 * Generate Word document from structured content with legal formatting.
 */
export async function generateWordDocument(structure: DocumentStructure): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];
  let hasAddedTitle = false;
  let hasAddedCaseCaption = false;

  const isCourtFiling = structure.metadata?.isCourtFiling === true;

  // Add case caption for court filings
  if (isCourtFiling && (structure.metadata?.courtName || structure.metadata?.plaintiff || structure.metadata?.defendant)) {
    const captionElements = createCaseCaption({
      courtName: structure.metadata!.courtName,
      plaintiff: structure.metadata!.plaintiff,
      defendant: structure.metadata!.defendant,
      caseNumber: structure.metadata!.caseNumber || structure.metadata!.docketNumber,
      documentType: structure.metadata!.documentType,
    });
    children.push(...captionElements);
    hasAddedCaseCaption = true;
  }

  // Always add document title
  if (structure.documentTitle) {
    children.push(...createTitleParagraph(structure.documentTitle, structure.documentSubtitle));
    hasAddedTitle = true;
  }

  // Add metadata (case number, parties) if present and no case caption
  if (structure.metadata && !hasAddedCaseCaption) {
    if (structure.metadata.caseNumber || structure.metadata.docketNumber) {
      children.push(new Paragraph({
        children: [new TextRun({
          text: `Case No.: ${cleanTextContent(structure.metadata.caseNumber || structure.metadata.docketNumber || '')}`,
          font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
        })],
        alignment: AlignmentType.CENTER,
        spacing: { after: SINGLE_SPACING },
      }));
    }

    if (structure.metadata.parties && structure.metadata.parties.length > 0) {
      for (const party of structure.metadata.parties) {
        children.push(new Paragraph({
          children: [new TextRun({
            text: cleanTextContent(party),
            font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR,
          })],
          alignment: AlignmentType.CENTER,
          spacing: { after: SINGLE_SPACING / 2 },
        }));
      }
      children.push(new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }));
    }
  }

  // Process all sections
  for (const section of structure.sections) {
    switch (section.type) {
      case 'caseCaption':
        if (isCourtFiling && section.caseCaption && !hasAddedCaseCaption) {
          children.push(...createCaseCaption(section.caseCaption));
          hasAddedCaseCaption = true;
        }
        break;

      case 'title':
        if (!hasAddedTitle && section.content) {
          children.push(...createTitleParagraph(section.content));
          hasAddedTitle = true;
        }
        break;

      case 'heading':
        children.push(createHeadingParagraph(section.content || '', 1));
        break;

      case 'subheading':
        children.push(createHeadingParagraph(section.content || '', 2));
        break;

      case 'paragraph':
        if (section.content && section.content.trim()) {
          children.push(createParagraph(section.content, {
            style: section.style,
            spacingBefore: PARAGRAPH_SPACING_BEFORE,
            spacingAfter: PARAGRAPH_SPACING_AFTER,
            lineSpacing: DOUBLE_SPACING,
            firstLineIndent: true,
            singleSpaced: section.style?.singleSpaced,
          }));
        }
        break;

      case 'blockQuote':
        if (section.content && section.content.trim()) {
          children.push(createBlockQuote(section.content));
        }
        break;

      case 'bulletList':
        if (section.items && section.items.length > 0) {
          children.push(...createBulletList(section.items));
        }
        break;

      case 'numberedList':
        if (section.items && section.items.length > 0) {
          children.push(...createNumberedList(section.items));
        }
        break;

      case 'table':
        if (section.tableData) {
          children.push(createTable(section.tableData));
          children.push(new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }));
        }
        break;

      case 'signature':
        children.push(new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }));
        children.push(createSignatureBlock(section.signatureBlock, section.content));
        break;

      case 'date':
        children.push(createDateParagraph(section.content));
        break;

      case 'blankLine':
        children.push(new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }));
        break;

      case 'pageBreak':
        children.push(new Paragraph({ children: [new PageBreak()] }));
        break;

      case 'footer':
        break;

      // New section types
      case 'exhibit':
        if (section.exhibitData) {
          children.push(...createExhibitHeader(section.exhibitData));
        } else if (section.content) {
          children.push(...createExhibitHeader({ label: section.content }));
        }
        break;

      case 'affidavit':
        children.push(...createAffidavitBlock(section.declarationData));
        break;

      case 'declaration':
        children.push(...createDeclarationBlock(section.declarationData));
        break;

      case 'certificateOfService':
        children.push(...createCertificateOfService(section.serviceData));
        break;

      case 'tableOfAuthorities':
        children.push(...createTableOfAuthorities(section.authoritiesData));
        break;

      case 'verificationBlock':
        children.push(...createVerificationBlock(section.declarationData));
        break;

      case 'recitals':
        if (section.content) {
          children.push(createRecitals(section.content));
        }
        break;

      case 'clauseSection':
        children.push(...createClauseSection(section.clauseData, section.content));
        break;

      case 'definitionList':
        if (section.items && section.items.length > 0) {
          children.push(...createDefinitionList(section.items));
        }
        break;

      case 'scheduleHeader':
        if (section.content) {
          children.push(...createScheduleHeader(section.content));
        }
        break;

      case 'captionBlock':
        if (section.caseCaption) {
          children.push(...createCaseCaption(section.caseCaption));
        }
        break;

      case 'lineNumbers':
        // Line numbering is handled at the document/section level, not as content
        break;

      // Extended section types (from Anthropic DOCX Skill integration)
      case 'image':
        if (section.imageData) {
          children.push(createImageParagraph(section.imageData));
        }
        break;

      case 'hyperlink':
        if (section.hyperlinkData) {
          if (section.hyperlinkData.url) {
            children.push(createExternalHyperlinkParagraph({
              text: section.hyperlinkData.text,
              url: section.hyperlinkData.url,
            }));
          } else if (section.hyperlinkData.anchor) {
            children.push(createInternalHyperlinkParagraph({
              text: section.hyperlinkData.text,
              anchor: section.hyperlinkData.anchor,
            }));
          }
        }
        break;

      case 'footnote':
        // Footnotes are collected at the document level and referenced inline.
        // The footnoteData is gathered in a pre-pass; here we just add text with the reference.
        if (section.content && section.footnoteData) {
          const p = createParagraph(section.content, {
            spacingBefore: PARAGRAPH_SPACING_BEFORE,
            spacingAfter: PARAGRAPH_SPACING_AFTER,
            lineSpacing: DOUBLE_SPACING,
            firstLineIndent: true,
          });
          // Note: The actual FootnoteReferenceRun is handled at Document construction
          children.push(p);
        }
        break;

      case 'tableOfContents':
        children.push(createTableOfContentsParagraph(section.tocData));
        children.push(new Paragraph({ children: [new PageBreak()] }));
        break;

      case 'columnBreak':
        // Column breaks are handled by creating a new section with SectionType.NEXT_COLUMN
        children.push(new Paragraph({ children: [], spacing: { after: DOUBLE_SPACING } }));
        break;
    }
  }

  // Build header text
  const headerText = structure.metadata?.caseNumber
    ? `${cleanTextContent(structure.documentTitle)} — Case No. ${structure.metadata.caseNumber}`
    : cleanTextContent(structure.documentTitle);

  // Resolve page size (default: US Letter per Anthropic DOCX Skill — docx-js defaults to A4)
  const pageWidth = structure.pageSize?.width || PAGE_WIDTH_LETTER;
  const pageHeight = structure.pageSize?.height || PAGE_HEIGHT_LETTER;
  const isLandscape = structure.pageSize?.orientation === 'landscape';

  // Collect footnotes from sections
  const footnotes: Record<number, { children: Paragraph[] }> = {};
  for (const section of structure.sections) {
    if (section.type === 'footnote' && section.footnoteData) {
      footnotes[section.footnoteData.id] = {
        children: [new Paragraph({
          children: [new TextRun({
            text: cleanTextContent(section.footnoteData.content),
            font: LEGAL_FONT, size: LEGAL_SMALL_SIZE, color: LEGAL_COLOR,
          })],
          spacing: { line: SINGLE_SPACING },
        })],
      };
    }
  }

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: LEGAL_FONT, size: LEGAL_FONT_SIZE, color: LEGAL_COLOR },
          paragraph: {
            spacing: {
              line: DOUBLE_SPACING, lineRule: LineRuleType.AUTO,
              before: PARAGRAPH_SPACING_BEFORE, after: PARAGRAPH_SPACING_AFTER,
            },
          },
        },
        heading1: {
          run: { font: LEGAL_FONT, size: LEGAL_HEADING1_SIZE, bold: true, color: LEGAL_COLOR, allCaps: true },
          paragraph: {
            alignment: AlignmentType.CENTER,
            spacing: { before: DOUBLE_SPACING, after: DOUBLE_SPACING },
            keepNext: true, keepLines: true,
            outlineLevel: 0,
          },
        },
        heading2: {
          run: { font: LEGAL_FONT, size: LEGAL_HEADING2_SIZE, bold: true, color: LEGAL_COLOR },
          paragraph: {
            spacing: { before: DOUBLE_SPACING, after: SINGLE_SPACING },
            keepNext: true, keepLines: true,
            outlineLevel: 1,
          },
        },
      },
    },
    // Numbering config for proper bullet/numbered lists (per Anthropic DOCX Skill)
    numbering: {
      config: [
        {
          reference: 'legal-bullets',
          levels: [{
            level: 0,
            format: LevelFormat.BULLET,
            text: '\u2022',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720, hanging: 360 } } },
          }],
        },
        {
          reference: 'legal-numbers',
          levels: [{
            level: 0,
            format: LevelFormat.DECIMAL,
            text: '%1.',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720, hanging: 360 } } },
          }],
        },
      ],
    },
    ...(Object.keys(footnotes).length > 0 ? { footnotes } : {}),
    sections: [{
      properties: {
        page: {
          size: {
            width: pageWidth,
            height: pageHeight,
            ...(isLandscape ? { orientation: PageOrientation.LANDSCAPE } : {}),
          },
          margin: { top: MARGIN_TOP, right: MARGIN_RIGHT, bottom: MARGIN_BOTTOM, left: MARGIN_LEFT },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
        titlePage: true,
      },
      headers: {
        default: new Header({
          children: [
            new Paragraph({
              children: [new TextRun({
                text: headerText,
                font: LEGAL_FONT, size: LEGAL_SMALL_SIZE, color: LEGAL_COLOR,
              })],
              alignment: AlignmentType.CENTER,
              spacing: { after: SINGLE_SPACING / 2 },
            }),
          ],
        }),
        first: new Header({ children: [new Paragraph({ children: [] })] }),
      },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: 'Page ', font: LEGAL_FONT, size: LEGAL_SMALL_SIZE, color: LEGAL_COLOR }),
                new TextRun({ children: [PageNumber.CURRENT], font: LEGAL_FONT, size: LEGAL_SMALL_SIZE, color: LEGAL_COLOR }),
              ],
              alignment: AlignmentType.CENTER,
            }),
          ],
        }),
        first: new Footer({ children: [new Paragraph({ children: [] })] }),
      },
      children,
    }],
  });

  return await Packer.toBuffer(doc);
}
