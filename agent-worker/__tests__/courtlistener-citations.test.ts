/**
 * Citation links for CourtListener results. The public opinion page
 * (courtlistener.com/opinion/<cluster_id>/<slug>/) is keyed by the CLUSTER id,
 * not the opinion_id the fetch tool is called with — so a fetched opinion must
 * recover that cluster URL from the API response and prefix it, mirroring the
 * Indian Kanoon `Source:` convention. This pins that both search hits and
 * fetched opinions carry a PUBLIC, click-through URL the lawyer can verify.
 *
 * NOTE: `getOpinion` consults the PocketBase opinion cache before hitting CL.
 * In tests, real admin credentials may be present, so the cache's getAdmin()
 * client fires a PocketBase fetch first. We route the fetch mock by URL so
 * PocketBase calls get a neutral empty response (a cache miss) and only the CL
 * opinions endpoint returns the opinion JSON — otherwise the same Response
 * object gets handed to PocketBase AND CourtListener and `.json()` is consumed
 * twice ("Body is unusable: Body has already been read").
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

const ENV_KEYS = [
  'COURTLISTENER_API_KEY',
  'CL_RATE_PER_MIN',
  'CL_RATE_PER_HOUR',
  'CL_RATE_PER_DAY',
  'CL_REQUEST_TIMEOUT_MS',
];
const saved = ENV_KEYS.map((k) => [k, process.env[k]] as const);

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

/** Route by URL: the CL opinions endpoint gets `opinionBody`; everything else
 *  (PocketBase cache lookups) gets a benign empty 200 → treated as a cache miss. */
function routeFetch(opinionBody: unknown, opinionStatus = 200) {
  return vi.fn().mockImplementation((url: string) => {
    if (String(url).includes('/api/rest/v4/opinions/')) {
      return Promise.resolve(jsonResponse(opinionBody, opinionStatus));
    }
    // PocketBase cache probe — an empty list so getFirstListItem throws (miss).
    return Promise.resolve(jsonResponse({ page: 1, perPage: 1, totalItems: 0, items: [] }));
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

describe('CourtListener citation URLs', () => {
  it('search hits carry the public opinion page built from absolute_url', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        count: 1,
        results: [
          {
            caseName: 'Doe v. United States',
            court: 'Supreme Court of the United States',
            dateFiled: '2023-06-30',
            citation: ['600 U.S. 1'],
            cluster_id: 7841953,
            absolute_url: '/opinion/7841953/doe-v-united-states/',
            opinions: [{ id: 7784982, snippet: 'the holding...' }],
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { searchCaseLaw } = await loadTools();
    const { hits } = await searchCaseLaw({ query: 'due process', limit: 5 });

    expect(hits).toHaveLength(1);
    expect(hits[0].url).toBe('https://www.courtlistener.com/opinion/7841953/doe-v-united-states/');
    expect(hits[0].url.startsWith('https://www.courtlistener.com/api/')).toBe(false);
  });

  it('a fetched opinion prefixes its public source URL (cluster hyperlink form)', async () => {
    // The v4 opinion endpoint typically returns the cluster as a hyperlink
    // string (`/api/rest/v4/clusters/<id>/`) when not expanded — the public
    // page is keyed by that cluster id.
    vi.stubGlobal(
      'fetch',
      routeFetch({ plain_text: 'The judgment text of the opinion.', cluster: '/api/rest/v4/clusters/7841953/' }),
    );

    const { getOpinion } = await loadTools();
    const text = await getOpinion(7784982);

    expect(text).toContain('Source: https://www.courtlistener.com/opinion/7841953/');
    expect(text).toContain('The judgment text of the opinion.');
    // The opinion_id alone must NOT be used as the page id when a cluster id is
    // available — 7784982 is the opinion id, 7841953 is the cluster id.
    expect(text).not.toContain('/opinion/7784982/');
  });

  it('a fetched opinion prefixes an explicit absolute_url when present', async () => {
    vi.stubGlobal(
      'fetch',
      routeFetch({ plain_text: 'Judgment.', absolute_url: '/opinion/7841953/doe-v-united-states/' }),
    );

    const { getOpinion } = await loadTools();
    const text = await getOpinion(7784982);

    expect(text).toContain('Source: https://www.courtlistener.com/opinion/7841953/doe-v-united-states/');
  });

  it('falls back to the opinion_id page when no cluster link is present', async () => {
    vi.stubGlobal('fetch', routeFetch({ plain_text: 'Judgment without cluster metadata.' }));

    const { getOpinion } = await loadTools();
    const text = await getOpinion(7784982);

    // No cluster recoverable — the opinion_id page still exists on CL and
    // redirects to the cluster page, so it resolves to the right case.
    expect(text).toContain('Source: https://www.courtlistener.com/opinion/7784982/');
  });

  it('still cites a URL when the opinion body is empty', async () => {
    vi.stubGlobal('fetch', routeFetch({ cluster: '/api/rest/v4/clusters/7841953/' }));

    const { getOpinion } = await loadTools();
    const text = await getOpinion(7784982);

    expect(text).toContain('Opinion 7784982 has no retrievable text.');
    expect(text).toContain('Source: https://www.courtlistener.com/opinion/7841953/');
  });

  it('the URL survives the opinion cache (is stable across calls)', async () => {
    const fetchMock = routeFetch({ plain_text: 'Cached judgment.', cluster: '/api/rest/v4/clusters/7841953/' });
    vi.stubGlobal('fetch', fetchMock);

    const { getOpinion } = await loadTools();
    const first = await getOpinion(7784982); // fetch + populate memory cache
    const clCallsBefore = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/rest/v4/opinions/')).length;
    const second = await getOpinion(7784982); // served from memory cache → no new CL fetch
    const clCallsAfter = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/api/rest/v4/opinions/')).length;

    expect(clCallsAfter).toBe(clCallsBefore); // no second CL fetch
    expect(first).toBe(second);
    expect(second).toContain('Source: https://www.courtlistener.com/opinion/7841953/');
  });
});