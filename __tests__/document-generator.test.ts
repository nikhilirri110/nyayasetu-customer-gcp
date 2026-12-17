import { describe, it, expect } from 'vitest';
import { DocumentStructureSchema, DocumentSectionSchema } from '@/lib/document-generator/types';
import {
  cleanTextContent,
  createTextRun,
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
  createTabStopParagraph,
} from '@/lib/document-generator/builders';
import { generateWordDocument } from '@/lib/document-generator/assembler';
import { sanitizeFilename, uploadToPocketBase } from '@/lib/document-generator/storage';
import { LEGAL_DOCUMENT_SKILL, STRUCTURE_CONVERSION_PROMPT } from '@/lib/document-generator/legal-document-skill';
import type { DocumentStructure } from '@/lib/document-generator/types';

// ============================================================================
// Types & Schemas
// ============================================================================

describe('DocumentSectionSchema', () => {
  it('validates existing section types', () => {
    const section = { type: 'paragraph', content: 'Hello world' };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates new section types', () => {
    const newTypes = [
      'exhibit', 'affidavit', 'declaration', 'certificateOfService',
      'tableOfAuthorities', 'verificationBlock', 'recitals',
      'clauseSection', 'definitionList', 'scheduleHeader',
      'captionBlock', 'lineNumbers',
    ];

    for (const type of newTypes) {
      const result = DocumentSectionSchema.safeParse({ type });
      expect(result.success, `type "${type}" should be valid`).toBe(true);
    }
  });

  it('rejects invalid section types', () => {
    const result = DocumentSectionSchema.safeParse({ type: 'invalid_type' });
    expect(result.success).toBe(false);
  });

  it('validates exhibit data', () => {
    const section = {
      type: 'exhibit',
      exhibitData: { label: 'A', title: 'Employment Contract' },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates declaration data', () => {
    const section = {
      type: 'declaration',
      declarationData: {
        declarantName: 'John Doe',
        jurisdiction: 'California',
        date: 'April 9, 2026',
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates service data', () => {
    const section = {
      type: 'certificateOfService',
      serviceData: {
        date: 'April 9, 2026',
        method: 'electronic filing',
        servedParties: ['Defendant Corp', 'Third Party LLC'],
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates clause data', () => {
    const section = {
      type: 'clauseSection',
      clauseData: { clauseNumber: '1.1', clauseTitle: 'Definitions' },
      content: 'For purposes of this Agreement...',
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates authorities data', () => {
    const section = {
      type: 'tableOfAuthorities',
      authoritiesData: {
        entries: [
          { citation: 'Brown v. Board of Education, 347 U.S. 483 (1954)', pages: '3, 7, 12' },
          { citation: 'Marbury v. Madison, 5 U.S. 137 (1803)', pages: '5' },
        ],
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });
});

describe('DocumentStructureSchema', () => {
  it('validates a minimal structure', () => {
    const structure = {
      documentTitle: 'Motion to Dismiss',
      sections: [
        { type: 'paragraph', content: 'Body text here.' },
      ],
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(true);
  });

  it('validates a court filing structure', () => {
    const structure = {
      documentTitle: 'Motion to Compel Discovery',
      sections: [
        { type: 'heading', content: 'INTRODUCTION' },
        { type: 'paragraph', content: 'Comes now the plaintiff...' },
        { type: 'heading', content: 'ARGUMENT' },
        { type: 'paragraph', content: 'The defendant has failed...' },
        { type: 'signature', signatureBlock: { title: 'Respectfully submitted,', name: 'Jane Doe', barNumber: '12345' } },
        { type: 'certificateOfService', serviceData: { method: 'electronic filing' } },
      ],
      metadata: {
        isCourtFiling: true,
        documentType: 'Motion to Compel',
        courtName: 'United States District Court',
        plaintiff: 'Smith Corp',
        defendant: 'Jones LLC',
        caseNumber: '24-cv-1234',
      },
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(true);
  });

  it('validates a contract structure', () => {
    const structure = {
      documentTitle: 'Non-Disclosure Agreement',
      sections: [
        { type: 'recitals', content: 'WHEREAS, the parties wish to explore a potential business relationship...' },
        { type: 'clauseSection', clauseData: { clauseNumber: '1', clauseTitle: 'Definitions' }, content: '"Confidential Information" means...' },
        { type: 'clauseSection', clauseData: { clauseNumber: '2', clauseTitle: 'Obligations' }, content: 'The Receiving Party shall...' },
        { type: 'definitionList', items: ['Confidential Information: means all non-public data...', 'Disclosing Party: means the party sharing info...'] },
        { type: 'signature', signatureBlock: { name: 'Party A' } },
      ],
      metadata: { isCourtFiling: false, documentType: 'NDA' },
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(true);
  });

  it('requires documentTitle', () => {
    const result = DocumentStructureSchema.safeParse({
      sections: [{ type: 'paragraph', content: 'test' }],
    });
    expect(result.success).toBe(false);
  });
});

// ============================================================================
// Builders — Text Utilities
// ============================================================================

describe('cleanTextContent', () => {
  it('removes excessive newlines', () => {
    expect(cleanTextContent('hello\n\n\nworld')).toBe('hello world');
  });

  it('removes markdown artifacts', () => {
    expect(cleanTextContent('**bold** text ##heading')).toBe('bold text heading');
  });

  it('trims whitespace', () => {
    expect(cleanTextContent('  hello world  ')).toBe('hello world');
  });

  it('handles empty string', () => {
    expect(cleanTextContent('')).toBe('');
  });

  it('collapses multiple spaces', () => {
    expect(cleanTextContent('hello   world   test')).toBe('hello world test');
  });
});

describe('sanitizeFilename', () => {
  it('removes special characters', () => {
    expect(sanitizeFilename('Motion to Dismiss (v2)')).toBe('Motion_to_Dismiss_v2');
  });

  it('replaces spaces with underscores', () => {
    expect(sanitizeFilename('my document name')).toBe('my_document_name');
  });

  it('truncates to 100 characters', () => {
    const longName = 'a'.repeat(150);
    expect(sanitizeFilename(longName).length).toBe(100);
  });
});

describe('uploadToPocketBase', () => {
  // Capture the FormData passed to documents.create() without hitting PocketBase.
  function makeFakePb() {
    const captured: { formData?: FormData } = {};
    const pb = {
      collection: () => ({
        create: async (formData: FormData) => {
          captured.formData = formData;
          return { id: 'doc_123', file: 'generated.docx' };
        },
      }),
    } as any;
    return { pb, captured };
  }

  it('sets the parent field so the document appears in the case vault root', async () => {
    // Regression: the vault lists documents by caseId + parent (root view filters
    // on parent="" || parent=null). A generated doc with no parent is created in
    // PocketBase but never shows in the vault.
    const { pb, captured } = makeFakePb();

    await uploadToPocketBase(pb, Buffer.from('test'), 'generated.docx', 'case_1', 'user_1');

    expect(captured.formData).toBeDefined();
    expect(captured.formData!.has('parent')).toBe(true);
    expect(captured.formData!.get('parent')).toBe('');
    expect(captured.formData!.get('caseId')).toBe('case_1');
    expect(captured.formData!.get('uploadedBy')).toBe('user_1');
  });

  it('honors an explicit parent folder id (e.g. modified docs beside the original)', async () => {
    const { pb, captured } = makeFakePb();

    await uploadToPocketBase(pb, Buffer.from('test'), 'generated.docx', 'case_1', 'user_1', 'folder_99');

    expect(captured.formData!.get('parent')).toBe('folder_99');
  });
});

// ============================================================================
// Builders — Core Section Builders
// ============================================================================

describe('createTextRun', () => {
  it('creates a basic text run', () => {
    const run = createTextRun('Hello world');
    expect(run).toBeDefined();
  });

  it('handles bold and italic', () => {
    const run = createTextRun('Bold italic', { bold: true, italic: true });
    expect(run).toBeDefined();
  });

  it('handles allCaps', () => {
    const run = createTextRun('uppercase', { allCaps: true });
    expect(run).toBeDefined();
  });
});

describe('createParagraph', () => {
  it('creates a basic paragraph', () => {
    const para = createParagraph('Test paragraph');
    expect(para).toBeDefined();
  });

  it('handles style options', () => {
    const para = createParagraph('Styled', {
      style: { bold: true, alignment: 'center' },
    });
    expect(para).toBeDefined();
  });

  it('handles single-spaced option', () => {
    const para = createParagraph('Single', { singleSpaced: true });
    expect(para).toBeDefined();
  });
});

describe('createTitleParagraph', () => {
  it('creates title without subtitle', () => {
    const result = createTitleParagraph('Motion to Dismiss');
    expect(result).toHaveLength(1);
  });

  it('creates title with subtitle', () => {
    const result = createTitleParagraph('Motion to Dismiss', 'Memorandum in Support');
    expect(result).toHaveLength(2);
  });
});

describe('createHeadingParagraph', () => {
  it('creates level 1 heading', () => {
    const heading = createHeadingParagraph('STATEMENT OF FACTS', 1);
    expect(heading).toBeDefined();
  });

  it('creates level 2 heading', () => {
    const heading = createHeadingParagraph('Background', 2);
    expect(heading).toBeDefined();
  });
});

describe('createCaseCaption', () => {
  it('creates caption with all fields', () => {
    const result = createCaseCaption({
      courtName: 'United States District Court',
      plaintiff: 'Smith Corp',
      defendant: 'Jones LLC',
      caseNumber: '24-cv-1234',
      documentType: 'Motion to Dismiss',
    });
    expect(result.length).toBeGreaterThan(0);
  });

  it('creates caption with only court name', () => {
    const result = createCaseCaption({ courtName: 'Superior Court' });
    expect(result.length).toBe(1);
  });

  it('handles missing fields gracefully', () => {
    const result = createCaseCaption({});
    expect(result.length).toBe(0);
  });
});

describe('createBlockQuote', () => {
  it('creates a block quote paragraph', () => {
    const quote = createBlockQuote('This is a long quoted passage from a case...');
    expect(quote).toBeDefined();
  });
});

describe('createBulletList', () => {
  it('creates bullet list items', () => {
    const items = createBulletList(['Item 1', 'Item 2', 'Item 3']);
    expect(items).toHaveLength(3);
  });
});

describe('createNumberedList', () => {
  it('creates numbered list items', () => {
    const items = createNumberedList(['First', 'Second', 'Third']);
    expect(items).toHaveLength(3);
  });
});

describe('createTable', () => {
  it('creates table with headers and rows', () => {
    const table = createTable({
      headers: ['Name', 'Date', 'Amount'],
      rows: [['Smith', '2024-01-01', '$100'], ['Jones', '2024-02-01', '$200']],
    });
    expect(table).toBeDefined();
  });

  it('creates table with rows only', () => {
    const table = createTable({
      rows: [['A', 'B'], ['C', 'D']],
    });
    expect(table).toBeDefined();
  });
});

describe('createSignatureBlock', () => {
  it('creates signature with all fields', () => {
    const sig = createSignatureBlock({
      title: 'Respectfully submitted,',
      name: 'Jane Smith',
      organization: 'Smith & Associates LLP',
      barNumber: '12345',
      address: '123 Main St, Anytown, CA 90210',
      phone: '(555) 123-4567',
      email: 'jane@smith-law.com',
    });
    expect(sig).toBeDefined();
  });

  it('creates signature with fallback content', () => {
    const sig = createSignatureBlock(undefined, 'John Doe, Esq.');
    expect(sig).toBeDefined();
  });

  it('creates signature with minimal fields', () => {
    const sig = createSignatureBlock({ name: 'Jane Doe' });
    expect(sig).toBeDefined();
  });
});

describe('createDateParagraph', () => {
  it('creates date with custom content', () => {
    const date = createDateParagraph('April 9, 2026');
    expect(date).toBeDefined();
  });

  it('creates date with auto-generated content', () => {
    const date = createDateParagraph();
    expect(date).toBeDefined();
  });
});

// ============================================================================
// Builders — New Legal Section Builders
// ============================================================================

describe('createExhibitHeader', () => {
  it('creates exhibit with label only', () => {
    const result = createExhibitHeader({ label: 'A' });
    expect(result).toHaveLength(1);
  });

  it('creates exhibit with label and title', () => {
    const result = createExhibitHeader({ label: 'B', title: 'Employment Agreement' });
    expect(result).toHaveLength(2);
  });
});

describe('createAffidavitBlock', () => {
  it('creates affidavit with all fields', () => {
    const result = createAffidavitBlock({
      declarantName: 'John Doe',
      jurisdiction: 'California',
      county: 'Los Angeles',
      date: 'April 9, 2026',
    });
    expect(result.length).toBeGreaterThanOrEqual(5);
  });

  it('creates affidavit with defaults', () => {
    const result = createAffidavitBlock();
    expect(result.length).toBeGreaterThanOrEqual(5);
  });
});

describe('createDeclarationBlock', () => {
  it('creates declaration with all fields', () => {
    const result = createDeclarationBlock({
      declarantName: 'Jane Smith',
      jurisdiction: 'California',
      date: 'April 9, 2026',
    });
    expect(result.length).toBeGreaterThanOrEqual(4);
  });

  it('creates declaration with defaults', () => {
    const result = createDeclarationBlock();
    expect(result.length).toBeGreaterThanOrEqual(4);
  });
});

describe('createCertificateOfService', () => {
  it('creates certificate with all fields', () => {
    const result = createCertificateOfService({
      date: 'April 9, 2026',
      method: 'electronic filing and service',
      servedParties: ['Defendant Corp', 'Third Party LLC'],
    });
    expect(result.length).toBeGreaterThanOrEqual(4);
  });

  it('creates certificate with defaults', () => {
    const result = createCertificateOfService();
    expect(result.length).toBeGreaterThanOrEqual(4);
  });
});

describe('createTableOfAuthorities', () => {
  it('creates table with entries', () => {
    const result = createTableOfAuthorities({
      entries: [
        { citation: 'Brown v. Board of Education, 347 U.S. 483 (1954)', pages: '3, 7' },
        { citation: 'Marbury v. Madison, 5 U.S. 137 (1803)', pages: '5' },
      ],
    });
    expect(result.length).toBe(2); // heading + table
  });

  it('creates table without entries', () => {
    const result = createTableOfAuthorities();
    expect(result.length).toBe(1); // heading only
  });
});

describe('createVerificationBlock', () => {
  it('creates verification with all fields', () => {
    const result = createVerificationBlock({
      declarantName: 'John Doe',
      jurisdiction: 'New York',
      county: 'Manhattan',
    });
    expect(result.length).toBeGreaterThanOrEqual(6);
  });
});

describe('createRecitals', () => {
  it('creates a recital paragraph', () => {
    const result = createRecitals('WHEREAS, the parties wish to enter into a business relationship...');
    expect(result).toBeDefined();
  });
});

describe('createClauseSection', () => {
  it('creates clause with number, title, and content', () => {
    const result = createClauseSection(
      { clauseNumber: '1.1', clauseTitle: 'Definitions' },
      'For purposes of this Agreement, the following terms shall have the meanings set forth below.'
    );
    expect(result.length).toBe(2); // header + content
  });

  it('creates clause with only content', () => {
    const result = createClauseSection(undefined, 'Some clause text');
    expect(result.length).toBe(1); // content only
  });
});

describe('createDefinitionList', () => {
  it('creates definitions with colon separator', () => {
    const result = createDefinitionList([
      'Confidential Information: means all non-public data',
      'Disclosing Party: means the party sharing information',
    ]);
    expect(result).toHaveLength(2);
  });

  it('creates definitions with "means" separator', () => {
    const result = createDefinitionList([
      'Agreement means this Non-Disclosure Agreement',
    ]);
    expect(result).toHaveLength(1);
  });

  it('handles items without separators', () => {
    const result = createDefinitionList(['Just a plain item']);
    expect(result).toHaveLength(1);
  });
});

describe('createScheduleHeader', () => {
  it('creates schedule header', () => {
    const result = createScheduleHeader('Schedule A - List of Services');
    expect(result).toHaveLength(1);
  });
});

// ============================================================================
// Assembler — Full Document Generation
// ============================================================================

describe('generateWordDocument', () => {
  it('generates a basic document buffer', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Test Document',
      sections: [
        { type: 'paragraph', content: 'This is a test paragraph.' },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);

    // DOCX files start with PK (ZIP signature)
    expect(buffer[0]).toBe(0x50); // 'P'
    expect(buffer[1]).toBe(0x4B); // 'K'
  });

  it('generates a court filing document', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Motion to Dismiss',
      sections: [
        { type: 'heading', content: 'INTRODUCTION' },
        { type: 'paragraph', content: 'Defendant respectfully moves to dismiss the complaint.' },
        { type: 'heading', content: 'ARGUMENT' },
        { type: 'paragraph', content: 'The complaint fails to state a claim upon which relief can be granted.' },
        { type: 'heading', content: 'CONCLUSION' },
        { type: 'paragraph', content: 'For the foregoing reasons, the motion should be granted.' },
        { type: 'signature', signatureBlock: { title: 'Respectfully submitted,', name: 'Jane Doe', barNumber: '12345' } },
      ],
      metadata: {
        isCourtFiling: true,
        courtName: 'United States District Court for the Central District of California',
        plaintiff: 'Smith Corp',
        defendant: 'Jones LLC',
        caseNumber: '24-cv-1234',
        documentType: 'Motion to Dismiss',
      },
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(1000); // Should be substantial
  });

  it('generates a contract document with new section types', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Non-Disclosure Agreement',
      sections: [
        { type: 'recitals', content: 'WHEREAS, the parties wish to explore a potential business relationship and may need to share confidential information.' },
        { type: 'recitals', content: 'WHEREAS, the parties desire to protect such confidential information from unauthorized disclosure.' },
        { type: 'heading', content: 'AGREEMENT' },
        { type: 'clauseSection', clauseData: { clauseNumber: '1', clauseTitle: 'Definitions' }, content: 'For purposes of this Agreement, the following terms shall have the meanings set forth below.' },
        { type: 'definitionList', items: ['Confidential Information: means all non-public data shared between the parties', 'Disclosing Party: means the party sharing confidential information'] },
        { type: 'clauseSection', clauseData: { clauseNumber: '2', clauseTitle: 'Obligations' }, content: 'The Receiving Party shall protect Confidential Information with the same degree of care.' },
        { type: 'signature', signatureBlock: { name: 'Party A Representative' } },
        { type: 'pageBreak' },
        { type: 'scheduleHeader', content: 'Schedule A - List of Confidential Materials' },
        { type: 'paragraph', content: 'The following materials are considered Confidential Information under this Agreement.' },
      ],
      metadata: { isCourtFiling: false, documentType: 'NDA' },
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(1000);
  });

  it('generates a document with exhibits', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Complaint',
      sections: [
        { type: 'paragraph', content: 'The plaintiff hereby alleges as follows.' },
        { type: 'pageBreak' },
        { type: 'exhibit', exhibitData: { label: 'A', title: 'Purchase Agreement' } },
        { type: 'paragraph', content: 'See attached exhibit.' },
        { type: 'pageBreak' },
        { type: 'exhibit', exhibitData: { label: 'B', title: 'Email Correspondence' } },
        { type: 'paragraph', content: 'See attached exhibit.' },
      ],
      metadata: { isCourtFiling: true },
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('generates a document with certificate of service', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Motion in Limine',
      sections: [
        { type: 'paragraph', content: 'Plaintiff moves to exclude certain evidence.' },
        { type: 'signature', signatureBlock: { name: 'Trial Counsel' } },
        { type: 'certificateOfService', serviceData: {
          date: 'April 9, 2026',
          method: 'electronic filing and service through CM/ECF',
          servedParties: ['Defense Counsel at Biglaw LLP'],
        }},
      ],
      metadata: { isCourtFiling: true },
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
  });

  it('generates a document with declaration', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Declaration of John Smith',
      sections: [
        { type: 'paragraph', content: 'I, John Smith, declare as follows.' },
        { type: 'paragraph', content: 'I am over the age of 18 and competent to testify.' },
        { type: 'declaration', declarationData: { declarantName: 'John Smith', jurisdiction: 'California' } },
      ],
      metadata: { isCourtFiling: true },
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
  });

  it('generates a document with table of authorities', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Brief in Support',
      sections: [
        { type: 'tableOfAuthorities', authoritiesData: {
          entries: [
            { citation: 'Brown v. Board of Education, 347 U.S. 483 (1954)', pages: '3, 7, 12' },
            { citation: 'Ashcroft v. Iqbal, 556 U.S. 662 (2009)', pages: '8, 14' },
          ],
        }},
        { type: 'pageBreak' },
        { type: 'heading', content: 'ARGUMENT' },
        { type: 'paragraph', content: 'The standard articulated in Brown requires...' },
      ],
      metadata: { isCourtFiling: true },
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
  });

  it('handles empty sections array', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Empty Document',
      sections: [],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });
});

// ============================================================================
// Legal Document Skill
// ============================================================================

describe('Legal Document Skill', () => {
  it('exports LEGAL_DOCUMENT_SKILL string', () => {
    expect(typeof LEGAL_DOCUMENT_SKILL).toBe('string');
    expect(LEGAL_DOCUMENT_SKILL.length).toBeGreaterThan(100);
  });

  it('contains key formatting instructions', () => {
    expect(LEGAL_DOCUMENT_SKILL).toContain('Century Schoolbook');
    expect(LEGAL_DOCUMENT_SKILL).toContain('Double-spaced');
    expect(LEGAL_DOCUMENT_SKILL).toContain('isCourtFiling');
    expect(LEGAL_DOCUMENT_SKILL).toContain('exhibit');
    expect(LEGAL_DOCUMENT_SKILL).toContain('affidavit');
    expect(LEGAL_DOCUMENT_SKILL).toContain('certificateOfService');
    expect(LEGAL_DOCUMENT_SKILL).toContain('clauseSection');
  });

  it('covers document type detection', () => {
    expect(LEGAL_DOCUMENT_SKILL).toContain('Court Filings');
    expect(LEGAL_DOCUMENT_SKILL).toContain('Contracts');
    expect(LEGAL_DOCUMENT_SKILL).toContain('Letters');
    expect(LEGAL_DOCUMENT_SKILL).toContain('Memoranda');
    expect(LEGAL_DOCUMENT_SKILL).toContain('Declarations');
  });

  it('exports STRUCTURE_CONVERSION_PROMPT', () => {
    expect(typeof STRUCTURE_CONVERSION_PROMPT).toBe('string');
    expect(STRUCTURE_CONVERSION_PROMPT.length).toBeGreaterThan(100);
    expect(STRUCTURE_CONVERSION_PROMPT).toContain('DO NOT include newline characters');
    expect(STRUCTURE_CONVERSION_PROMPT).toContain('isCourtFiling');
  });

  it('includes extended section types from Anthropic DOCX Skill', () => {
    expect(LEGAL_DOCUMENT_SKILL).toContain('image');
    expect(LEGAL_DOCUMENT_SKILL).toContain('hyperlink');
    expect(LEGAL_DOCUMENT_SKILL).toContain('footnote');
    expect(LEGAL_DOCUMENT_SKILL).toContain('tableOfContents');
    expect(LEGAL_DOCUMENT_SKILL).toContain('columnBreak');
    expect(LEGAL_DOCUMENT_SKILL).toContain('Page Size');
    expect(LEGAL_DOCUMENT_SKILL).toContain('12240');
  });

  it('STRUCTURE_CONVERSION_PROMPT includes extended types', () => {
    expect(STRUCTURE_CONVERSION_PROMPT).toContain('image (with imageData)');
    expect(STRUCTURE_CONVERSION_PROMPT).toContain('hyperlink (with hyperlinkData)');
    expect(STRUCTURE_CONVERSION_PROMPT).toContain('footnote (with footnoteData)');
    expect(STRUCTURE_CONVERSION_PROMPT).toContain('tableOfContents (with tocData)');
  });
});

// ============================================================================
// Extended Section Types (Anthropic DOCX Skill Integration)
// ============================================================================

describe('Extended Section Types - Schema Validation', () => {
  it('validates image section', () => {
    const section = {
      type: 'image',
      imageData: {
        data: 'iVBORw0KGgoAAAANSUhEUg==',
        type: 'png',
        width: 200,
        height: 150,
        altText: 'Test image',
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates hyperlink section with URL', () => {
    const section = {
      type: 'hyperlink',
      hyperlinkData: {
        text: 'Click here',
        url: 'https://example.com',
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates hyperlink section with anchor', () => {
    const section = {
      type: 'hyperlink',
      hyperlinkData: {
        text: 'See Chapter 1',
        anchor: 'chapter1',
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates footnote section', () => {
    const section = {
      type: 'footnote',
      content: 'Revenue grew 15%',
      footnoteData: {
        id: 1,
        content: 'Source: Annual Report 2024',
      },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates tableOfContents section', () => {
    const section = {
      type: 'tableOfContents',
      tocData: { headingRange: '1-3' },
    };
    const result = DocumentSectionSchema.safeParse(section);
    expect(result.success).toBe(true);
  });

  it('validates columnBreak section', () => {
    const result = DocumentSectionSchema.safeParse({ type: 'columnBreak' });
    expect(result.success).toBe(true);
  });
});

describe('Extended Section Types - Builders', () => {
  it('creates image paragraph', () => {
    // 1x1 transparent PNG in base64
    const minimalPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
    const paragraph = createImageParagraph({
      data: minimalPng,
      type: 'png',
      width: 100,
      height: 100,
      altText: 'Test image',
    });
    expect(paragraph).toBeDefined();
  });

  it('creates image paragraph from data URL', () => {
    const minimalPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
    const paragraph = createImageParagraph({
      data: minimalPng,
      type: 'png',
      width: 50,
      height: 50,
    });
    expect(paragraph).toBeDefined();
  });

  it('creates external hyperlink paragraph', () => {
    const paragraph = createExternalHyperlinkParagraph({
      text: 'Visit Example',
      url: 'https://example.com',
    });
    expect(paragraph).toBeDefined();
  });

  it('creates internal hyperlink paragraph', () => {
    const paragraph = createInternalHyperlinkParagraph({
      text: 'See Chapter 1',
      anchor: 'chapter1',
    });
    expect(paragraph).toBeDefined();
  });

  it('creates table of contents', () => {
    const toc = createTableOfContentsParagraph({ headingRange: '1-2' });
    expect(toc).toBeDefined();
  });

  it('creates table of contents with default range', () => {
    const toc = createTableOfContentsParagraph();
    expect(toc).toBeDefined();
  });

  it('creates tab stop paragraph', () => {
    const paragraph = createTabStopParagraph('Company Name', 'January 2025');
    expect(paragraph).toBeDefined();
  });
});

describe('Extended Section Types - Document Generation', () => {
  it('generates document with hyperlinks', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Document with Links',
      sections: [
        { type: 'paragraph', content: 'See the following link.' },
        {
          type: 'hyperlink',
          hyperlinkData: { text: 'Example Website', url: 'https://example.com' },
        },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('generates document with table of contents', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Document with TOC',
      sections: [
        { type: 'tableOfContents', tocData: { headingRange: '1-2' } },
        { type: 'heading', content: 'Introduction' },
        { type: 'paragraph', content: 'This is the introduction.' },
        { type: 'heading', content: 'Conclusion' },
        { type: 'paragraph', content: 'This is the conclusion.' },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('generates document with footnotes', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Document with Footnotes',
      sections: [
        {
          type: 'footnote',
          content: 'Revenue grew 15% year over year.',
          footnoteData: { id: 1, content: 'Source: Annual Report 2024' },
        },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('generates document with custom page size', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'A4 Document',
      pageSize: { width: 11906, height: 16838 },
      sections: [
        { type: 'paragraph', content: 'This document uses A4 page size.' },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('generates document with landscape orientation', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Landscape Document',
      pageSize: { orientation: 'landscape' },
      sections: [
        { type: 'paragraph', content: 'This document is in landscape.' },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('generates document with column break', async () => {
    const structure: DocumentStructure = {
      documentTitle: 'Multi-Column Document',
      sections: [
        { type: 'paragraph', content: 'First column content.' },
        { type: 'columnBreak' },
        { type: 'paragraph', content: 'Second column content.' },
      ],
    };

    const buffer = await generateWordDocument(structure);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });
});

describe('DocumentStructureSchema - Page Size', () => {
  it('validates page size with width and height', () => {
    const structure = {
      documentTitle: 'Test',
      sections: [],
      pageSize: { width: 12240, height: 15840 },
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(true);
  });

  it('validates page size with orientation', () => {
    const structure = {
      documentTitle: 'Test',
      sections: [],
      pageSize: { orientation: 'landscape' },
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(true);
  });

  it('rejects invalid orientation', () => {
    const structure = {
      documentTitle: 'Test',
      sections: [],
      pageSize: { orientation: 'diagonal' },
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(false);
  });

  it('allows omitting page size (defaults to US Letter)', () => {
    const structure = {
      documentTitle: 'Test',
      sections: [],
    };
    const result = DocumentStructureSchema.safeParse(structure);
    expect(result.success).toBe(true);
  });
});
