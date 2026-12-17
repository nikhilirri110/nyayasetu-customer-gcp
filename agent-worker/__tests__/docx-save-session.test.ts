import { describe, it, expect } from 'vitest';
import {
  parseParagraphs,
  projectDocument,
  diffProjection,
  applyTrackedChanges,
} from '../src/lib/docx-projection.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const doc = (...ps: string[]) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${ps.join('')}</w:body></w:document>`;
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

/**
 * Mirrors what save_document_edits does per round: diff the edited projection
 * against the current baseline, apply it, then REBASE the baseline onto the
 * result. Before the rebase every round diffed the original, so round two
 * silently reverted round one.
 */
function editRound(baselineXml: string, edit: (projection: string) => string) {
  const edited = edit(projectDocument(baselineXml));
  const edits = diffProjection(parseParagraphs(baselineXml), edited);
  const { xml, applied } = applyTrackedChanges(baselineXml, edits, { author: 'LISA' });
  return { xml, applied };
}

describe('successive edit rounds accumulate', () => {
  it('keeps the first round’s change after a second, unrelated round', () => {
    const original = doc(p('Fee is $4,500.'), p('Termination clause.'));

    const first = editRound(original, (proj) => proj.replace('Fee is $4,500.', 'Fee is $5,200.'));
    expect(first.applied).toBe(1);
    expect(parseParagraphs(first.xml).map((x) => x.text)).toEqual([
      'Fee is $5,200.',
      'Termination clause.',
    ]);

    // Round two edits a DIFFERENT paragraph, starting from round one's output.
    const second = editRound(first.xml, (proj) =>
      proj.replace('Termination clause.', 'Termination clause, as amended.'),
    );
    expect(second.applied).toBe(1);

    const finalText = parseParagraphs(second.xml).map((x) => x.text);
    // The fee edit from round one must still be there.
    expect(finalText).toEqual(['Fee is $5,200.', 'Termination clause, as amended.']);
  });

  it('adds a new section without restating its neighbour', () => {
    const original = doc(p('Fee is $4,500.'), p('Termination clause.'));
    const { xml, applied } = editRound(
      original,
      (proj) => proj.trimEnd() + '\n¶p002+1\t5. Confidentiality\n¶p002+2\tBoth parties agree.\n',
    );

    expect(applied).toBe(2);
    expect(parseParagraphs(xml).map((x) => x.text)).toEqual([
      'Fee is $4,500.',
      'Termination clause.',
      '5. Confidentiality',
      'Both parties agree.',
    ]);
    // The neighbouring paragraph is untouched — no phantom tracked change on it.
    expect(xml).toContain(p('Termination clause.'));
  });

  it('an insert survives into the next round’s baseline', () => {
    const original = doc(p('Alpha'));
    const first = editRound(original, (proj) => proj.trimEnd() + '\n¶p001+1\tBeta\n');
    const second = editRound(first.xml, (proj) => proj.replace('Alpha', 'Alpha edited'));

    expect(parseParagraphs(second.xml).map((x) => x.text)).toEqual(['Alpha edited', 'Beta']);
  });
});
