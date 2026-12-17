import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

const ENV_KEYS = [
  'COURTLISTENER_API_KEY',
  'CL_RATE_PER_MIN',
  'CL_RATE_PER_HOUR',
  'CL_RATE_PER_DAY',
  'CL_REQUEST_TIMEOUT_MS',
  'AGENT_SUBAGENT_MAX_TURNS',
];
const saved = ENV_KEYS.map((k) => [k, process.env[k]] as const);

/** Fresh module graph with generous rate windows so tests never actually sleep. */
async function loadTools(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.COURTLISTENER_API_KEY = 'test-token';
  process.env.CL_RATE_PER_MIN = '1000';
  process.env.CL_RATE_PER_HOUR = '1000';
  process.env.CL_RATE_PER_DAY = '1000';
  Object.assign(process.env, env);
  return await import('../src/tools/courtlistener-tools.js');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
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

describe('CourtListener request budget vs. subagent turn budget', () => {
  it('leaves the case-law subagent spare turns to write its briefing', async () => {
    const { CL_REQUEST_BUDGET } = await loadTools();
    const { config } = await import('../src/config.js');

    // The empty-response bug: when the budget equals the turn limit, the subagent
    // is told to "synthesize now" on the very turn it runs out of turns, so it
    // returns nothing and the SDK reports error_max_turns with no result text.
    expect(CL_REQUEST_BUDGET).toBeLessThan(config.agentSubagentMaxTurns);
    expect(config.agentSubagentMaxTurns - CL_REQUEST_BUDGET).toBeGreaterThanOrEqual(4);
  });
});

describe('clFetch resilience', () => {
  it('retries once after a transient 5xx and returns the recovered result', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('upstream boom', { status: 503 }))
      .mockResolvedValueOnce(jsonResponse({ count: 1, results: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools();
    const out = await searchCaseLaw({ query: 'search and seizure' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(out.count).toBe(1);
  });

  it('retries once after a network error', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse({ count: 0, results: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools();
    await searchCaseLaw({ query: 'due process' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 429 — the cap is shared, so an immediate retry just burns quota', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ detail: 'throttled' }, 429));
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools();
    await expect(searchCaseLaw({ query: 'anything' })).rejects.toThrow(/rate limit/i);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 401 — a bad token will fail identically on the next try', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('bad token', { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools();
    await expect(searchCaseLaw({ query: 'anything' })).rejects.toThrow(/401/);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives up after the retry and surfaces the last error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('still down', { status: 502 }));
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools();
    await expect(searchCaseLaw({ query: 'anything' })).rejects.toThrow(/502/);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('applies a request timeout so a hung connection cannot stall the run', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      // Never resolves on its own — only the timeout signal can end it.
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('The operation was aborted')));
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools({ CL_REQUEST_TIMEOUT_MS: '25' });

    await expect(searchCaseLaw({ query: 'hangs forever' })).rejects.toThrow();
  }, 10_000);
});
