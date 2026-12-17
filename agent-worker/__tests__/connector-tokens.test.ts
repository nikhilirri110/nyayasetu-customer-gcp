import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * config.ts snapshots process.env at import time, so every test that needs a
 * different credential setup must set env FIRST and then re-import the module
 * graph. loadTokens() does exactly that.
 */
const GOOGLE_ENV = {
  GOOGLE_CONNECTOR_CLIENT_ID: 'goog-client',
  GOOGLE_CONNECTOR_CLIENT_SECRET: 'goog-secret',
};
const MICROSOFT_ENV = {
  MICROSOFT_CONNECTOR_CLIENT_ID: 'ms-client',
  MICROSOFT_CONNECTOR_CLIENT_SECRET: 'ms-secret',
};

const CONNECTOR_ENV_KEYS = [
  ...Object.keys(GOOGLE_ENV),
  ...Object.keys(MICROSOFT_ENV),
  'MICROSOFT_CONNECTOR_TENANT',
];

/** Rows the fake PocketBase superuser client serves, per test. */
let rows: any[] = [];
/** Updates the module under test wrote back, in order. */
let updates: Array<{ id: string; data: any }> = [];
/** null makes getAdmin() return no client (the "no superuser configured" path). */
let adminAvailable = true;
/** Makes the write-back fail, to prove a bookkeeping error can't fail the call. */
let failUpdates = false;

vi.mock('../src/pocketbase.js', () => ({
  getAdmin: async () => {
    if (!adminAvailable) return null;
    return {
      collection: (name: string) => {
        if (name !== 'connectors') throw new Error(`unexpected collection ${name}`);
        return {
          getFullList: async (opts: any) => rows.filter((r) => matches(r, opts?.filter ?? '')),
          getFirstListItem: async (filter: string) => {
            const hit = rows.find((r) => matches(r, filter));
            if (!hit) throw new Error('404 not found');
            return { ...hit };
          },
          update: async (id: string, data: any) => {
            if (failUpdates) throw new Error('403 write failed');
            updates.push({ id, data });
            Object.assign(
              rows.find((r) => r.id === id),
              data,
            );
            return { id, ...data };
          },
        };
      },
    };
  },
}));

/** Evaluates the `field = "value" && ...` filters this module builds. */
function matches(row: any, filter: string): boolean {
  const eq = [...String(filter).matchAll(/(\w+)\s*=\s*"([^"]*)"/g)];
  return eq.every(([, field, value]) => String(row[field] ?? '') === value);
}

async function loadTokens(env: Record<string, string> = GOOGLE_ENV) {
  for (const key of CONNECTOR_ENV_KEYS) delete process.env[key];
  Object.assign(process.env, env);
  vi.resetModules();
  return import('../src/lib/connector-tokens.js');
}

/** A connectors row expiring `minutes` from now (negative = already expired). */
function row(overrides: Partial<Record<string, any>> & { provider: string }, minutes = 60) {
  return {
    id: `rec_${overrides.provider}`,
    user: 'user1',
    access_token: 'stored-access',
    refresh_token: 'stored-refresh',
    token_expires_at: new Date(Date.now() + minutes * 60_000).toISOString(),
    scope: '',
    account_email: 'lawyer@example.com',
    ...overrides,
  };
}

beforeEach(() => {
  rows = [];
  updates = [];
  adminAvailable = true;
  failUpdates = false;
  vi.restoreAllMocks();
});

afterEach(() => {
  for (const key of CONNECTOR_ENV_KEYS) delete process.env[key];
});

describe('isExpiring', () => {
  it('treats a token comfortably in the future as fresh', async () => {
    const { isExpiring } = await loadTokens();
    expect(isExpiring(new Date(Date.now() + 60 * 60_000).toISOString())).toBe(false);
  });

  it('refreshes inside the five-minute margin, not just after expiry', async () => {
    const { isExpiring } = await loadTokens();
    // Still valid for 2 more minutes — but a run outlives that, so refresh now.
    expect(isExpiring(new Date(Date.now() + 2 * 60_000).toISOString())).toBe(true);
  });

  it('treats an unparseable expiry as expiring rather than trusting it', async () => {
    const { isExpiring } = await loadTokens();
    expect(isExpiring('')).toBe(true);
    expect(isExpiring('not-a-date')).toBe(true);
  });
});

