import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { validateDocusignDocxAnchorPlacement } from '../src/connectors/docusign-docx-preflight.js';
import type { DocusignDeclaredAnchor } from '../src/connectors/types.js';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

async function makeDocx(paragraphsXml: string[]): Promise<Buffer> {
  const body = paragraphsXml.join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="${WORD_NS}"><w:body>${body}` +
    `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`;

  const zip = new JSZip();
  zip.file('word/document.xml', documentXml);
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return buffer;
}

function paragraph(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

function paragraphWithHiddenAnchor(textBefore: string, anchorText: string, textAfter = ''): string {
  return [
    '<w:p>',
    `<w:r><w:t xml:space="preserve">${textBefore}</w:t></w:r>`,
    `<w:r><w:rPr><w:vanish/></w:rPr><w:t>${anchorText}</w:t></w:r>`,
    textAfter ? `<w:r><w:t xml:space="preserve">${textAfter}</w:t></w:r>` : '',
    '</w:p>',
  ].join('');
}

// Reproduces a real failure: a document re-saved through Python's
// xml.etree.ElementTree (e.g. an agent "fixing" anchor placement via raw XML
// surgery instead of python-docx) renames the wordprocessingml namespace
// prefix from `w` to something arbitrary like `ns0`, since ElementTree does
// not preserve source prefixes unless explicitly registered. The document is
// still perfectly valid OOXML — the preflight parser must not assume `w:`.
async function makeDocxWithPrefix(prefix: string, paragraphsXml: string[]): Promise<Buffer> {
  const body = paragraphsXml.join('');
  const documentXml = `<?xml version='1.0' encoding='UTF-8'?>` +
    `<${prefix}:document xmlns:${prefix}="${WORD_NS}"><${prefix}:body>${body}</${prefix}:body></${prefix}:document>`;
  const zip = new JSZip();
  zip.file('word/document.xml', documentXml);
  return zip.generateAsync({ type: 'nodebuffer' });
}

function paragraphWithPrefix(prefix: string, text: string): string {
  return `<${prefix}:p><${prefix}:r><${prefix}:t xml:space="preserve">${text}</${prefix}:t></${prefix}:r></${prefix}:p>`;
}

function anchor(kind: 'signature' | 'date'): DocusignDeclaredAnchor {
  return {
    anchor: kind === 'signature' ? '\\s1\\' : '\\d1\\',
    kind: kind === 'signature' ? 'signature' : 'date signed',
    signerIndex: 1,
  };
}

describe('validateDocusignDocxAnchorPlacement', () => {
  it('rejects an anchor placed after a long blank-line run far from its label', async () => {
    const bytes = await makeDocx([
      paragraph('SIGNATURE PAGE'),
      paragraph('Signature: _________________________________\\s1\\'),
    ]);

    await expect(
      validateDocusignDocxAnchorPlacement(bytes, [anchor('signature')], 'Sample.docx'),
    ).rejects.toThrow('too far to the right');
  });

  it('accepts an anchor placed immediately after the label, before the blank line', async () => {
    const bytes = await makeDocx([
      paragraph('SIGNATURE PAGE'),
      paragraph('Signature: \\s1\\_________________________________'),
    ]);

    await expect(
      validateDocusignDocxAnchorPlacement(bytes, [anchor('signature')], 'Sample.docx'),
    ).resolves.toBeUndefined();
  });

  it('rejects a Word-hidden anchor because DocuSign can miss it during DOCX conversion', async () => {
    const bytes = await makeDocx([
      paragraph('SIGNATURE PAGE'),
      paragraphWithHiddenAnchor('Signature: ', '\\s1\\', '_________________________________'),
    ]);

    await expect(
      validateDocusignDocxAnchorPlacement(bytes, [anchor('signature')], 'Sample.docx'),
    ).rejects.toThrow('Word hidden text');
  });

  it('accepts an anchor placed in the white space immediately above the blank line', async () => {
    const bytes = await makeDocx([
      paragraph('SIGNATURE PAGE'),
      paragraph('Signature:'),
      paragraph('_________________________________\\s1\\'),
    ]);

    await expect(
      validateDocusignDocxAnchorPlacement(bytes, [anchor('signature')], 'Sample.docx'),
    ).resolves.toBeUndefined();
  });

  it('reads a correctly-placed anchor even when the XML uses a non-"w" namespace prefix (e.g. ElementTree re-serialization)', async () => {
    const bytes = await makeDocxWithPrefix('ns0', [
      paragraphWithPrefix('ns0', 'SIGNATURE PAGE'),
      paragraphWithPrefix('ns0', 'Signature: \\s1\\_________________________________'),
    ]);

    await expect(
      validateDocusignDocxAnchorPlacement(bytes, [anchor('signature')], 'Sample.docx'),
    ).resolves.toBeUndefined();
  });

  it('still reports a REAL placement defect (not "unreadable") on a non-"w"-prefixed document', async () => {
    const bytes = await makeDocxWithPrefix('ns0', [
      paragraphWithPrefix('ns0', 'SIGNATURE PAGE'),
      paragraphWithPrefix('ns0', '\\s1\\Signature: _________________________________'),
    ]);

    await expect(
      validateDocusignDocxAnchorPlacement(bytes, [anchor('signature')], 'Sample.docx'),
    ).rejects.toThrow('on or before the visible field label');
  });
});
