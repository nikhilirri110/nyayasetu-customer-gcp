import { describe, it, expect } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import {
  remarkInlineCitations,
  extractCitationUrls,
  stripCitationMarkers,
  isCitationLink,
} from '@/lib/citations/remark-inline-citations';
import { sourceLabel, sourceTitle } from '@/lib/citations/source-labels';

/** Run text through remark-parse + our plugin, return the transformed mdast tree. */
async function parse(text: string): Promise<any> {
  const proc = unified().use(remarkParse).use(remarkInlineCitations);
  const mdast = proc.parse(text);
  return (await proc.run(mdast)) as any;
}

/** Same, but WITH remark-gfm — which is how streamdown actually runs (GFM
 *  autolinks bare URLs, splitting a [[@url]] marker into text("[[@"), link(url),
 *  text("]]")). This is the real-world path, so the bracket-strip fix is tested
 *  against it. */
async function parseGfm(text: string): Promise<any> {
  const proc = unified().use(remarkParse).use(remarkInlineCitations).use(remarkGfm);
  const mdast = proc.parse(text);
  return (await proc.run(mdast)) as any;
}

/** Collect all link nodes from the tree (flattened). */
function links(tree: any): any[] {
  const out: any[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'link') out.push(n);
    if (Array.isArray(n.children)) n.children.forEach(walk);
  };
  walk(tree);
  return out;
}

describe('remarkInlineCitations', () => {
  it('rewrites a [[@url]] marker into a citation link node', async () => {
    const tree = await parse('A claim.[[@https://www.courtlistener.com/opinion/1/x/]]');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(ls[0].url).toBe('https://www.courtlistener.com/opinion/1/x/');
    expect(isCitationLink(ls[0])).toBe(true);
    // surrounding text is preserved as separate text nodes
    const para = (tree.children[0] as any).children;
    expect(para[0]).toMatchObject({ type: 'text', value: 'A claim.' });
  });

  it('handles a marker mid-sentence (text before and after)', async () => {
    const tree = await parse('Lead-in [[@https://indiankanoon.org/doc/5/]] trailing.');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(ls[0].url).toBe('https://indiankanoon.org/doc/5/');
    const para = (tree.children[0] as any).children;
    expect(para[0]).toMatchObject({ type: 'text', value: 'Lead-in ' });
    expect(para[2]).toMatchObject({ type: 'text', value: ' trailing.' });
  });

  it('handles multiple markers in one paragraph', async () => {
    const tree = await parse('First.[[@https://a.com/1/]] Second.[[@https://b.com/2/]]');
    const ls = links(tree);
    expect(ls).toHaveLength(2);
    expect(ls.map((l) => l.url)).toEqual(['https://a.com/1/', 'https://b.com/2/']);
  });

  it('leaves normal markdown links untouched (not flagged as citations)', async () => {
    const tree = await parse('See [a normal link](https://example.com) and a citation [[@https://c.com/9/]].');
    const ls = links(tree);
    expect(ls).toHaveLength(2);
    const normal = ls.find((l) => l.url === 'https://example.com');
    const cite = ls.find((l) => l.url === 'https://c.com/9/');
    expect(isCitationLink(normal)).toBe(false);
    expect(isCitationLink(cite)).toBe(true);
  });

  it('passes text through unchanged when there is no marker', async () => {
    const tree = await parse('A plain answer with [a link](https://x.com) and no citations.');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(isCitationLink(ls[0])).toBe(false);
  });

  it('ignores [[@ ]] that does not contain a URL', async () => {
    const tree = await parse('Not a citation [[@not a url]] end.');
    expect(links(tree)).toHaveLength(0);
  });

  it('walks nested structures (list items, blockquotes)', async () => {
    const tree = await parse('- item one [[@https://x.com/1/]]\n- item two');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(isCitationLink(ls[0])).toBe(true);
  });

  it('turns a BARE CourtListener URL (no marker) into a citation link', async () => {
    const tree = await parse(
      'Tutrani held that a sudden stop can rebut.\nhttps://www.courtlistener.com/opinion/2214438/tutrani-v-county-of-suffolk/',
    );
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(ls[0].url).toBe('https://www.courtlistener.com/opinion/2214438/tutrani-v-county-of-suffolk/');
    expect(isCitationLink(ls[0])).toBe(true);
  });

  it('turns a bare Indian Kanoon doc URL into a citation', async () => {
    const tree = await parse('See https://indiankanoon.org/doc/1695013/ for the holding.');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(isCitationLink(ls[0])).toBe(true);
    expect(ls[0].url).toBe('https://indiankanoon.org/doc/1695013/');
  });

  it('turns a bare India Code show-data URL into a citation', async () => {
    const tree = await parse('Section 302 text at https://www.indiacode.nic.in/show-data?actid=X&orderno=302');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(isCitationLink(ls[0])).toBe(true);
  });

  it('does NOT turn an arbitrary non-source URL into a citation', async () => {
    const tree = await parse('Read https://example.com/post for general info, not a legal source.');
    const ls = links(tree);
    // example.com is not a known source domain → no citation flag, stays a plain link
    expect(ls.every((l) => !isCitationLink(l))).toBe(true);
  });

  it('flags a markdown link wrapping a source URL as a citation (the <url> autolink case)', async () => {
    const tree = await parse('See <https://www.courtlistener.com/opinion/2214438/x/> for the holding.');
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(isCitationLink(ls[0])).toBe(true);
    expect(ls[0].url).toBe('https://www.courtlistener.com/opinion/2214438/x/');
  });

  it('under GFM, strips the [[@ and ]] brackets that GFM autolinking leaves around a marker URL (the real bug)', async () => {
    // streamdown runs remark-gfm, which autolinks the bare URL INSIDE a
    // [[@https://…]] marker, splitting it into text("[[@"), link(url), text("]]").
    // Without the bracket-strip fix those brackets render as literal text in
    // the answer. This is the exact shape the model emits.
    const tree = await parseGfm(
      'Kelley — stopped at a red light. [[@https://www.courtlistener.com/opinion/10669386/kelley-v-verizon-servs-corp/]]',
    );
    const para = (tree.children[0] as any).children;
    // No leftover bracket text fragments:
    expect(para.some((c: any) => c.type === 'text' && c.value.includes('[[@'))).toBe(false);
    expect(para.some((c: any) => c.type === 'text' && c.value.includes(']]'))).toBe(false);
    // The prose is intact, the citation link is flagged.
    const ls = links(tree);
    expect(ls).toHaveLength(1);
    expect(isCitationLink(ls[0])).toBe(true);
    expect(para[0]).toMatchObject({ type: 'text', value: 'Kelley — stopped at a red light.' });
  });

  it('under GFM, handles consecutive [[@url]] markers in one paragraph', async () => {
    const tree = await parseGfm(
      'First.[[@https://www.courtlistener.com/opinion/1/a/]] Second.[[@https://www.courtlistener.com/opinion/2/b/]]',
    );
    const para = (tree.children[0] as any).children;
    expect(para.some((c: any) => c.type === 'text' && c.value.includes('[[@'))).toBe(false);
    expect(para.some((c: any) => c.type === 'text' && c.value.includes(']]'))).toBe(false);
    expect(links(tree).filter((l) => isCitationLink(l))).toHaveLength(2);
  });
});

