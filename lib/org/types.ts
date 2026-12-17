/**
 * Firm tenancy — the organization model.
 *
 * Before v4 there was no firm: everything was a user plus a set of cases, and
 * org-wide settings lived in ONE `global` singleton gated by an env-var email
 * allowlist (`PLATFORM_ADMIN_EMAILS`). That works for a single deployment with
 * one customer on it; it cannot express "Wilson & Cole has 180 seats, three
 * practice groups, a $4,000/month AI budget, and litigation walled off from
 * corporate."
 *
 * v4 introduces `organizations` + `org_memberships` as the tenancy spine:
 *
 *   organizations       one firm. Owns capabilities, budget, seats, security posture.
 *   org_memberships     one person's place in it: role, practice group, status.
 *   ethical_walls       a matter screened from named people (conflicts/Chinese wall).
 *
 * Resolution order for any org-wide setting is deliberately layered so that a
 * deployment with no organizations at all keeps behaving exactly as it did:
 *
 *   organization.capabilities  ->  global/capabilities  ->  code defaults
 *
 * This module is types + pure helpers only, so it can be imported from both
 * client components and server routes. Everything that touches PocketBase lives
 * in `org-server.ts`.
 */

/**
 * Roles inside a firm. Distinct from the per-CASE roles in
 * `lib/types/collaboration.ts` (owner/admin/approver/view) — those govern one
 * matter, these govern the tenant. A firm `admin` is not automatically on any
 * matter; they administer seats, capabilities and budget.
 */
import { terms } from '@/lib/os/country';

export type OrgRole = 'owner' | 'admin' | 'member' | 'guest';

export const ORG_ROLE_ORDER: OrgRole[] = ['guest', 'member', 'admin', 'owner'];

export type MembershipStatus = 'active' | 'invited' | 'suspended';

/** Commercial tier. Drives seat limits and which capabilities may be switched on. */
export type OrgPlan = 'trial' | 'professional' | 'enterprise';

/** Where the firm's data is allowed to live. Enforced at deployment routing. */
export type DataRegion = 'us' | 'eu' | 'in' | 'uk' | 'au';

export interface OrgSecurityPolicy {
  /** Email domains that auto-join this org on first sign-in (SSO/JIT provisioning). */
  ssoDomains: string[];
  /** Require SSO — refuse password sign-in for members of this org. */
  ssoRequired: boolean;
  /** Days before an inactive session must re-authenticate. 0 = platform default. */
  sessionMaxDays: number;
  /** Retain agent transcripts for N days, then purge. 0 = keep indefinitely. */
  transcriptRetentionDays: number;
  /** Block the agent from tools that send matter data outside the tenant (web search, connectors). */
  restrictExternalTools: boolean;
}

export const DEFAULT_SECURITY_POLICY: OrgSecurityPolicy = {
  ssoDomains: [],
  ssoRequired: false,
  sessionMaxDays: 0,
  transcriptRetentionDays: 0,
  restrictExternalTools: false,
};

export interface Organization {
  id: string;
  name: string;
  /** URL-safe short name, unique. Used for SSO callbacks and invite links. */
  slug: string;
  plan: OrgPlan;
  /** Paid seats. `active` memberships beyond this are blocked at invite time. */
  seats: number;
  /** Firm-wide monthly AI spend ceiling in USD. 0 = no firm ceiling (per-user caps still apply). */
  monthlyBudgetUsd: number;
  /** Per-capability overrides, layered over `global/capabilities`. Partial by design. */
  capabilities?: Record<string, boolean>;
  dataRegion: DataRegion;
  security?: Partial<OrgSecurityPolicy>;
  /** Practice groups the firm has defined. Free text, used for member grouping and billback. */
  practiceGroups?: string[];
  /** Firm letterhead / house-style defaults handed to the drafting skills. */
  houseStyle?: OrgHouseStyle;
  created?: string;
  updated?: string;
}

/**
 * The firm's drafting identity. Fed into the document-drafting skills so output
 * comes out on the firm's letterhead in the firm's voice, not a generic template.
 * This is the difference between "the AI wrote a letter" and "the AI wrote OUR letter."
 */
export interface OrgHouseStyle {
  firmLegalName?: string;
  addressLines?: string[];
  phone?: string;
  email?: string;
  website?: string;
  /** Vault document id of a .docx whose header/footer is lifted as letterhead. */
  letterheadDocumentId?: string;
  /** e.g. "Times New Roman" — passed through to legal_docx.py. */
  bodyFont?: string;
  bodyFontSizePt?: number;
  /** Free-text drafting conventions the agent must follow ("we use 'shall', never 'will'"). */
  draftingConventions?: string;
  /** Default governing law / seat for firm templates. */
  defaultGoverningLaw?: string;
}

export interface OrgMembership {
  id: string;
  org: string;
  user: string;
  role: OrgRole;
  status: MembershipStatus;
  /** Free text, matched against `Organization.practiceGroups`. */
  practiceGroup?: string;
  title?: string;
  /** Per-seat monthly cap in USD. Overrides the user-level cap; 0/undefined = fall through. */
  monthlyCapUsd?: number;
  invitedBy?: string;
  created?: string;
  updated?: string;
}

/** A membership joined with the user record, for the admin members table. */
export interface OrgMemberView extends OrgMembership {
  name?: string;
  email?: string;
  avatar?: string;
  /** Current-period spend in USD, marked up for display. */
  periodSpend?: number;
  lastActive?: string;
}

