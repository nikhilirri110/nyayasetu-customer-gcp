/**
 * Server-side firm tenancy: resolving who the caller is inside which firm, and
 * layering the firm's settings over the platform defaults.
 *
 * Reads go through the PocketBase SUPERUSER client, the same pattern
 * `/api/capabilities` and `/api/connectors` already use: `org_memberships` is a
 * private collection (no list/view rules) because a member must not be able to
 * enumerate the firm's roster, seat caps or ethical walls from the browser. Every
 * route that exposes org data therefore does its own role check here first.
 *
 * BACKWARD COMPATIBILITY IS THE POINT. A deployment with zero `organizations`
 * rows resolves to `{ org: null, role: null }` everywhere, `loadCapabilities`
 * falls straight through to the existing `global/capabilities` singleton, and
 * `isOrgAdmin` falls back to the `PLATFORM_ADMIN_EMAILS` allowlist. Nothing
 * changes until a firm is actually created.
 */
import type PocketBase from 'pocketbase';
import { getPocketBaseAdmin } from '@/lib/pocketbase-admin';
import { isPlatformAdmin } from '@/lib/platform-admin';
import {
  canAdministerOrg,
  normalizeMembership,
  normalizeOrg,
  PLAN_LOCKED_CAPABILITIES,
  type EthicalWall,
  type Organization,
  type OrgMembership,
  type OrgRole,
} from '@/lib/org/types';
import {
  CAPABILITIES_GLOBAL_ID,
  defaultCapabilities,
  sanitizeCapabilities,
  type CapabilitiesConfig,
  type CapabilityId,
} from '@/lib/capabilities/capabilities';

export interface OrgContext {
  org: Organization | null;
  membership: OrgMembership | null;
  role: OrgRole | null;
  /** True when the caller may change firm-wide settings (org admin, or platform admin on an org-less deployment). */
  isAdmin: boolean;
}

export const EMPTY_ORG_CONTEXT: OrgContext = { org: null, membership: null, role: null, isAdmin: false };

// Org lookups happen on nearly every request; a short TTL keeps the admin client
// from doing two round-trips per API call without making role changes feel stuck.
const CTX_TTL_MS = 30_000;
const ctxCache = new Map<string, { at: number; ctx: OrgContext }>();

export function invalidateOrgContext(userId?: string): void {
  if (userId) ctxCache.delete(userId);
  else ctxCache.clear();
}

/**
 * Resolve the caller's firm and role. Never throws — a PocketBase hiccup
 * degrades to "no org", which is the pre-v4 behavior, rather than 500ing a
 * request that had nothing to do with tenancy.
 */
export async function resolveOrgContext(
  userId: string,
  opts: { email?: string | null; fresh?: boolean } = {},
): Promise<OrgContext> {
  if (!userId) return EMPTY_ORG_CONTEXT;

  const cached = ctxCache.get(userId);
  if (!opts.fresh && cached && Date.now() - cached.at < CTX_TTL_MS) return cached.ctx;

  const admin = await getPocketBaseAdmin();
  if (!admin) {
    // No superuser client configured — behave exactly as pre-v4.
    return { ...EMPTY_ORG_CONTEXT, isAdmin: isPlatformAdmin(opts.email) };
  }

  let ctx: OrgContext = EMPTY_ORG_CONTEXT;
  try {
    const rows = await admin.collection('org_memberships').getList(1, 1, {
      filter: admin.filter('user = {:userId} && status = "active"', { userId }),
      sort: '-created',
      expand: 'org',
    });
    const raw = rows.items[0] as unknown as Record<string, unknown> | undefined;
    const membership = normalizeMembership(raw);
    const org = normalizeOrg(
      (raw?.expand as Record<string, unknown> | undefined)?.org as Record<string, unknown> | undefined,
    );
    if (membership && org) {
      ctx = {
        org,
        membership,
        role: membership.role,
        isAdmin: canAdministerOrg(membership.role),
      };
    } else {
      ctx = { ...EMPTY_ORG_CONTEXT, isAdmin: isPlatformAdmin(opts.email) };
    }
  } catch {
    // Collection missing (schema not migrated) or transient failure.
    ctx = { ...EMPTY_ORG_CONTEXT, isAdmin: isPlatformAdmin(opts.email) };
  }

  ctxCache.set(userId, { at: Date.now(), ctx });
  return ctx;
}

