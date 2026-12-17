/**
 * Citation links for Indian Kanoon results. The public doc page
 * (indiankanoon.org/doc/<tid>/) is distinct from the api.indiankanoon.org host
 * these tools actually fetch from — this pins that every hit and fetched
 * document carries the PUBLIC, clickable URL, not the API endpoint.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

const ENV_KEYS = ['INDIAN_KANOON_API_KEY', 'INDIAN_KANOON_BASE_URL', 'IK_MIN_INTERVAL_MS'];
const saved = ENV_KEYS.map((k) => [k, process.env[k]] as const);

async function loadTools(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.INDIAN_KANOON_API_KEY = 'test-token';
  process.env.IK_MIN_INTERVAL_MS = '0';
  Object.assign(process.env, env);
  return await import('../src/tools/indiankanoon-tools.js');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('Indian Kanoon citation URLs', () => {
  it('search hits carry the public doc page, not the API host', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        found: '1',
        docs: [{ tid: 123456, title: 'State v. Sharma', docsource: 'Supreme Court of India', publishdate: '2024-01-01', citation: '', headline: 'facts...' }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { searchIndianCaseLaw } = await loadTools();
    const { hits } = await searchIndianCaseLaw('cheating breach of trust');

    expect(hits).toHaveLength(1);
    expect(hits[0].url).toBe('https://indiankanoon.org/doc/123456/');
    expect(hits[0].url.startsWith('https://api.')).toBe(false);
  });

  it('a fetched document\'s text is prefixed with its public source URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ doc: '<p>The judgment text.</p>' }));
    vi.stubGlobal('fetch', fetchMock);

    const { getIndianKanoonDocument } = await loadTools();
    const text = await getIndianKanoonDocument(999);

    expect(text).toContain('Source: https://indiankanoon.org/doc/999/');
    expect(text).toContain('The judgment text.');
  });
});
