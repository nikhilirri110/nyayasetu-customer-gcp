/**
 * Citations: a research tool's `tool_end` output should turn into top-level
 * `source-url` parts on the persisted assistant turn, which is what
 * components/ai-elements/sources.tsx (the "Used N sources" list) reads.
 *
 * Key rule under test: ONLY tools that OPEN/verify a specific source count as a
 * citation (get_case_law_opinion, get_indian_case_law_document,
 * verify_indian_statute_section, lookup_citations). Search tools return
 * candidate LISTS the agent has not read — mining those would inflate the count
 * with unverified hits (the "7 cases read vs 14 sources shown" bug).
 */
import { describe, it, expect } from 'vitest';
import {
  extractSourceUrls,
  extractWebToolUrls,
  collectVerifiedSourceUrls,
  stripUnverifiedCitations,
  saveAssistantTurn,
} from '../src/chat.js';

describe('extractSourceUrls', () => {
  it('ignores tools that are not a known citation source', () => {
    const out = extractSourceUrls('fetch_file_content', 'See https://example.com/whatever for details.');
    expect(out).toEqual([]);
  });

  it('ignores non-string output (e.g. an error object)', () => {
    expect(extractSourceUrls('get_case_law_opinion', { error: true })).toEqual([]);
  });

  it('does NOT extract URLs from search_case_law (a candidate list, not a read source)', () => {
    const output =
      'Found 1 result(s) for "unlawful search" (showing 1):\n\n' +
      '1. State v. Doe 123 F.3d 456 — 9th Cir. (2023-01-01)\n' +
      '   cluster_id=111, opinion_id=222 | https://www.courtlistener.com/opinion/222/state-v-doe/\n' +
      '   some snippet text';
    expect(extractSourceUrls('search_case_law', output)).toEqual([]);
  });

  it('does NOT extract URLs from search_indian_case_law (a candidate list)', () => {
    const output =
      'Found 2 result(s) for "cheating" showing page 0 (2 results).\n\n' +
      '1. A v. B — Supreme Court of India (2020-01-01)\n' +
      '   doc_id=111 | https://indiankanoon.org/doc/111/\n' +
      '   headline\n\n' +
      '2. C v. D — Delhi High Court (2021-01-01)\n' +
      '   doc_id=222 | https://indiankanoon.org/doc/222/';
    expect(extractSourceUrls('search_indian_case_law', output)).toEqual([]);
  });

  it('extracts the CourtListener opinion URL from a fetched get_case_law_opinion output', () => {
    const output =
      'Source: https://www.courtlistener.com/opinion/222/state-v-doe/\n\n' +
      'The full opinion text follows here...';
    expect(extractSourceUrls('get_case_law_opinion', output)).toEqual([
      'https://www.courtlistener.com/opinion/222/state-v-doe/',
    ]);
  });

  it('extracts the Indian Kanoon doc URL from a fetched get_indian_case_law_document output', () => {
    const output = 'Source: https://indiankanoon.org/doc/111/\n\nThe judgment text...';
    expect(extractSourceUrls('get_indian_case_law_document', output)).toEqual([
      'https://indiankanoon.org/doc/111/',
    ]);
  });

  it('extracts an India Code section URL from verify_indian_statute_section output', () => {
    const output =
      'India Code (official, https://www.indiacode.nic.in/show-data?actid=AC_CEN_5_23_00037_186045_1523268845354&orderno=302) ' +
      'text of Section 302, Indian Penal Code, 1860:\n\nWhoever commits murder...';
    expect(extractSourceUrls('verify_indian_statute_section', output)).toEqual([
      'https://www.indiacode.nic.in/show-data?actid=AC_CEN_5_23_00037_186045_1523268845354&orderno=302',
    ]);
  });

  it('extracts a CourtListener URL from lookup_citations output', () => {
    const output =
      'Citation check (1):\n- 600 U.S. 1 → verified: Doe v. United States ' +
      '(https://www.courtlistener.com/opinion/9886599/doe-v-united-states/)';
    expect(extractSourceUrls('lookup_citations', output)).toEqual([
      'https://www.courtlistener.com/opinion/9886599/doe-v-united-states/',
    ]);
  });
});