/** Convenience wrapper for routes that already have an authenticated pb client. */
export async function orgContextFromPb(
  pb: Pick<PocketBase, 'authStore'>,
  opts: { fresh?: boolean } = {},
): Promise<OrgContext> {
  const record = pb.authStore.record as { id?: string; email?: string } | null;
  if (!record?.id) return EMPTY_ORG_CONTEXT;
  return resolveOrgContext(record.id, { email: record.email, fresh: opts.fresh });
}

export class OrgForbiddenError extends Error {
  readonly code = 'org_admin_required' as const;
  constructor(message = 'Only a firm administrator can do this.') {
    super(message);
    this.name = 'OrgForbiddenError';
  }
}

export function orgForbiddenBody() {
  return { error: 'Only a firm administrator can do this.', code: 'org_admin_required' };
}

/** Throws `OrgForbiddenError` unless the caller administers their firm. */
export function assertOrgAdmin(ctx: OrgContext): void {
  if (!ctx.isAdmin) throw new OrgForbiddenError();
}

// ---- Capabilities, layered ----

function extractData(record: unknown): unknown {
  if (!record || typeof record !== 'object') return undefined;
  const rec = record as Record<string, unknown>;
  return rec.data ?? rec.capabilities ?? rec.value;
}

const GLOBAL_TTL_MS = 60_000;
let globalCapsCache: { at: number; caps: CapabilitiesConfig } | null = null;

async function loadGlobalCapabilities(pb: Pick<PocketBase, 'collection'>): Promise<CapabilitiesConfig> {
  if (globalCapsCache && Date.now() - globalCapsCache.at < GLOBAL_TTL_MS) return globalCapsCache.caps;
  let caps = defaultCapabilities();
  try {
    const record = await pb.collection('global').getOne(CAPABILITIES_GLOBAL_ID);
    caps = sanitizeCapabilities(extractData(record));
  } catch {
    const admin = await getPocketBaseAdmin();
    if (admin) {
      try {
        const record = await admin.collection('global').getOne(CAPABILITIES_GLOBAL_ID);
        caps = sanitizeCapabilities(extractData(record));
      } catch {
        caps = sanitizeCapabilities(undefined);
      }
    }
  }
  globalCapsCache = { at: Date.now(), caps };
  return caps;
}

export function invalidateGlobalCapabilities(): void {
  globalCapsCache = null;
}

/**
 * Effective capabilities for a caller: code defaults, overlaid with the platform
 * `global/capabilities` record, overlaid with the firm's own overrides, then
 * masked by what the firm's PLAN permits. Plan masking is applied last so a
 * downgrade immediately withdraws the enterprise features without anyone having
 * to remember to flip each toggle back off.
 */
export async function resolveCapabilities(
  pb: Pick<PocketBase, 'collection'>,
  ctx: OrgContext,
): Promise<CapabilitiesConfig> {
  const base = await loadGlobalCapabilities(pb);
  if (!ctx.org) return base;

  const merged: CapabilitiesConfig = { ...base };
  for (const [id, on] of Object.entries(ctx.org.capabilities ?? {})) {
    if (typeof on === 'boolean' && id in merged) merged[id as CapabilityId] = on;
  }
  for (const locked of PLAN_LOCKED_CAPABILITIES[ctx.org.plan] ?? []) {
    if (locked in merged) merged[locked as CapabilityId] = false;
  }
  return sanitizeCapabilities(merged);
}

// ---- Seats ----

export interface SeatUsage {
  seats: number;
  active: number;
  invited: number;
  available: number;
}

export async function loadSeatUsage(org: Organization): Promise<SeatUsage> {
  const admin = await getPocketBaseAdmin();
  if (!admin) return { seats: org.seats, active: 0, invited: 0, available: org.seats };
  const count = async (status: string) => {
    try {
      const res = await admin
        .collection('org_memberships')
        .getList(1, 1, {
          filter: admin.filter('org = {:org} && status = {:status}', { org: org.id, status }),
          fields: 'id',
        });
      return res.totalItems;
    } catch {
      return 0;
    }
  };
  const [active, invited] = await Promise.all([count('active'), count('invited')]);
  // An invited seat is reserved — otherwise a firm can over-invite past its plan
  // and only discover the overage when people start accepting.
  return { seats: org.seats, active, invited, available: Math.max(0, org.seats - active - invited) };
}

// ---- Ethical walls ----

