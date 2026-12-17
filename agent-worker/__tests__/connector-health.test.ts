import { describe, it, expect, vi } from 'vitest';
import { isGrantRevoked, connectorDedupeKey, connectorLabel } from '../src/lib/connector-health.js';
import { createUserNotification, isDuplicateKey } from '../src/lib/user-notifications.js';

// Same fixtures as the app's __tests__/connector-health.test.ts. The two
// isGrantRevoked copies live in separate packages and cannot import each other;
// testing both against identical inputs is what stops them drifting.
const GOOGLE_REVOKED = 'Google token refresh failed: 400 {"error":"invalid_grant","error_description":"Token has been expired or revoked."}';
const MS_INACTIVE = 'AADSTS700082: The refresh token has expired due to inactivity.';
const MS_PASSWORD_CHANGED = 'AADSTS50173: The provided grant has expired due to it being revoked.';
const MS_CONSENT_REVOKED = 'AADSTS65001: The user or administrator has not consented to use the application.';

describe('isGrantRevoked (worker copy)', () => {
  it('flags a revoked or expired grant from either vendor', () => {
    expect(isGrantRevoked(GOOGLE_REVOKED)).toBe(true);
    expect(isGrantRevoked(MS_INACTIVE)).toBe(true);
    expect(isGrantRevoked(MS_PASSWORD_CHANGED)).toBe(true);
    expect(isGrantRevoked(MS_CONSENT_REVOKED)).toBe(true);
  });

  it('ignores transient failures', () => {
    expect(isGrantRevoked('Google token refresh failed: 500 Internal Server Error')).toBe(false);
    expect(isGrantRevoked('fetch failed: ETIMEDOUT')).toBe(false);
    expect(isGrantRevoked('socket hang up')).toBe(false);
  });

  it('does NOT flag invalid_client — our misconfiguration, not their grant', () => {
    expect(isGrantRevoked('{"error":"invalid_client"}')).toBe(false);
  });

  it('treats empty and missing messages as not revoked', () => {
    expect(isGrantRevoked('')).toBe(false);
    expect(isGrantRevoked(undefined)).toBe(false);
  });
});

describe('connector identity helpers', () => {
  it('keys dedupe per provider', () => {
    expect(connectorDedupeKey('gmail')).toBe('connector_revoked:gmail');
    expect(connectorLabel('teams_messages')).toBe('Teams Messages');
    expect(connectorLabel('docusign')).toBe('DocuSign');
    expect(connectorLabel('unknown_thing')).toBe('unknown_thing');
  });
});

/** Minimal PocketBase stand-in recording what the helper tried to do. */
function fakeAdmin(existingUnacknowledged: number) {
  const created: any[] = [];
  const filters: string[] = [];
  return {
    created,
    filters,
    client: {
      collection: () => ({
        getList: async (_page: number, _per: number, opts: { filter: string }) => {
          filters.push(opts.filter);
          return { totalItems: existingUnacknowledged };
        },
        create: async (data: any) => {
          created.push(data);
          return data;
        },
      }),
    } as any,
  };
}

describe('createUserNotification dedupe', () => {
  const input = {
    userId: 'u1',
    type: 'connector_revoked',
    title: 'Gmail access expired',
    body: 'Reconnect it.',
    mandatory: true,
    dedupeKey: 'connector_revoked:gmail',
  };

  it('creates the notification when nothing unacknowledged exists', async () => {
    const admin = fakeAdmin(0);
    await expect(createUserNotification(admin.client, input)).resolves.toBe(true);
    expect(admin.created).toHaveLength(1);
    expect(admin.created[0]).toMatchObject({ user_id: 'u1', mandatory: true, dedupeKey: 'connector_revoked:gmail' });
  });

  it('skips when an unacknowledged one is already pending', async () => {
    // Otherwise every agent run against a dead connector adds another row.
    const admin = fakeAdmin(1);
    await expect(createUserNotification(admin.client, input)).resolves.toBe(false);
    expect(admin.created).toHaveLength(0);
  });

  it('filters on unacknowledged only, so a dismissed notice can recur', async () => {
    // "Got it" without actually reconnecting must not silence the condition
    // forever — the next failure should raise a fresh notification. PocketBase
    // stores an unset date as '', which is what the index predicate matches too.
    const admin = fakeAdmin(0);
    await createUserNotification(admin.client, input);
    expect(admin.filters[0]).toContain('acknowledgedAt = ""');
    expect(admin.filters[0]).toContain('dedupeKey = "connector_revoked:gmail"');
    expect(admin.filters[0]).toContain('user_id = "u1"');
  });

  it('creates unconditionally when no dedupeKey is supplied', async () => {
    const admin = fakeAdmin(5);
    await expect(
      createUserNotification(admin.client, { ...input, dedupeKey: undefined }),
    ).resolves.toBe(true);
    expect(admin.filters).toHaveLength(0);
  });

  it('reports "not created" when the unique index rejects a concurrent duplicate', async () => {
    // The check-then-create read is only a fast path. Two callers (the worker
    // mid-run and the panel's health check) can both see zero and both proceed —
    // this actually produced duplicate rows in staging. The partial unique index
    // is what makes it safe, so a constraint rejection must read as a clean
    // "already exists", not as an error worth logging.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const racing = {
      collection: () => ({
        getList: async () => ({ totalItems: 0 }), // lost the race
        create: async () => {
          throw Object.assign(new Error('Failed to create record.'), {
            response: { data: { dedupeKey: { code: 'validation_not_unique' } } },
          });
        },
      }),
    } as any;
    await expect(createUserNotification(racing, input)).resolves.toBe(false);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('recognises a raw SQLite unique-constraint message too', () => {
    expect(isDuplicateKey(new Error('UNIQUE constraint failed: notifications.user_id'))).toBe(true);
    expect(isDuplicateKey(new Error('database is locked'))).toBe(false);
  });

  it('swallows a PocketBase failure — notifications never break the caller', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = {
      collection: () => ({
        getList: async () => { throw new Error('pb down'); },
        create: async () => { throw new Error('pb down'); },
      }),
    } as any;
    await expect(createUserNotification(broken, input)).resolves.toBe(false);
    warn.mockRestore();
  });
});