describe('listConnectedProviders', () => {
  it('returns the providers the user connected, with the account email', async () => {
    rows = [row({ provider: 'gmail' }), row({ provider: 'google_calendar' })];
    const { listConnectedProviders } = await loadTokens();

    expect(await listConnectedProviders('user1')).toEqual([
      { provider: 'gmail', accountEmail: 'lawyer@example.com' },
      { provider: 'google_calendar', accountEmail: 'lawyer@example.com' },
    ]);
  });

  it('hides providers whose vendor has no credentials on this worker', async () => {
    // Outlook is connected, but only Google creds are configured — the worker
    // could never refresh that token, so advertising the tool would guarantee a
    // failure on first call.
    rows = [row({ provider: 'gmail' }), row({ provider: 'outlook_mail' })];
    const { listConnectedProviders } = await loadTokens(GOOGLE_ENV);

    expect((await listConnectedProviders('user1')).map((c) => c.provider)).toEqual(['gmail']);
  });

  it('includes Microsoft providers once Microsoft credentials are configured', async () => {
    rows = [row({ provider: 'outlook_mail' }), row({ provider: 'outlook_calendar' })];
    const { listConnectedProviders } = await loadTokens({ ...GOOGLE_ENV, ...MICROSOFT_ENV });

    expect((await listConnectedProviders('user1')).map((c) => c.provider)).toEqual([
      'outlook_mail',
      'outlook_calendar',
    ]);
  });

  it('ignores rows for providers this build does not know about', async () => {
    // The live PocketBase select already carries microsoft_files / teams_messages,
    // which no code path implements yet.
    rows = [row({ provider: 'gmail' }), row({ provider: 'teams_messages' })];
    const { listConnectedProviders } = await loadTokens();

    expect((await listConnectedProviders('user1')).map((c) => c.provider)).toEqual(['gmail']);
  });

  it('returns nothing for an anonymous run or a worker with no superuser', async () => {
    rows = [row({ provider: 'gmail' })];
    const { listConnectedProviders } = await loadTokens();
    expect(await listConnectedProviders(undefined)).toEqual([]);

    adminAvailable = false;
    expect(await listConnectedProviders('user1')).toEqual([]);
  });
});