/**
 * Per-matter wall cache.
 *
 * `isScreenedFromCase` sits in `resolveCaseAuthorization`, which is on the path
 * of essentially every case API request. Without a cache, adding walls would
 * have charged one extra PocketBase round-trip to every request in the product
 * to serve a feature that almost no matter uses. The NEGATIVE result is the one
 * that matters: "this matter has no wall" is the answer >99% of the time, and it
 * is cached exactly like a positive one.
 *
 * 60 seconds is chosen so that raising a wall takes effect within a minute
 * without a deploy. A wall written through /api/org/walls invalidates its own
 * entry immediately, so the TTL only bounds changes made outside the app (the
 * PocketBase admin UI).
 */
const WALL_TTL_MS = 60_000;
const wallCache = new Map<string, { at: number; wall: EthicalWall | null }>();

export function invalidateWall(caseId?: string): void {
  if (caseId) wallCache.delete(caseId);
  else wallCache.clear();
}

async function readWall(caseId: string): Promise<EthicalWall | null> {
  const hit = wallCache.get(caseId);
  if (hit && Date.now() - hit.at < WALL_TTL_MS) return hit.wall;

  const admin = await getPocketBaseAdmin();
  if (!admin) return null;

  let wall: EthicalWall | null = null;
  try {
    const res = await admin
      .collection('ethical_walls')
      .getList(1, 1, { filter: admin.filter('caseId = {:caseId}', { caseId }) });
    const raw = res.items[0] as unknown as Record<string, unknown> | undefined;
    if (raw) {
      wall = {
        id: String(raw.id),
        org: String(raw.org ?? ''),
        caseId: String(raw.caseId ?? ''),
        blockedUsers: Array.isArray(raw.blocked_users) ? (raw.blocked_users as string[]) : [],
        allowedUsers: Array.isArray(raw.allowed_users) ? (raw.allowed_users as string[]) : [],
        reason: (raw.reason as string) || undefined,
        createdBy: (raw.created_by as string) || undefined,
        created: raw.created as string | undefined,
      };
    }
    wallCache.set(caseId, { at: Date.now(), wall });
  } catch {
    // Collection missing (pre-v4 schema) or a transient failure. Do NOT cache
    // this: a cached failure would silently disable conflicts screening for a
    // minute across the whole deployment.
    return null;
  }
  return wall;
}

/**
 * Deny-list check for one matter. Returns true when `userId` is SCREENED OUT.
 *
 * Evaluated before every allow rule (case ownership, case membership, firm role)
 * precisely so that no allow path can defeat it — which is the entire point of a
 * conflicts screen. Fails CLOSED for the allowlist mode and OPEN for a lookup
 * error, because a transient PocketBase failure must not lock a whole firm out
 * of its matters; the wall is a compliance control layered on top of case
 * membership, not the only thing standing between a user and the data.
 */
export async function isScreenedFromCase(caseId: string, userId: string): Promise<boolean> {
  if (!caseId || !userId) return false;
  const wall = await readWall(caseId);
  if (!wall) return false;
  if (wall.blockedUsers.includes(userId)) return true;
  const allowed = wall.allowedUsers ?? [];
  return allowed.length > 0 && !allowed.includes(userId);
}

/** The wall on one matter, for the admin console. Shares the cache with the enforcement path. */
export async function loadEthicalWall(caseId: string): Promise<EthicalWall | null> {
  return readWall(caseId);
}

// ---- Firm budget ----

/**
 * Current-month AI spend across the whole firm, in internal (un-marked-up) USD.
 * Sums the durable `usage_periods` ledger rather than `users.usage_period`, so a
 * member who has since left the firm still counts toward the month they spent in.
 */
