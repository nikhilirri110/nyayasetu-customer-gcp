import { describe, expect, it } from 'vitest';
import { chunkDocument, citeChunk, estimateTokens, type PageText } from '../src/retrieval/chunker.js';

/**
 * The chunker's job is not "split text into pieces" — it is "produce passages a
 * lawyer can cite". These tests are about that: does a clause stay whole, does
 * the address survive, and does a page-straddling clause report both pages.
 */

const CONTRACT: PageText[] = [
  {
    page: 1,
    text: [
      'MASTER SERVICES AGREEMENT',
      '',
      'ARTICLE 1 — DEFINITIONS',
      '',
      '"Affiliate" means any entity that directly or indirectly controls, is controlled by, or is under common control with a Party.',
      '"Confidential Information" means all non-public information disclosed by one Party to the other, whether orally or in writing.',
      '',
      'ARTICLE 2 — SERVICES',
      '',
      '2.1 Provider shall perform the Services described in each Statement of Work with reasonable skill and care.',
      '2.2 Provider may subcontract any part of the Services only with the prior written consent of Customer.',
    ].join('\n'),
  },
  {
    page: 2,
    text: [
      'ARTICLE 5 — LIMITATION OF LIABILITY',
      '',
      '5.1 Neither Party shall be liable for any indirect, consequential, special or punitive damages arising out of this Agreement.',
      '5.3 Limitations',
      '(a) The aggregate liability of either Party shall not exceed the fees paid in the twelve months preceding the claim.',
      '(b) Nothing in this Agreement limits liability for death or personal injury caused by negligence, or for fraud.',
    ].join('\n'),
  },
];

describe('chunkDocument', () => {
  it('produces passages that carry their clause path', () => {
    const chunks = chunkDocument(CONTRACT);
    expect(chunks.length).toBeGreaterThan(1);
    // Every chunk must be addressable — an unaddressed passage cannot be cited,
    // which defeats the point of passage retrieval.
    for (const chunk of chunks) {
      expect(chunk.heading.length).toBeGreaterThan(0);
      expect(chunk.pageFrom).toBeGreaterThan(0);
      expect(chunk.pageTo).toBeGreaterThanOrEqual(chunk.pageFrom);
    }
  });

  it('nests the clause path so a subclause knows its article', () => {
    const chunks = chunkDocument(CONTRACT);
    const chunk = chunks.find((c) => c.text.includes('death or personal injury'));
    expect(chunk).toBeDefined();
    // Article 5's clauses pack into one chunk, so it is addressed as a SPAN:
    // it starts at 5.1 and ends at 5.3(b), and both ends carry the article.
    expect(chunk!.heading).toContain('ARTICLE 5');
    expect(chunk!.heading).toContain('5.1');
    expect(chunk!.headingEnd).toContain('5.3');
    expect(chunk!.headingEnd).toContain('(b)');
  });

  it('cites a packed chunk as the range it actually covers', () => {
    const chunks = chunkDocument(CONTRACT);
    const chunk = chunks.find((c) => c.text.includes('death or personal injury'))!;
    // Naming only the first clause would send a reader to §5.1 for wording that
    // lives in §5.3(b) — the exact failure passage citations exist to prevent.
    expect(citeChunk('MSA', chunk)).toBe('MSA, §5.1-5.3(b), p.2');
  });

  it('does not let an article banner become the head of the next chunk', () => {
    const chunks = chunkDocument(CONTRACT);
    // "ARTICLE 2 — SERVICES" is an address, not a passage; nothing should be
    // cited to it when the operative text is 2.1.
    const services = chunks.find((c) => c.text.includes('reasonable skill and care'))!;
    expect(services.heading).toContain('2.1');
  });

  it('keeps a defined term as its own passage', () => {
    const chunks = chunkDocument(CONTRACT);
    const affiliate = chunks.filter((c) => c.text.includes('"Affiliate" means'));
    expect(affiliate).toHaveLength(1);
    // A definition must NOT be swept into the neighbouring definition — the
    // whole reason definitions are chunked one per term is that they are
    // referenced individually from hundreds of clauses away.
    expect(affiliate[0].text).not.toContain('Confidential Information');
  });

  it('records the right page for a passage on page two', () => {
    const chunks = chunkDocument(CONTRACT);
    const liability = chunks.find((c) => c.text.includes('indirect, consequential'));
    expect(liability?.pageFrom).toBe(2);
  });

  it('reports page 0 for an unpaginated format instead of inventing page 1', () => {
    const chunks = chunkDocument([{ page: 0, text: '1. The Tenant shall pay the Rent monthly in advance.' }]);
    expect(chunks[0].pageFrom).toBe(0);
    expect(citeChunk('Lease.docx', chunks[0])).not.toContain('p.');
  });

  it('splits a single over-long clause on sentence boundaries', () => {
    const sentence = 'The Indemnifying Party shall defend and hold harmless the Indemnified Party. ';
    const chunks = chunkDocument([{ page: 1, text: `7.1 ${sentence.repeat(60)}` }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // maxTokens is 520; allow the heading prefix on top of it.
      expect(chunk.tokenCount).toBeLessThan(700);
    }
  });

  it('merges a runt line forward rather than emitting it alone', () => {
    const chunks = chunkDocument([
      { page: 1, text: ['3. TERM', '(a)', 'This Agreement commences on the Effective Date and continues for three years.'].join('\n') },
    ]);
    for (const chunk of chunks) {
      expect(chunk.text.replace(/\[.*?\]\n/, '').trim().length).toBeGreaterThan(3);
    }
  });

  it('returns nothing for empty input rather than one empty chunk', () => {
    expect(chunkDocument([])).toEqual([]);
    expect(chunkDocument([{ page: 1, text: '   \n  \n' }])).toEqual([]);
  });
});

describe('citeChunk', () => {
  it('renders the compact form a lawyer would write', () => {
    expect(
      citeChunk('Master Services Agreement', {
        heading: 'ARTICLE 5 — LIMITATION OF LIABILITY > 5.3 > (b)',
        pageFrom: 12,
        pageTo: 12,
      }),
    ).toBe('Master Services Agreement, §5.3(b), p.12');
  });

  it('shows a page range when a clause straddles a break', () => {
    expect(citeChunk('Deed', { heading: '4.2', pageFrom: 7, pageTo: 8 })).toBe('Deed, §4.2, pp.7-8');
  });

  it('falls back to the heading text when there is no clause number', () => {
    expect(citeChunk('Memo', { heading: 'RECITALS', pageFrom: 1, pageTo: 1 })).toBe('Memo, RECITALS, p.1');
  });
});

describe('estimateTokens', () => {
  it('over-estimates slightly, which is the safe direction for a budget', () => {
    expect(estimateTokens('a'.repeat(400))).toBe(100);
    expect(estimateTokens('')).toBe(0);
  });
});
