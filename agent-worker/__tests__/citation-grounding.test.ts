/**
 * Semantic grounding check: a REAL, tool-fetched url can still be attached to
 * the wrong claim (misattribution) — the deterministic backstop (chat.ts's
 * stripUnverifiedCitations) only proves the url was fetched, not that its
 * content backs the specific claim next to it. These tests cover the pure
 * extraction helpers directly, and the end-to-end verifier with the SDK's
 * query() mocked (no real model call, no network).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractCitationsWithContext, buildSourceTextByUrl } from '../src/citation-grounding.js';

describe('extractCitationsWithContext', () => {
  it('returns nothing for text with no markers', () => {
    expect(extractCitationsWithContext('Just plain prose, no citations here.')).toEqual([]);
  });

  it('pairs a marker with its enclosing paragraph, marker stripped out', () => {
    const text =
      'Intro paragraph with no citation.\n\n' +
      'Section 166 lets the injured party file before the Tribunal.[[@https://www.indiacode.nic.in/x]]\n\n' +
      'Closing paragraph, also uncited.';
    const out = extractCitationsWithContext(text);
    expect(out).toEqual([
      {
        url: 'https://www.indiacode.nic.in/x',
        claimExcerpt: 'Section 166 lets the injured party file before the Tribunal.',
      },
    ]);
  });

  it('handles multiple markers across separate paragraphs', () => {
    const text =
      'Section 149 covers insurer settlement.[[@https://a.example/149]]\n\n' +
      'Section 166 covers who may apply.[[@https://a.example/166]]';
    const out = extractCitationsWithContext(text);
    expect(out.map((c) => c.url)).toEqual(['https://a.example/149', 'https://a.example/166']);
  });
});

describe('buildSourceTextByUrl', () => {
  it('maps a legal-research tool url to its full retrieved text', () => {
    const events = [
      { kind: 'tool_start', id: 't1', name: 'verify_indian_statute_section', input: {} },
      {
        kind: 'tool_end',
        id: 't1',
        output: 'India Code (official, https://www.indiacode.nic.in/show-data?actid=X&orderno=1) text of Section 166: who may apply...',
      },
    ];
    const map = buildSourceTextByUrl(events);
    expect(map.get('https://www.indiacode.nic.in/show-data?actid=X&orderno=1')).toContain('Section 166');
  });

  it('maps a WebFetch url from tool_start input, keyed to the tool_end output text', () => {
    const events = [
      { kind: 'tool_start', id: 't1', name: 'web_search', input: { url: 'https://www.ny.gov/fees', prompt: 'x' } },
      { kind: 'tool_end', id: 't1', output: 'The filing fee is $210 as of 2026.' },
    ];
    const map = buildSourceTextByUrl(events);
    expect(map.get('https://www.ny.gov/fees')).toBe('The filing fee is $210 as of 2026.');
  });
});

describe('resolveCitationVerifierModel', () => {
  const saved = process.env.CITATION_VERIFIER_MODEL;
  afterEach(() => {
    if (saved === undefined) delete process.env.CITATION_VERIFIER_MODEL;
    else process.env.CITATION_VERIFIER_MODEL = saved;
  });
  async function load(value?: string) {
    vi.resetModules();
    if (value === undefined) delete process.env.CITATION_VERIFIER_MODEL;
    else process.env.CITATION_VERIFIER_MODEL = value;
    return await import('../src/citation-grounding.js');
  }

  it('defaults to sonnet regardless of the run model', async () => {
    const { resolveCitationVerifierModel } = await load();
    expect(resolveCitationVerifierModel('claude-sonnet-5')).toBe('sonnet');
  });
  it('inherit resolves to the run model (top-level query has no SDK inherit)', async () => {
    const { resolveCitationVerifierModel } = await load('inherit');
    expect(resolveCitationVerifierModel('claude-haiku-4-5-20251001')).toBe('claude-haiku-4-5-20251001');
  });
});

describe('checkCitationGrounding (SDK query() mocked)', () => {
  afterEach(() => {
    vi.doUnmock('@anthropic-ai/claude-agent-sdk');
    vi.resetModules();
  });

  function mockQueryReturning(resultJson: string) {
    // Reset first: citation-grounding.js (and its static import of `query`
    // from the SDK) may already be cached — unmocked — from this file's
    // top-level import, or from a previous test in this block. Without this,
    // the dynamic import() below can resolve the already-cached, real-SDK
    // module and hang trying to reach a real API.
    vi.resetModules();
    vi.doMock('@anthropic-ai/claude-agent-sdk', () => ({
      query: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: 'result', subtype: 'success', result: resultJson, usage: {}, modelUsage: {} };
        },
      }),
    }));
  }

  it('flags a real-but-mismatched citation as unsupported and strips it via the caller', async () => {
    // Section 149 is about insurer settlement; the claim below is actually
    // about Section 166 (who may apply) — a real url, wrong claim.
    mockQueryReturning('{"verifications":[{"index":0,"supported":false,"reason":"source is about a different section"}]}');
    const { checkCitationGrounding } = await import('../src/citation-grounding.js');

    const url = 'https://www.indiacode.nic.in/show-data?actid=X&orderno=149';
    const text = `Only the injured person may apply for compensation before the Tribunal.[[@${url}]]`;
    const events = [
      { kind: 'tool_start', id: 't1', name: 'verify_indian_statute_section', input: {} },
      {
        kind: 'tool_end',
        id: 't1',
        output: `India Code (official, ${url}) text of Section 149: insurer settlement procedure — if the insurer makes a low offer...`,
      },
    ];

    const result = await checkCitationGrounding(text, events, 'claude-sonnet-5');
    expect(result.unsupportedUrls).toEqual(new Set([url]));
  });

  it('keeps a citation whose source genuinely supports the claim', async () => {
    mockQueryReturning('{"verifications":[{"index":0,"supported":true,"reason":"matches"}]}');
    const { checkCitationGrounding } = await import('../src/citation-grounding.js');

    const url = 'https://www.indiacode.nic.in/show-data?actid=X&orderno=166';
    const text = `Only the injured person may apply for compensation before the Tribunal.[[@${url}]]`;
    const events = [
      { kind: 'tool_start', id: 't1', name: 'verify_indian_statute_section', input: {} },
      {
        kind: 'tool_end',
        id: 't1',
        output: `India Code (official, ${url}) text of Section 166: the injured person may apply for compensation before the Tribunal...`,
      },
    ];

    const result = await checkCitationGrounding(text, events, 'claude-sonnet-5');
    expect(result.unsupportedUrls.size).toBe(0);
  });

  it('fails open on a malformed model response (never blocks or over-strips)', async () => {
    mockQueryReturning('not valid json at all');
    const { checkCitationGrounding } = await import('../src/citation-grounding.js');

    const url = 'https://www.indiacode.nic.in/show-data?actid=X&orderno=166';
    const text = `Section 166 covers who may apply.[[@${url}]]`;
    const events = [
      { kind: 'tool_start', id: 't1', name: 'verify_indian_statute_section', input: {} },
      { kind: 'tool_end', id: 't1', output: `India Code (official, ${url}) text of Section 166...` },
    ];

    const result = await checkCitationGrounding(text, events, 'claude-sonnet-5');
    expect(result.unsupportedUrls.size).toBe(0);
    expect(result.costUsd).toBe(0);
  });

  it('skips the model call entirely when there is nothing checkable (no source text on hand)', async () => {
    const { checkCitationGrounding } = await import('../src/citation-grounding.js');
    const text = 'Section 166 covers who may apply.[[@https://www.indiacode.nic.in/orphan]]';
    const result = await checkCitationGrounding(text, [], 'claude-sonnet-5');
    expect(result).toEqual({ unsupportedUrls: new Set(), costUsd: 0 });
  });
});