describe('extractCitationUrls', () => {
  it('returns ordered, de-duplicated URLs by first appearance', () => {
    const text = 'A.[[@https://a.com/1/]] B.[[@https://b.com/2/]] C.[[@https://a.com/1/]]';
    expect(extractCitationUrls(text)).toEqual(['https://a.com/1/', 'https://b.com/2/']);
  });

  it('returns [] when there are no markers', () => {
    expect(extractCitationUrls('plain text, no citations')).toEqual([]);
  });

  it('ignores [[@ ]] without a URL', () => {
    expect(extractCitationUrls('see [[@something]]')).toEqual([]);
  });

  it('extracts BARE source URLs (no marker), de-duped and ordered', () => {
    const text =
      'Tutrani — https://www.courtlistener.com/opinion/2214438/x/\n' +
      'Chowdhury — https://www.courtlistener.com/opinion/10304272/y/\n' +
      'Again Tutrani: https://www.courtlistener.com/opinion/2214438/x/';
    expect(extractCitationUrls(text)).toEqual([
      'https://www.courtlistener.com/opinion/2214438/x/',
      'https://www.courtlistener.com/opinion/10304272/y/',
    ]);
  });

  it('extracts both marker and bare forms together', () => {
    const text = 'Marker [[@https://indiankanoon.org/doc/1/]] and bare https://www.courtlistener.com/opinion/2/x/';
    expect(extractCitationUrls(text)).toEqual([
      'https://indiankanoon.org/doc/1/',
      'https://www.courtlistener.com/opinion/2/x/',
    ]);
  });

  it('does not extract non-source URLs', () => {
    expect(extractCitationUrls('see https://example.com/post')).toEqual([]);
  });
});

describe('stripCitationMarkers', () => {
  it('removes markers, leaving prose intact', () => {
    expect(stripCitationMarkers('A claim.[[@https://x.com/1/]] More.')).toBe('A claim. More.');
  });
  it('is a no-op without markers', () => {
    expect(stripCitationMarkers('plain text')).toBe('plain text');
  });
});

describe('sourceLabel', () => {
  it('maps known legal-research domains to product names', () => {
    expect(sourceLabel('https://www.courtlistener.com/opinion/1/x/')).toBe('CourtListener');
    expect(sourceLabel('https://indiankanoon.org/doc/5/')).toBe('Indian Kanoon');
    expect(sourceLabel('https://www.indiacode.nic.in/show-data?actid=X')).toBe('India Code');
  });
  it('falls back to the bare hostname (no www.) for other sources', () => {
    expect(sourceLabel('https://dmv.ny.gov/fees')).toBe('dmv.ny.gov');
    expect(sourceLabel('https://example.com/page')).toBe('example.com');
  });
  it('returns the input unchanged for a malformed URL', () => {
    expect(sourceLabel('not a url')).toBe('not a url');
  });
  it('sourceTitle matches sourceLabel', () => {
    expect(sourceTitle('https://indiankanoon.org/doc/5/')).toBe('Indian Kanoon');
  });
});