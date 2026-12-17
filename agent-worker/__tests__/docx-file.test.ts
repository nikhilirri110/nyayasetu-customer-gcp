import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { openDocx, writeDocx, looksLikeZip, entryNames, mediaBytes, DOCUMENT_PART } from '../src/lib/docx-file.js';
import { parseParagraphs, projectDocument, diffProjection, applyTrackedChanges } from '../src/lib/docx-projection.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function documentXml(...texts: string[]): string {
  const paras = texts.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${paras}</w:body></w:document>`;
}

/** Deterministic pseudo-image bytes — stands in for embedded media. */
function fakeImage(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (i * 31 + seed * 17) % 251;
  return out;
}

/**
 * Build a .docx whose bytes are overwhelmingly media — the shape of a real large
 * Word file, where document.xml is a rounding error next to word/media/.
 */
async function buildDocx(opts: { texts: string[]; mediaCount?: number; mediaSize?: number }): Promise<{
  buffer: Uint8Array;
  media: Map<string, Uint8Array>;
}> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships/>');
  zip.file(DOCUMENT_PART, documentXml(...opts.texts));
  zip.file('word/styles.xml', '<?xml version="1.0"?><w:styles ' + NS + '><w:style w:styleId="Heading1"/></w:styles>');
  zip.file('word/numbering.xml', '<?xml version="1.0"?><w:numbering ' + NS + '/>');
  zip.file('word/footer1.xml', '<?xml version="1.0"?><w:ftr ' + NS + '><w:p><w:r><w:t>Page footer</w:t></w:r></w:p></w:ftr>');
  zip.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties/>');

  const media = new Map<string, Uint8Array>();
  const count = opts.mediaCount ?? 3;
  const size = opts.mediaSize ?? 4096;
  for (let i = 1; i <= count; i++) {
    const name = `word/media/image${i}.png`;
    const bytes = fakeImage(size, i);
    media.set(name, bytes);
    zip.file(name, bytes);
  }

  const buffer = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { buffer, media };
}

describe('looksLikeZip', () => {
  it('accepts a real ZIP header', async () => {
    const { buffer } = await buildDocx({ texts: ['Hello'] });
    expect(looksLikeZip(buffer)).toBe(true);
  });

  it('rejects a non-ZIP payload', () => {
    expect(looksLikeZip(new TextEncoder().encode('{"rtf": true}'))).toBe(false);
    expect(looksLikeZip(new Uint8Array([1, 2]))).toBe(false);
  });
});

describe('openDocx', () => {
  it('reads the document part', async () => {
    const { buffer } = await buildDocx({ texts: ['First', 'Second'] });
    const container = await openDocx(buffer);
    expect(container.documentXml).toContain('<w:t>First</w:t>');
  });

  it('explains that a non-ZIP file is not a .docx', async () => {
    await expect(openDocx(new TextEncoder().encode('plain text'))).rejects.toThrow(/not a \.docx/);
  });

  it('explains when the ZIP has no document part', async () => {
    const zip = new JSZip();
    zip.file('content.xml', '<office/>'); // an .odt, say
    const buffer = await zip.generateAsync({ type: 'uint8array' });
    await expect(openDocx(buffer)).rejects.toThrow(/no word\/document\.xml/);
  });
});

describe('writeDocx — container fidelity', () => {
  it('preserves every embedded media file byte-for-byte through an edit', async () => {
    const { buffer, media } = await buildDocx({
      texts: ['The contract was signed.', 'Unchanged paragraph.'],
      mediaCount: 4,
      mediaSize: 64 * 1024,
    });

    const container = await openDocx(buffer);
    const paragraphs = parseParagraphs(container.documentXml);
    const edits = diffProjection(
      paragraphs,
      projectDocument(container.documentXml).replace('The contract was signed.', 'The contract was executed.'),
    );
    const { xml: editedXml, applied } = applyTrackedChanges(container.documentXml, edits, {
      date: '2026-07-31T00:00:00Z',
    });
    expect(applied).toBe(1);

    const out = await writeDocx(container, editedXml);
    const reopened = await JSZip.loadAsync(out);

    for (const [name, original] of media) {
      const roundTripped = await reopened.file(name)!.async('uint8array');
      expect(Array.from(roundTripped)).toEqual(Array.from(original));
    }
  });

  it('preserves styles, numbering and footers, which mammoth re-generation drops', async () => {
    const { buffer } = await buildDocx({ texts: ['Body text'] });
    const container = await openDocx(buffer);
    const out = await writeDocx(container, container.documentXml.replace('Body text', 'Edited text'));
    const reopened = await JSZip.loadAsync(out);

    expect(await reopened.file('word/styles.xml')!.async('string')).toContain('Heading1');
    expect(await reopened.file('word/numbering.xml')!.async('string')).toContain('w:numbering');
    expect(await reopened.file('word/footer1.xml')!.async('string')).toContain('Page footer');
  });

  it('keeps the full entry list — nothing is dropped or added but the edit', async () => {
    const { buffer } = await buildDocx({ texts: ['Body'] });
    const container = await openDocx(buffer);
    const before = entryNames(container.zip);

    const out = await writeDocx(container, container.documentXml);
    const after = entryNames(await JSZip.loadAsync(out));

    expect(after).toEqual(before);
  });

  it('round-trips an unchanged document to identical part contents', async () => {
    const { buffer } = await buildDocx({ texts: ['Alpha', 'Beta'] });
    const container = await openDocx(buffer);
    const originalXml = container.documentXml;

    const out = await writeDocx(container, originalXml);
    const reopened = await JSZip.loadAsync(out);

    expect(await reopened.file(DOCUMENT_PART)!.async('string')).toBe(originalXml);
  });

  it('writes a container Word can reopen and re-edit', async () => {
    const { buffer } = await buildDocx({ texts: ['One', 'Two'] });

    // First edit.
    let container = await openDocx(buffer);
    let edits = diffProjection(
      parseParagraphs(container.documentXml),
      projectDocument(container.documentXml).replace('¶p001\tOne', '¶p001\tFirst'),
    );
    let out = await writeDocx(container, applyTrackedChanges(container.documentXml, edits, { date: '2026-07-31T00:00:00Z' }).xml);

    // Reopen the OUTPUT and edit again — the second pass must see the accepted text
    // of the first insertion, and must not collide with its revision ids.
    container = await openDocx(out);
    const paragraphs = parseParagraphs(container.documentXml);
    expect(paragraphs[0].text).toBe('First');

    edits = diffProjection(paragraphs, projectDocument(container.documentXml).replace('¶p002\tTwo', '¶p002\tSecond'));
    const second = applyTrackedChanges(container.documentXml, edits, { date: '2026-07-31T00:00:00Z' });
    expect(second.applied).toBe(1);

    const ids = [...second.xml.matchAll(/\sw:id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length); // no duplicate revision ids
  });
});

describe('mediaBytes', () => {
  it('reports where a large document’s size actually lives', async () => {
    const { buffer } = await buildDocx({ texts: ['Short text'], mediaCount: 4, mediaSize: 128 * 1024 });
    const container = await openDocx(buffer);

    const media = await mediaBytes(container.zip);
    expect(media).toBe(4 * 128 * 1024);
    // The premise of the whole design: the text is a rounding error next to media.
    expect(container.documentXml.length).toBeLessThan(media / 100);
  });
});
