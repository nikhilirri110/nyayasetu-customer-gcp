import { describe, expect, it } from 'vitest';
import {
  PLAN_DEFAULT_SEATS,
  PLAN_LOCKED_CAPABILITIES,
  canAdministerOrg,
  canManageBilling,
  normalizeMembership,
  normalizeOrg,
  roleAtLeast,
  seatCapUsd,
  slugify,
} from '@/lib/org/types';

/**
 * Tenancy helpers. Every one of these decides who can see or change something
 * across a firm boundary, so the tests are mostly about the DENY paths: unknown
 * roles, malformed records, and the plan mask.
 */

describe('roleAtLeast', () => {
  it('orders the roles the way authority actually runs', () => {
    expect(roleAtLeast('owner', 'admin')).toBe(true);
    expect(roleAtLeast('admin', 'admin')).toBe(true);
    expect(roleAtLeast('member', 'admin')).toBe(false);
    expect(roleAtLeast('guest', 'member')).toBe(false);
  });

  it('denies an absent role rather than defaulting to something', () => {
    expect(roleAtLeast(null, 'guest')).toBe(false);
    expect(roleAtLeast(undefined, 'guest')).toBe(false);
  });
});

describe('canAdministerOrg / canManageBilling', () => {
  it('lets an administrator run the firm but not upgrade it', () => {
    expect(canAdministerOrg('admin')).toBe(true);
    expect(canManageBilling('admin')).toBe(false);
    expect(canManageBilling('owner')).toBe(true);
  });

  it('gives a member and a guest neither', () => {
    for (const role of ['member', 'guest'] as const) {
      expect(canAdministerOrg(role)).toBe(false);
      expect(canManageBilling(role)).toBe(false);
    }
  });
});

describe('normalizeOrg', () => {
  it('returns null for anything that is not a record', () => {
    expect(normalizeOrg(null)).toBeNull();
    expect(normalizeOrg(undefined)).toBeNull();
    expect(normalizeOrg({} as Record<string, unknown>)).toBeNull();
  });

  it('falls back to the trial plan for an unrecognised value', () => {
    // A junk plan must not silently unlock enterprise capabilities.
    const org = normalizeOrg({ id: 'o1', name: 'Firm', plan: 'platinum' })!;
    expect(org.plan).toBe('trial');
    expect(org.seats).toBe(PLAN_DEFAULT_SEATS.trial);
  });

  it('keeps an explicit seat count over the plan default', () => {
    expect(normalizeOrg({ id: 'o1', name: 'F', plan: 'enterprise', seats: 180 })!.seats).toBe(180);
  });

  it('defaults an unknown data region to us', () => {
    expect(normalizeOrg({ id: 'o1', name: 'F', data_region: 'mars' })!.dataRegion).toBe('us');
  });

  it('treats a missing budget as no firm ceiling', () => {
    expect(normalizeOrg({ id: 'o1', name: 'F' })!.monthlyBudgetUsd).toBe(0);
  });
});

describe('normalizeMembership', () => {
  it('falls back to the least surprising role and status', () => {
    const m = normalizeMembership({ id: 'm1', org: 'o1', user: 'u1', role: 'superuser', status: 'weird' })!;
    expect(m.role).toBe('member');
    expect(m.status).toBe('active');
  });

  it('treats a zero seat cap as no override rather than a cap of zero', () => {
    // A stored 0 means "unset". Reading it as a real cap would block the seat
    // from running anything at all.
    expect(normalizeMembership({ id: 'm', org: 'o', user: 'u', monthly_cap_usd: 0 })!.monthlyCapUsd)
      .toBeUndefined();
  });
});

describe('seatCapUsd', () => {
  it('prefers the seat override when one is set', () => {
    expect(seatCapUsd({ monthlyCapUsd: 250 }, 100)).toBe(250);
  });

  it('falls through to the user cap when there is no override', () => {
    expect(seatCapUsd({ monthlyCapUsd: 0 }, 100)).toBe(100);
    expect(seatCapUsd(null, 100)).toBe(100);
    expect(seatCapUsd(undefined, 100)).toBe(100);
  });
});

describe('PLAN_LOCKED_CAPABILITIES', () => {
  it('locks the enterprise features on trial', () => {
    expect(PLAN_LOCKED_CAPABILITIES.trial).toContain('sso_saml');
    expect(PLAN_LOCKED_CAPABILITIES.trial).toContain('firm_knowledge');
  });

  it('locks nothing on enterprise', () => {
    expect(PLAN_LOCKED_CAPABILITIES.enterprise).toEqual([]);
  });

  it('relaxes monotonically as the plan goes up', () => {
    // A higher tier must never lock something a lower tier allows.
    for (const locked of PLAN_LOCKED_CAPABILITIES.professional) {
      expect(PLAN_LOCKED_CAPABILITIES.trial).toContain(locked);
    }
  });
});

describe('slugify', () => {
  it('produces a URL-safe short name', () => {
    expect(slugify('Wilson & Cole LLP')).toBe('wilson-cole-llp');
  });

  it('trims leading and trailing separators', () => {
    expect(slugify('  ...Firm!  ')).toBe('firm');
  });

  it('caps the length so it stays usable in a URL', () => {
    expect(slugify('a'.repeat(100)).length).toBeLessThanOrEqual(40);
  });
});
