import { describe, it, expect } from 'vitest';
import {
  parseParagraphs,
  paragraphText,
  projectDocument,
  parseProjection,
  diffProjection,
  applyTrackedChanges,
  nextRevisionId,
  anchorFor,
} from '../src/lib/docx-projection.js';

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** Wrap paragraph XML in a minimal but realistic document part. */
function doc(...paragraphs: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${paragraphs.join('')}</w:body></w:document>`;
}

/** A plain paragraph with one run. */
function p(text: string, opts: { pPr?: string; rPr?: string } = {}): string {
  return `<w:p>${opts.pPr ?? ''}<w:r>${opts.rPr ?? ''}<w:t>${text}</w:t></w:r></w:p>`;
}

describe('parseParagraphs', () => {
  it('finds paragraphs in document order with stable anchors', () => {
    const xml = doc(p('First'), p('Second'), p('Third'));
    const paragraphs = parseParagraphs(xml);

    expect(paragraphs.map((x) => x.anchor)).toEqual(['p001', 'p002', 'p003']);
    expect(paragraphs.map((x) => x.text)).toEqual(['First', 'Second', 'Third']);
  });

  it('records offsets that slice back to the exact paragraph XML', () => {
    const xml = doc(p('Alpha'), p('Beta'));
    const [first] = parseParagraphs(xml);
    expect(xml.slice(first.start, first.end)).toBe(p('Alpha'));
  });

  it('handles the self-closing empty-paragraph form', () => {
    const xml = doc(p('Before'), '<w:p/>', p('After'));
    const paragraphs = parseParagraphs(xml);
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[1].text).toBe('');
  });

  it('keeps empty paragraphs so anchors track paragraph ordinals', () => {
    const xml = doc(p('One'), '<w:p></w:p>', p('Two'));
    expect(parseParagraphs(xml).map((x) => x.text)).toEqual(['One', '', 'Two']);
  });

  it('does not mis-pair nested paragraphs inside a text box', () => {
    // A text box nests a full paragraph inside a run of an outer paragraph.
    const inner = p('Inside the box');
    const outer = `<w:p><w:r><w:pict><w:txbxContent>${inner}</w:txbxContent></w:pict></w:r></w:p>`;
    const xml = doc(outer, p('After'));

    const paragraphs = parseParagraphs(xml);
    // Outer, inner, then the following paragraph — all three, in document order.
    expect(paragraphs).toHaveLength(3);
    expect(xml.slice(paragraphs[0].start, paragraphs[0].end)).toBe(outer);
    expect(paragraphs[1].text).toBe('Inside the box');
    expect(paragraphs[2].text).toBe('After');
  });

  it('reads paragraphs inside table cells', () => {
    const cell = `<w:tbl><w:tr><w:tc>${p('Cell A')}</w:tc><w:tc>${p('Cell B')}</w:tc></w:tr></w:tbl>`;
    const paragraphs = parseParagraphs(doc(cell));
    expect(paragraphs.map((x) => x.text)).toEqual(['Cell A', 'Cell B']);
  });

  it('is not confused by elements whose name merely starts with w:p', () => {
    // <w:pPr> and <w:pStyle> must not be mistaken for paragraph tags.
    const xml = doc(p('Styled', { pPr: '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' }));
    const paragraphs = parseParagraphs(xml);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].text).toBe('Styled');
  });
});

describe('paragraphText', () => {
  it('concatenates split runs into one sentence', () => {
    // Word routinely splits a sentence across runs.
    const split = '<w:p><w:r><w:t>Defendant </w:t></w:r><w:r><w:t>breached</w:t></w:r><w:r><w:t> the contract.</w:t></w:r></w:p>';
    expect(paragraphText(split)).toBe('Defendant breached the contract.');
  });

  it('preserves whitespace declared with xml:space', () => {
    const xml = '<w:p><w:r><w:t xml:space="preserve">  leading</w:t></w:r></w:p>';
    expect(paragraphText(xml)).toBe('  leading');
  });

  it('renders tabs and breaks', () => {
    const xml = '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p>';
    expect(paragraphText(xml)).toBe('A\tB\nC');
  });

  it('unescapes XML entities', () => {
    const xml = '<w:p><w:r><w:t>Smith &amp; Co. &lt;counsel&gt;</w:t></w:r></w:p>';
    expect(paragraphText(xml)).toBe('Smith & Co. <counsel>');
  });

  it('excludes already-deleted content but includes insertions', () => {
    const xml =
      '<w:p>' +
      '<w:del w:id="1" w:author="X" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>gone </w:delText></w:r></w:del>' +
      '<w:ins w:id="2" w:author="X" w:date="2026-01-01T00:00:00Z"><w:r><w:t>kept</w:t></w:r></w:ins>' +
      '</w:p>';
    expect(paragraphText(xml)).toBe('kept');
  });
});

describe('projection round-trip', () => {
  it('parses back exactly what it projected', () => {
    const xml = doc(p('First paragraph'), p('Second paragraph'), '<w:p/>');
    const parsed = parseProjection(projectDocument(xml));

    expect(parsed.get('p001')).toBe('First paragraph');
    expect(parsed.get('p002')).toBe('Second paragraph');
    expect(parsed.get('p003')).toBe('');
  });

  it('round-trips tabs and newlines through the escape encoding', () => {
    const xml = '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p>';
    const parsed = parseProjection(projectDocument(doc(xml)));
    expect(parsed.get('p001')).toBe('A\tB\nC');
  });

  it('round-trips a literal backslash-n without turning it into a newline', () => {
    const xml = '<w:p><w:r><w:t xml:space="preserve">path\\name</w:t></w:r></w:p>';
    const parsed = parseProjection(projectDocument(doc(xml)));
    expect(parsed.get('p001')).toBe('path\\name');
  });

  it('keeps one paragraph on one line so a line edit cannot merge two', () => {
    const xml = doc('<w:p><w:r><w:t>A</w:t><w:br/><w:t>B</w:t></w:r></w:p>', p('Next'));
    const anchored = projectDocument(xml).split('\n').filter((l) => l.startsWith('¶'));
    expect(anchored).toHaveLength(2);
  });

  it('ignores comment and blank lines when parsing', () => {
    const parsed = parseProjection('# a comment\n\n¶p001\tReal text\n');
    expect(parsed.size).toBe(1);
    expect(parsed.get('p001')).toBe('Real text');
  });
});

describe('diffProjection', () => {
  const xml = doc(p('Original one'), p('Original two'), p('Original three'));
  const paragraphs = parseParagraphs(xml);

  it('reports only genuinely changed paragraphs', () => {
    const edited = projectDocument(xml).replace('Original two', 'Rewritten two');
    const edits = diffProjection(paragraphs, edited);

    expect(edits).toHaveLength(1);
    expect(edits[0]).toEqual({ anchor: 'p002', kind: 'replace', text: 'Rewritten two' });
  });

  it('returns nothing when the projection is unchanged', () => {
    expect(diffProjection(paragraphs, projectDocument(xml))).toEqual([]);
  });

  it('treats a cleared paragraph as a delete', () => {
    const edited = projectDocument(xml).replace('¶p002\tOriginal two', '¶p002\t');
    const edits = diffProjection(paragraphs, edited);
    expect(edits).toEqual([{ anchor: 'p002', kind: 'delete', text: '' }]);
  });

  it('does NOT delete paragraphs missing from a truncated projection', () => {
    // A partially written file must never silently destroy the rest of the doc.
    const truncated = '¶p001\tOriginal one\n';
    expect(diffProjection(paragraphs, truncated)).toEqual([]);
  });
});

describe('applyTrackedChanges', () => {
  const xml = doc(p('The contract was signed.'), p('Second paragraph.'));
  const paragraphs = parseParagraphs(xml);

  function applyOne(text: string) {
    const edits = diffProjection(paragraphs, projectDocument(xml).replace('The contract was signed.', text));
    return applyTrackedChanges(xml, edits, { author: 'LISA', date: '2026-07-31T00:00:00Z' });
  }

  it('is a no-op when there are no edits', () => {
    const result = applyTrackedChanges(xml, [], {});
    expect(result.xml).toBe(xml);
    expect(result.applied).toBe(0);
  });

  it('wraps the original text in w:del and the new text in w:ins', () => {
    const { xml: out, applied } = applyOne('The contract was executed.');

    expect(applied).toBe(1);
    expect(out).toContain('<w:del w:id="1" w:author="LISA" w:date="2026-07-31T00:00:00Z">');
    expect(out).toContain('<w:delText>The contract was signed.</w:delText>');
    expect(out).toContain('<w:ins w:id="2" w:author="LISA" w:date="2026-07-31T00:00:00Z">');
    expect(out).toContain('<w:t xml:space="preserve">The contract was executed.</w:t>');
  });

  it('rewrites w:t as w:delText, which OOXML requires inside w:del', () => {
    const { xml: out } = applyOne('Changed.');
    const deleted = /<w:del [^>]*>([\s\S]*?)<\/w:del>/.exec(out)![1];
    expect(deleted).toContain('<w:delText>');
    expect(deleted).not.toContain('<w:t>');
  });

  it('leaves every untouched paragraph byte-identical', () => {
    const { xml: out } = applyOne('Changed.');
    expect(out).toContain(p('Second paragraph.'));
  });

  it('preserves the paragraph properties block, unwrapped and first', () => {
    const styled = doc(p('Heading text', { pPr: '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' }));
    const edits = diffProjection(parseParagraphs(styled), projectDocument(styled).replace('Heading text', 'New heading'));
    const { xml: out } = applyTrackedChanges(styled, edits, { date: '2026-07-31T00:00:00Z' });

    // pPr must sit immediately after the paragraph open tag, outside any revision.
    expect(out).toContain('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:del ');
  });

  it('still hoists pPr when range markup precedes it', () => {
    // Word writes the _GoBack cursor bookmark ahead of <w:pPr> whenever the cursor
    // sat at the start of the paragraph, and Google Docs/LibreOffice exports emit
    // <w:proofErr/> there. Missing it wrapped <w:pPr> in <w:del>, which is invalid
    // OOXML (Word offers to repair the file) and lost the heading's style.
    const lead =
      '<w:p><w:bookmarkStart w:id="0" w:name="_GoBack"/><w:proofErr w:type="spellStart"/>' +
      '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' +
      '<w:r><w:t>Heading text</w:t></w:r></w:p>';
    const xml = doc(lead);
    const edits = diffProjection(parseParagraphs(xml), projectDocument(xml).replace('Heading text', 'New heading'));
    const { xml: out } = applyTrackedChanges(xml, edits, { date: '2026-07-31T00:00:00Z' });

    expect(out).toContain('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>');
    // The style block must be outside the revision, and the markup that preceded it
    // must survive rather than being dropped along the way.
    expect(/<w:del [^>]*>[\s\S]*?<w:pPr>/.test(out)).toBe(false);
    expect(out).toContain('w:name="_GoBack"');
    expect(out).toContain('<w:proofErr w:type="spellStart"/>');
  });

  it('leaves a pPr alone when it follows run content', () => {
    // Past a run this is not the paragraph's own properties block; hoisting it out
    // of nested content would change the document.
    const nested = '<w:p><w:r><w:t>Lead</w:t></w:r><w:pPr><w:pStyle w:val="Odd"/></w:pPr></w:p>';
    const xml = doc(nested);
    const edits = diffProjection(parseParagraphs(xml), projectDocument(xml).replace('Lead', 'Changed'));
    const { xml: out } = applyTrackedChanges(xml, edits, { date: '2026-07-31T00:00:00Z' });

    expect(out).not.toContain('<w:p><w:pPr><w:pStyle w:val="Odd"/></w:pPr>');
    expect(out).toContain('<w:pStyle w:val="Odd"/>');
  });

  it('carries the original run properties onto the inserted run', () => {
    const bold = doc(p('Bold text', { rPr: '<w:rPr><w:b/></w:rPr>' }));
    const edits = diffProjection(parseParagraphs(bold), projectDocument(bold).replace('Bold text', 'Still bold'));
    const { xml: out } = applyTrackedChanges(bold, edits, { date: '2026-07-31T00:00:00Z' });

    const inserted = /<w:ins [^>]*>([\s\S]*?)<\/w:ins>/.exec(out)![1];
    expect(inserted).toContain('<w:rPr><w:b/></w:rPr>');
  });

  it('emits only a deletion for a delete edit', () => {
    const { xml: out } = applyTrackedChanges(
      xml,
      [{ anchor: 'p001', kind: 'delete', text: '' }],
      { date: '2026-07-31T00:00:00Z' },
    );
    expect(out).toContain('<w:delText>The contract was signed.</w:delText>');
    expect(out).not.toContain('<w:ins ');
  });

  it('escapes XML metacharacters in inserted text', () => {
    const { xml: out } = applyOne('Smith & Co. <counsel> "quoted"');
    expect(out).toContain('Smith &amp; Co. &lt;counsel&gt; "quoted"');
    // The inserted run must still be well-formed around the escaped content.
    expect(out).toContain('<w:t xml:space="preserve">Smith &amp; Co. &lt;counsel&gt; "quoted"</w:t>');
  });

  it('applies multiple edits without corrupting each other’s offsets', () => {
    const three = doc(p('One'), p('Two'), p('Three'));
    const edited = projectDocument(three)
      .replace('¶p001\tOne', '¶p001\tFirst')
      .replace('¶p003\tThree', '¶p003\tThird');
    const edits = diffProjection(parseParagraphs(three), edited);
    const { xml: out, applied } = applyTrackedChanges(three, edits, { date: '2026-07-31T00:00:00Z' });

    expect(applied).toBe(2);
    expect(out).toContain('<w:t xml:space="preserve">First</w:t>');
    expect(out).toContain('<w:t xml:space="preserve">Third</w:t>');
    // The middle paragraph, which was not edited, is untouched.
    expect(out).toContain(p('Two'));
  });

  it('never reuses a revision id already present in the document', () => {
    const existing = doc(
      '<w:p><w:ins w:id="500" w:author="Someone" w:date="2026-01-01T00:00:00Z"><w:r><w:t>Prior edit</w:t></w:r></w:ins></w:p>',
    );
    expect(nextRevisionId(existing)).toBe(501);

    const edits = diffProjection(parseParagraphs(existing), projectDocument(existing).replace('Prior edit', 'Newer edit'));
    const { xml: out } = applyTrackedChanges(existing, edits, { date: '2026-07-31T00:00:00Z' });

    expect(out).toContain('w:id="501"');
    expect(out).toContain('w:id="502"');
  });

  it('reports anchors it could not resolve instead of failing the whole edit', () => {
    const { applied, skipped } = applyTrackedChanges(
      xml,
      [
        { anchor: 'p001', kind: 'replace', text: 'Fine' },
        { anchor: 'p999', kind: 'replace', text: 'Nowhere' },
      ],
      { date: '2026-07-31T00:00:00Z' },
    );
    expect(applied).toBe(1);
    expect(skipped).toEqual(['p999']);
  });

  it('produces balanced w:del and w:ins tags', () => {
    const { xml: out } = applyOne('Balanced check.');
    const count = (re: RegExp) => (out.match(re) || []).length;
    expect(count(/<w:del /g)).toBe(count(/<\/w:del>/g));
    expect(count(/<w:ins /g)).toBe(count(/<\/w:ins>/g));
  });
});

describe('anchorFor', () => {
  it('zero-pads so anchors sort lexically in document order', () => {
    expect(anchorFor(0)).toBe('p001');
    expect(anchorFor(9)).toBe('p010');
    expect([anchorFor(1), anchorFor(10)].sort()).toEqual(['p002', 'p011']);
  });
});

describe('inserting new paragraphs (anchor+N)', () => {
  it('round-trips an unchanged projection with no edits', () => {
    const xml = doc(p('Alpha'), p('Beta'));
    expect(diffProjection(parseParagraphs(xml), projectDocument(xml))).toEqual([]);
  });

  it('emits an insert for a new paragraph added after an existing anchor', () => {
    const xml = doc(p('Alpha'), p('Beta'));
    const edited = projectDocument(xml).trimEnd() + '\n¶p001+1\tInserted\n';
    const edits = diffProjection(parseParagraphs(xml), edited);

    expect(edits).toEqual([{ anchor: 'p001+1', kind: 'insert', after: 'p001', text: 'Inserted' }]);
  });

  it('applies an insert as a new tracked-inserted paragraph after its anchor', () => {
    const xml = doc(p('Alpha'), p('Beta'));
    const { xml: out, applied, skipped } = applyTrackedChanges(
      xml,
      [{ anchor: 'p001+1', kind: 'insert', after: 'p001', text: 'Inserted' }],
      { author: 'LISA' },
    );

    expect(applied).toBe(1);
    expect(skipped).toEqual([]);
    // The new paragraph exists, is marked as an insertion, and sits between the two.
    const paragraphs = parseParagraphs(out);
    expect(paragraphs.map((x) => x.text)).toEqual(['Alpha', 'Inserted', 'Beta']);
    expect(out).toContain('<w:ins ');
    // Original paragraphs are untouched — an insert must not restate them.
    expect(out).toContain(p('Alpha'));
    expect(out).toContain(p('Beta'));
  });

  it('keeps multiple inserts after the same anchor in order', () => {
    const xml = doc(p('Alpha'), p('Beta'));
    const { xml: out, applied } = applyTrackedChanges(xml, [
      { anchor: 'p001+1', kind: 'insert', after: 'p001', text: 'One' },
      { anchor: 'p001+2', kind: 'insert', after: 'p001', text: 'Two' },
    ]);

    expect(applied).toBe(2);
    expect(parseParagraphs(out).map((x) => x.text)).toEqual(['Alpha', 'One', 'Two', 'Beta']);
  });

  it('combines an insert with a replace without disturbing offsets', () => {
    const xml = doc(p('Alpha'), p('Beta'), p('Gamma'));
    const { xml: out, applied } = applyTrackedChanges(xml, [
      { anchor: 'p003', kind: 'replace', text: 'Gamma edited' },
      { anchor: 'p001+1', kind: 'insert', after: 'p001', text: 'New' },
    ]);

    expect(applied).toBe(2);
    const texts = parseParagraphs(out).map((x) => x.text);
    expect(texts).toEqual(['Alpha', 'New', 'Beta', 'Gamma edited']);
  });

  it('skips an insert whose anchor does not exist', () => {
    const xml = doc(p('Alpha'));
    const { applied, skipped } = applyTrackedChanges(xml, [
      { anchor: 'p099+1', kind: 'insert', after: 'p099', text: 'Nowhere' },
    ]);
    expect(applied).toBe(0);
    expect(skipped).toEqual(['p099+1']);
  });

  it('ignores an insertion line left empty', () => {
    const xml = doc(p('Alpha'));
    const edited = projectDocument(xml).trimEnd() + '\n¶p001+1\t\n';
    expect(diffProjection(parseParagraphs(xml), edited)).toEqual([]);
  });

  it('reads an already-tracked document as its accepted view, so edits accumulate', () => {
    const xml = doc(p('Alpha'), p('Beta'));
    const { xml: once } = applyTrackedChanges(xml, [
      { anchor: 'p001+1', kind: 'insert', after: 'p001', text: 'Inserted' },
    ]);
    // Re-projecting the saved file must show the inserted paragraph as real content,
    // which is what lets a second edit round build on the first.
    expect(parseParagraphs(once).map((x) => x.text)).toEqual(['Alpha', 'Inserted', 'Beta']);
    expect(diffProjection(parseParagraphs(once), projectDocument(once))).toEqual([]);
  });
});