describe('extractWebToolUrls', () => {
  it('ignores any tool other than the collapsed web_search display name', () => {
    expect(extractWebToolUrls('get_case_law_opinion', { url: 'https://example.com' }, 'text')).toEqual([]);
  });

  it('WebFetch: takes the exact url from the tool_start input, not the output text', () => {
    const out = extractWebToolUrls(
      'web_search',
      { url: 'https://www.irs.gov/forms-pubs/about-form-1040', prompt: 'filing deadline' },
      'The filing deadline is April 15.',
    );
    expect(out).toEqual(['https://www.irs.gov/forms-pubs/about-form-1040']);
  });

  it('WebFetch: a failed fetch does not verify the requested url', () => {
    const out = extractWebToolUrls(
      'web_search',
      { url: 'https://example.com/missing', prompt: 'x' },
      'Error: could not fetch page (404)',
    );
    expect(out).toEqual([]);
  });

  it('WebSearch: mines urls from the tool\'s own result text (input has no url)', () => {
    const output =
      '1. Filing fees — ny.gov\n   https://www.ny.gov/services/court-filing-fees\n' +
      '2. Processing times — uscis.gov\n   https://www.uscis.gov/forms/all-forms/processing-times';
    const out = extractWebToolUrls('web_search', { query: 'ny court filing fees' }, output);
    expect(out).toEqual([
      'https://www.ny.gov/services/court-filing-fees',
      'https://www.uscis.gov/forms/all-forms/processing-times',
    ]);
  });

  it('WebSearch: not restricted to the 3 legal-research domains (unlike extractSourceUrls)', () => {
    const out = extractWebToolUrls('web_search', { query: 'x' }, 'See https://random-blog.example/post-1 for more.');
    expect(out).toEqual(['https://random-blog.example/post-1']);
  });
});

describe('stripUnverifiedCitations', () => {
  it('leaves text with no markers untouched', () => {
    expect(stripUnverifiedCitations('Plain answer, no citations.', new Set())).toBe(
      'Plain answer, no citations.',
    );
  });

  it('keeps a marker whose url is in the verified set', () => {
    const url = 'https://www.courtlistener.com/opinion/1/state-v-doe/';
    const text = `Rear-end collisions establish negligence.[[@${url}]]`;
    expect(stripUnverifiedCitations(text, new Set([url]))).toBe(text);
  });

  it('strips a marker whose url was never returned by any tool this run (fabricated)', () => {
    const badUrl = 'https://indiankanoon.org/doc/140-motor-vehicles-act-1988/';
    const text = `Section 140 was omitted from the Act.[[@${badUrl}]]`;
    expect(stripUnverifiedCitations(text, new Set())).toBe('Section 140 was omitted from the Act.');
  });

  it('strips only the unverified marker, keeping a verified one intact in the same answer', () => {
    const goodUrl = 'https://www.indiacode.nic.in/show-data?actid=X&orderno=1';
    const badUrl = 'https://indiankanoon.org/doc/fake-slug/';
    const text = `Section 166 lets you file a claim.[[@${goodUrl}]] Section 140 was omitted.[[@${badUrl}]]`;
    expect(stripUnverifiedCitations(text, new Set([goodUrl]))).toBe(
      `Section 166 lets you file a claim.[[@${goodUrl}]] Section 140 was omitted.`,
    );
  });

  it('strips a BARE (non-marker) legal-domain url that is not verified — observed live: ' +
    'the model sometimes writes "URL: https://indiankanoon.org/doc/x/" in prose instead of a marker', () => {
    const badUrl = 'https://indiankanoon.org/doc/140-motor-vehicles-act-1988/';
    const text = `- **URL:** ${badUrl}\n- **Holding:** ...`;
    expect(stripUnverifiedCitations(text, new Set())).toBe('- **URL:** \n- **Holding:** ...');
  });

  it('keeps a bare legal-domain url that IS verified (the common, correct case)', () => {
    const goodUrl = 'https://indiankanoon.org/doc/134065373/';
    const text = `- **URL:** ${goodUrl}\n- **Holding:** ...`;
    expect(stripUnverifiedCitations(text, new Set([goodUrl]))).toBe(text);
  });

  it('does not touch a bare url on a non-legal domain (WebFetch/general prose is trusted)', () => {
    const text = 'For details see https://www.irs.gov/forms-pubs/about-form-1040.';
    expect(stripUnverifiedCitations(text, new Set())).toBe(text);
  });
});