/**
 * An ethical wall. Named users are DENIED access to the matter regardless of any
 * case membership they hold — a deny rule evaluated after the allow rules, so it
 * cannot be defeated by someone granting themselves case access.
 */
export interface EthicalWall {
  id: string;
  org: string;
  caseId: string;
  /** User ids screened OUT of this matter. */
  blockedUsers: string[];
  /** Allowlist mode: when non-empty, ONLY these users may access the matter. */
  allowedUsers?: string[];
  reason?: string;
  createdBy?: string;
  created?: string;
}

// ---- Pure helpers (safe on the client) ----

export function roleAtLeast(role: OrgRole | null | undefined, required: OrgRole): boolean {
  if (!role) return false;
  return ORG_ROLE_ORDER.indexOf(role) >= ORG_ROLE_ORDER.indexOf(required);
}

/** Firm administration (seats, capabilities, budget, walls) requires admin or owner. */
export function canAdministerOrg(role: OrgRole | null | undefined): boolean {
  return roleAtLeast(role, 'admin');
}

/** Only the owner may change the plan, transfer ownership, or delete the org. */
export function canManageBilling(role: OrgRole | null | undefined): boolean {
  return role === 'owner';
}

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  owner: 'Owner',
  admin: 'Administrator',
  member: 'Member',
  guest: 'Guest',
};

export const ORG_ROLE_DESCRIPTIONS: Record<OrgRole, string> = {
  owner: 'Full control including plan, billing and ownership transfer.',
  admin: 'Manage seats, capabilities, budgets, ethical walls and the knowledge library.',
  get member() { return `Normal fee-earner access. Works on the ${terms().matters} they are a member of.`; },
  get guest() { return `External collaborator (client, co-counsel). ${terms().Matter} access only, no firm-wide surfaces.`; },
};

/** Seat limits per plan. `enterprise` is negotiated, so a stored seat count wins. */
export const PLAN_DEFAULT_SEATS: Record<OrgPlan, number> = {
  trial: 5,
  professional: 50,
  enterprise: 1000,
};

/**
 * Capabilities a plan may not switch on, regardless of the toggle. Keeps the
 * commercial tiers honest without a second pricing config to keep in sync.
 */
export const PLAN_LOCKED_CAPABILITIES: Record<OrgPlan, string[]> = {
  trial: [
    'sso_saml',
    'data_residency',
    'dms_integrations',
    'public_api_webhooks',
    'enterprise_knowledge',
    'firm_knowledge',
    'ethical_walls',
  ],
  professional: ['data_residency', 'ethical_walls'],
  enterprise: [],
};

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Normalize whatever PocketBase returns into a well-formed Organization. */
export function normalizeOrg(raw: Record<string, unknown> | null | undefined): Organization | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const plan = (['trial', 'professional', 'enterprise'] as const).includes(raw.plan as OrgPlan)
    ? (raw.plan as OrgPlan)
    : 'trial';
  return {
    id: String(raw.id),
    name: String(raw.name ?? 'Untitled firm'),
    slug: String(raw.slug ?? ''),
    plan,
    seats: Number(raw.seats) > 0 ? Number(raw.seats) : PLAN_DEFAULT_SEATS[plan],
    monthlyBudgetUsd: Number(raw.monthly_budget_usd) || 0,
    capabilities:
      raw.capabilities && typeof raw.capabilities === 'object'
        ? (raw.capabilities as Record<string, boolean>)
        : undefined,
    dataRegion: (['us', 'eu', 'in', 'uk', 'au'] as const).includes(raw.data_region as DataRegion)
      ? (raw.data_region as DataRegion)
      : 'us',
    security:
      raw.security && typeof raw.security === 'object'
        ? (raw.security as Partial<OrgSecurityPolicy>)
        : undefined,
    practiceGroups: Array.isArray(raw.practice_groups) ? (raw.practice_groups as string[]) : [],
    houseStyle:
      raw.house_style && typeof raw.house_style === 'object' ? (raw.house_style as OrgHouseStyle) : undefined,
    created: raw.created as string | undefined,
    updated: raw.updated as string | undefined,
  };
}

export function normalizeMembership(
  raw: Record<string, unknown> | null | undefined,
): OrgMembership | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const role = (ORG_ROLE_ORDER as string[]).includes(raw.role as string) ? (raw.role as OrgRole) : 'member';
  const status = (['active', 'invited', 'suspended'] as const).includes(raw.status as MembershipStatus)
    ? (raw.status as MembershipStatus)
    : 'active';
  return {
    id: String(raw.id),
    org: String(raw.org ?? ''),
    user: String(raw.user ?? ''),
    role,
    status,
    practiceGroup: (raw.practice_group as string) || undefined,
    title: (raw.title as string) || undefined,
    monthlyCapUsd: Number(raw.monthly_cap_usd) || undefined,
    invitedBy: (raw.invited_by as string) || undefined,
    created: raw.created as string | undefined,
    updated: raw.updated as string | undefined,
  };
}

/** Effective monthly cap for a seat: membership override wins over the user-level cap. */
export function seatCapUsd(
  membership: Pick<OrgMembership, 'monthlyCapUsd'> | null | undefined,
  userCapUsd: number,
): number {
  const seat = Number(membership?.monthlyCapUsd) || 0;
  return seat > 0 ? seat : userCapUsd;
}