describe('getValidAccessToken', () => {
  it('uses the stored token without a network call when it is still fresh', async () => {
    rows = [row({ provider: 'gmail' }, 60)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { getValidAccessToken } = await loadTokens();

    expect(await getValidAccessToken('user1', 'gmail')).toBe('stored-access');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it('refreshes an expired Google token and persists the new one', async () => {
    rows = [row({ provider: 'gmail' }, -10)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'fresh-access', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens();

    expect(await getValidAccessToken('user1', 'gmail')).toBe('fresh-access');

    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    const body = new URLSearchParams(init.body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('stored-refresh');
    expect(body.get('client_id')).toBe('goog-client');
    expect(body.get('client_secret')).toBe('goog-secret');

    expect(updates).toHaveLength(1);
    expect(updates[0].data.access_token).toBe('fresh-access');
    // Google omits refresh_token on refresh; the stored one must survive.
    expect(updates[0].data.refresh_token).toBe('stored-refresh');
    expect(Date.parse(updates[0].data.token_expires_at)).toBeGreaterThan(Date.now());
  });

  it('persists the ROTATED refresh token Microsoft returns', async () => {
    // Microsoft invalidates the old refresh token on every exchange. Dropping the
    // new one here would break the very next refresh.
    rows = [row({ provider: 'outlook_mail' }, -1)];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ access_token: 'ms-access', refresh_token: 'ms-rotated', expires_in: 3600 }),
        { status: 200 },
      ),
    );
    const { getValidAccessToken } = await loadTokens({ ...GOOGLE_ENV, ...MICROSOFT_ENV });

    expect(await getValidAccessToken('user1', 'outlook_mail')).toBe('ms-access');
    expect(updates[0].data.refresh_token).toBe('ms-rotated');
  });

  it('sends `scope` on a Microsoft refresh — Microsoft rejects the grant without it', async () => {
    // AADSTS900144: "The request body must contain the following parameter:
    // 'scope'". Google does not require this, so it is easy to omit and only
    // shows up as every Outlook connection dying at its first expiry.
    rows = [row({ provider: 'outlook_mail' }, -1)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens({ ...GOOGLE_ENV, ...MICROSOFT_ENV });

    await getValidAccessToken('user1', 'outlook_mail');
    const body = new URLSearchParams((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    const scope = body.get('scope') ?? '';
    expect(scope).not.toBe('');
    expect(scope).toContain('Mail.ReadWrite');
    // Without offline_access the response carries no new refresh_token, and
    // Microsoft has already rotated the old one — the connection dies next time.
    expect(scope).toContain('offline_access');
  });

  it('requests calendar scopes, not mail scopes, when refreshing outlook_calendar', async () => {
    rows = [row({ provider: 'outlook_calendar' }, -1)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens({ ...GOOGLE_ENV, ...MICROSOFT_ENV });

    await getValidAccessToken('user1', 'outlook_calendar');
    const scope = new URLSearchParams(
      (fetchSpy.mock.calls[0][1] as RequestInit).body as string,
    ).get('scope')!;
    expect(scope).toContain('Calendars.ReadWrite');
    expect(scope).not.toContain('Mail.ReadWrite');
  });

  it('does not send `scope` on a Google refresh', async () => {
    rows = [row({ provider: 'gmail' }, -1)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens();

    await getValidAccessToken('user1', 'gmail');
    const body = new URLSearchParams((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(body.get('scope')).toBeNull();
  });

  it('strips a stray leading slash on the tenant instead of building a double-slash URL', async () => {
    // Pasting the tenant out of a portal URL leaves a "/" in front; the resulting
    // https://login.microsoftonline.com//<guid>/… 404s with no useful message.
    rows = [row({ provider: 'outlook_mail' }, -1)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens({
      ...GOOGLE_ENV,
      ...MICROSOFT_ENV,
      MICROSOFT_CONNECTOR_TENANT: '/17983abc-0000-0000-0000-00000042a400',
    });

    await getValidAccessToken('user1', 'outlook_mail');
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'https://login.microsoftonline.com/17983abc-0000-0000-0000-00000042a400/oauth2/v2.0/token',
    );
  });

  it('hits the tenant-specific Microsoft token endpoint', async () => {
    rows = [row({ provider: 'outlook_calendar' }, -1)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens({
      ...GOOGLE_ENV,
      ...MICROSOFT_ENV,
      MICROSOFT_CONNECTOR_TENANT: 'contoso.onmicrosoft.com',
    });

    await getValidAccessToken('user1', 'outlook_calendar');
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token',
    );
  });

  it('collapses concurrent refreshes for the same user+provider into one exchange', async () => {
    // Parallel tool calls in a single turn must not each burn the refresh token —
    // with Microsoft's rotation, the losers would persist a dead token.
    rows = [row({ provider: 'gmail' }, -10)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ access_token: 'fresh-access', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens();

    const results = await Promise.all([
      getValidAccessToken('user1', 'gmail'),
      getValidAccessToken('user1', 'gmail'),
      getValidAccessToken('user1', 'gmail'),
    ]);

    expect(results).toEqual(['fresh-access', 'fresh-access', 'fresh-access']);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('releases the de-dupe slot so a later call can refresh again', async () => {
    rows = [row({ provider: 'gmail' }, -10)];
    let n = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ access_token: `fresh-${++n}`, expires_in: -60 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens();

    expect(await getValidAccessToken('user1', 'gmail')).toBe('fresh-1');
    // The persisted expiry is already in the past, so this must refresh again
    // rather than return a cached in-flight promise.
    expect(await getValidAccessToken('user1', 'gmail')).toBe('fresh-2');
  });

  it('returns null when the provider is not connected', async () => {
    rows = [row({ provider: 'gmail' })];
    const { getValidAccessToken } = await loadTokens();
    expect(await getValidAccessToken('user1', 'google_drive')).toBeNull();
  });

  it('returns null when the vendor has no credentials configured', async () => {
    rows = [row({ provider: 'outlook_mail' }, -10)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { getValidAccessToken } = await loadTokens(GOOGLE_ENV);

    expect(await getValidAccessToken('user1', 'outlook_mail')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns null when the refresh is rejected, instead of throwing', async () => {
    // invalid_grant = the user revoked access. The tool must surface a "reconnect"
    // message; a throw here would fail the whole agent run.
    rows = [row({ provider: 'gmail' }, -10)];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
    );
    const { getValidAccessToken } = await loadTokens();

    expect(await getValidAccessToken('user1', 'gmail')).toBeNull();
  });

  it('still returns the refreshed token when writing it back to PocketBase fails', async () => {
    // The exchange succeeded, so the token is usable — a failed bookkeeping write
    // must not turn into "not connected" and kill the tool call.
    rows = [row({ provider: 'gmail' }, -10)];
    failUpdates = true;
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'fresh-access', expires_in: 3600 }), { status: 200 }),
    );
    const { getValidAccessToken } = await loadTokens();

    expect(await getValidAccessToken('user1', 'gmail')).toBe('fresh-access');
  });

  it('falls back to the stored token when there is no refresh token to use', async () => {
    // Better to let the vendor answer 401 than to report "not connected".
    rows = [row({ provider: 'gmail', refresh_token: '' }, -10)];
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { getValidAccessToken } = await loadTokens();

    expect(await getValidAccessToken('user1', 'gmail')).toBe('stored-access');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('vendorOf', () => {
  it('routes only the Outlook providers to Microsoft', async () => {
    const { vendorOf, CONNECTOR_PROVIDERS } = await loadTokens();
    const microsoft = CONNECTOR_PROVIDERS.filter((p) => vendorOf(p) === 'microsoft');
    expect(microsoft).toEqual(['outlook_mail', 'outlook_calendar']);
  });
});