describe('collectVerifiedSourceUrls', () => {
  it('unions legal-research tool citations and WebFetch/WebSearch urls from one run', () => {
    const events = [
      { kind: 'tool_start', id: 't1', name: 'get_case_law_opinion', input: {} },
      { kind: 'tool_end', id: 't1', output: 'Source: https://www.courtlistener.com/opinion/1/x/\n\ntext' },
      { kind: 'tool_start', id: 't2', name: 'web_search', input: { url: 'https://www.ny.gov/fees', prompt: 'x' } },
      { kind: 'tool_end', id: 't2', output: 'Filing fee is $210.' },
    ];
    const urls = collectVerifiedSourceUrls(events);
    expect(urls).toEqual(new Set(['https://www.courtlistener.com/opinion/1/x/', 'https://www.ny.gov/fees']));
  });

  it('produces the SAME set server.ts would use to strip, matching what saveAssistantTurn lists as sources', async () => {
    const events = [
      { kind: 'tool_start', id: 't1', name: 'verify_indian_statute_section', input: {} },
      {
        kind: 'tool_end',
        id: 't1',
        output: 'India Code (official, https://www.indiacode.nic.in/show-data?actid=X&orderno=1) text of Section 166...',
      },
    ];
    const verified = collectVerifiedSourceUrls(events);
    const captured: { payload?: any } = {};
    const pb = { collection: () => ({ create: async (p: any) => { captured.payload = p; return p; } }) } as any;
    await saveAssistantTurn(pb, 'chat1', events, 'Section 166 lets you file a claim.', {});
    const sourceParts = captured.payload.content_json.parts.filter((p: any) => p.type === 'source-url');
    expect(new Set(sourceParts.map((p: any) => p.url))).toEqual(verified);
  });
});

describe('saveAssistantTurn — source-url parts', () => {
  function fakePb(captured: { payload?: any }) {
    return {
      collection: () => ({
        create: async (payload: any) => {
          captured.payload = payload;
          return payload;
        },
      }),
    } as any;
  }

  it('attaches a top-level source-url part for a fetched opinion, alongside its tool-persist chip', async () => {
    const captured: { payload?: any } = {};
    const events = [
      { kind: 'tool_start', id: 't1', name: 'get_case_law_opinion', input: { opinionId: 1 } },
      {
        kind: 'tool_end',
        id: 't1',
        output: 'Source: https://www.courtlistener.com/opinion/1/state-v-doe/\n\nOpinion text...',
      },
      { kind: 'text', text: 'Answer text' },
    ];

    await saveAssistantTurn(fakePb(captured), 'chat1', events, 'Answer text', {});

    const parts = captured.payload.content_json.parts;
    expect(parts.some((p: any) => p.type === 'tool-persist' && p.toolName === 'get_case_law_opinion')).toBe(true);
    const sourceParts = parts.filter((p: any) => p.type === 'source-url');
    expect(sourceParts).toEqual([
      { type: 'source-url', sourceId: 'https://www.courtlistener.com/opinion/1/state-v-doe/', url: 'https://www.courtlistener.com/opinion/1/state-v-doe/' },
    ]);
  });

  it('produces NO source-url parts when only a search ran (candidates are not citations)', async () => {
    const captured: { payload?: any } = {};
    const events = [
      { kind: 'tool_start', id: 't1', name: 'search_case_law', input: { query: 'due process' } },
      {
        kind: 'tool_end',
        id: 't1',
        output: '1. State v. Doe — 9th Cir.\n   cluster_id=1 | https://www.courtlistener.com/opinion/1/state-v-doe/',
      },
      { kind: 'text', text: 'Answer text' },
    ];

    await saveAssistantTurn(fakePb(captured), 'chat1', events, 'Answer text', {});

    const parts = captured.payload.content_json.parts;
    expect(parts.some((p: any) => p.type === 'source-url')).toBe(false);
  });

  it('produces no source-url parts when no research tool was called', async () => {
    const captured: { payload?: any } = {};
    const events = [
      { kind: 'tool_start', id: 't1', name: 'fetch_file_content', input: {} },
      { kind: 'tool_end', id: 't1', output: 'file contents...' },
    ];

    await saveAssistantTurn(fakePb(captured), 'chat1', events, 'Answer text', {});

    const parts = captured.payload.content_json.parts;
    expect(parts.some((p: any) => p.type === 'source-url')).toBe(false);
  });

  it('counts only the fetched document once when the same URL appears in a search and a fetch', async () => {
    // The 7-vs-14 bug: a search lists N candidates and a fetch reads M of them.
    // Only the fetched one must count — the search candidate must NOT add an
    // extra source-url part.
    const captured: { payload?: any } = {};
    const url = 'https://indiankanoon.org/doc/1/';
    const events = [
      { kind: 'tool_start', id: 't1', name: 'search_indian_case_law', input: {} },
      { kind: 'tool_end', id: 't1', output: `1. A v. B\n   doc_id=1 | ${url}\n2. C v. D\n   doc_id=2 | https://indiankanoon.org/doc/2/` },
      { kind: 'tool_start', id: 't2', name: 'get_indian_case_law_document', input: {} },
      { kind: 'tool_end', id: 't2', output: `Source: ${url}\n\njudgment text` },
    ];

    await saveAssistantTurn(fakePb(captured), 'chat1', events, 'Answer text', {});

    const sourceParts = captured.payload.content_json.parts.filter((p: any) => p.type === 'source-url');
    expect(sourceParts).toHaveLength(1);
    expect(sourceParts[0].url).toBe(url);
  });
});