export async function loadOrgPeriodSpend(orgId: string, periodKey: string): Promise<number> {
  const admin = await getPocketBaseAdmin();
  if (!admin) return 0;
  try {
    const members = await admin
      .collection('org_memberships')
      .getFullList({ filter: admin.filter('org = {:orgId}', { orgId }), fields: 'user' });
    const ids = members.map((m) => (m as unknown as { user: string }).user).filter(Boolean);
    if (!ids.length) return 0;

    let total = 0;
    // PocketBase filters are a query string, so chunk the OR-list to stay well
    // inside any URL length limit on a large firm. `user_id` (not `user`) is the
    // ledger's field name — see agent-worker/src/limits.ts recordMonthlyUsage.
    for (let i = 0; i < ids.length; i += 40) {
      const chunk = ids.slice(i, i + 40);
      const params: Record<string, string> = { periodKey };
      const clause = chunk
        .map((id, i) => {
          params[`u${i}`] = id;
          return `user_id = {:u${i}}`;
        })
        .join(' || ');
      const filter = admin.filter(`period = {:periodKey} && (${clause})`, params);
      const rows = await admin.collection('usage_periods').getFullList({ filter, fields: 'amount' });
      for (const row of rows as unknown as Record<string, unknown>[]) {
        total += Number(row.amount) || 0;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

// ---- Run tenancy + firm budget ----

export class OrgBudgetExceededError extends Error {
  readonly code = 'org_budget_exceeded' as const;
  constructor(
    readonly orgName: string,
    readonly spend: number,
    readonly budget: number,
  ) {
    super(`${orgName} has reached its monthly AI budget.`);
    this.name = 'OrgBudgetExceededError';
  }
}

export function orgBudgetErrorBody(err: OrgBudgetExceededError) {
  return {
    error: `${err.orgName} has reached its firm-wide monthly AI budget. A firm administrator can raise it in Settings > Firm.`,
    code: err.code,
    spend: Math.round(err.spend * 100) / 100,
    budget: Math.round(err.budget * 100) / 100,
  };
}

// Firm spend is a sum over every member's ledger row, so it is the expensive
// half of the pre-run check. A short TTL keeps a burst of runs from re-summing
// it each time; the window is small enough that an overshoot past the budget is
// bounded by a minute of spend, not a day of it.
const SPEND_TTL_MS = 60_000;
const spendCache = new Map<string, { at: number; spend: number }>();

export function invalidateOrgSpend(orgId?: string): void {
  if (orgId) spendCache.delete(orgId);
  else spendCache.clear();
}

/**
 * Firm-wide budget gate, layered UNDER the existing per-user cap in
 * `enforceQuota`. Both apply: a member inside their own cap is still blocked
 * once the firm's pooled budget is gone, which is the control a managing partner
 * actually asks for ("I don't want to find out in arrears").
 *
 * No org, or a budget of 0, means no firm ceiling — the pre-v4 behavior.
 */
export async function enforceOrgBudget(ctx: OrgContext, opts: { now?: Date } = {}): Promise<void> {
  const org = ctx.org;
  if (!org || !(org.monthlyBudgetUsd > 0)) return;

  const now = opts.now ?? new Date();
  const periodKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  const cached = spendCache.get(org.id);
  const spend =
    cached && Date.now() - cached.at < SPEND_TTL_MS
      ? cached.spend
      : await loadOrgPeriodSpend(org.id, periodKey).then((value) => {
          spendCache.set(org.id, { at: Date.now(), spend: value });
          return value;
        });

  if (spend >= org.monthlyBudgetUsd) {
    throw new OrgBudgetExceededError(org.name, spend, org.monthlyBudgetUsd);
  }
}

/**
 * The tenancy columns to stamp on a new `agent_runs` row.
 *
 * Denormalized deliberately: matter billback filters by org + period + case, and
 * joining runs -> users -> memberships on every report is three round-trips per
 * query against a table that only grows. Stamping at write time also freezes the
 * attribution — a fee-earner who later moves practice group does not silently
 * rewrite last quarter's cost allocation.
 *
 * Never throws: tenancy is metadata, and a lookup failure must not stop a run.
 */
export async function orgRunFields(
  userId: string,
  caseId?: string,
): Promise<{ org_id?: string; practice_group?: string }> {
  try {
    const ctx = await resolveOrgContext(userId);
    if (!ctx.org) return {};
    // The MATTER's practice group wins over the person's: cost belongs to the
    // work, not to whoever happened to run it.
    let practiceGroup = ctx.membership?.practiceGroup;
    if (caseId) {
      const admin = await getPocketBaseAdmin();
      if (admin) {
        const record = await admin
          .collection('cases')
          .getOne(caseId, { fields: 'practice_group' })
          .catch(() => null);
        const fromCase = (record as unknown as { practice_group?: string } | null)?.practice_group;
        if (fromCase) practiceGroup = fromCase;
      }
    }
    return { org_id: ctx.org.id, ...(practiceGroup ? { practice_group: practiceGroup } : {}) };
  } catch {
    return {};
  }
}
