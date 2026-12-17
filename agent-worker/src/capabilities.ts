/**
 * Worker-side copy of the Settings > Capabilities on/off state — only the
 * capabilities this worker actually gates something on. Duplicated from the
 * app's lib/capabilities/capabilities.ts by design (separate packages, no
 * shared imports — same pattern as skill-settings.ts / limits.ts). Read with
 * a short TTL cache, refreshed from the same `global/capabilities` record the
 * Settings > Capabilities tab writes via POST /api/capabilities.
 */
export const CAPABILITIES_GLOBAL_ID = 'capabilities';

export type CapabilityId =
  | 'legal_research'
  | 'web_search'
  | 'courtlistener'
  | 'indiankanoon'
  | 'indiacode'
  | 'skills'
  | 'semantic_search'
  | 'firm_knowledge';

export type CapabilitiesConfig = Record<CapabilityId, boolean>;

export const DEFAULT_CAPABILITIES: CapabilitiesConfig = {
  legal_research: true,
  web_search: true,
  courtlistener: true,
  indiankanoon: true,
  indiacode: true,
  skills: true,
  semantic_search: true,
  firm_knowledge: true,
};

/**
 * Capabilities a commercial plan may not switch on. Mirrors
 * PLAN_LOCKED_CAPABILITIES in lib/org/types.ts — only the entries this worker
 * gates on. Applied AFTER the org's own overrides so a downgrade withdraws the
 * feature immediately, without anyone having to remember to flip each toggle.
 */
const PLAN_LOCKED: Record<string, CapabilityId[]> = {
  trial: ['firm_knowledge'],
  professional: [],
  enterprise: [],
};

const CAPABILITIES_TTL_MS = 60_000;
let lastLoad = 0;
let activeCapabilities: CapabilitiesConfig = { ...DEFAULT_CAPABILITIES };

function extractData(record: Record<string, unknown> | undefined): unknown {
  if (!record) return undefined;
  return record.data ?? record.capabilities ?? record.value;
}

export function sanitizeCapabilities(raw: unknown): CapabilitiesConfig {
  const next = { ...DEFAULT_CAPABILITIES };
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  for (const key of Object.keys(DEFAULT_CAPABILITIES) as CapabilityId[]) {
    if (typeof source[key] === 'boolean') next[key] = source[key] as boolean;
  }
  return next;
}

export function getCapabilities(): CapabilitiesConfig {
  return activeCapabilities;
}

export async function refreshCapabilitiesFromGlobal(
  pb: { collection: (name: string) => { getOne: (id: string) => Promise<any> } },
  opts: { force?: boolean } = {},
): Promise<void> {
  const now = Date.now();
  if (!opts.force && now - lastLoad < CAPABILITIES_TTL_MS) return;
  lastLoad = now;
  try {
    const record = await pb.collection('global').getOne(CAPABILITIES_GLOBAL_ID);
    activeCapabilities = sanitizeCapabilities(extractData(record));
  } catch {
    activeCapabilities = sanitizeCapabilities(undefined);
  }
}

// ---- Per-firm layering (v4) ----

const ORG_TTL_MS = 60_000;
const orgCache = new Map<string, { at: number; caps: CapabilitiesConfig }>();

export function invalidateOrgCapabilities(orgId?: string): void {
  if (orgId) orgCache.delete(orgId);
  else orgCache.clear();
}

/**
 * Effective capabilities for one run: the platform baseline (the `global`
 * record this module already caches), overlaid with the firm's own overrides,
 * then masked by what the firm's plan permits.
 *
 * Returns a VALUE rather than mutating the module singleton on purpose. The
 * singleton is safe while it holds one platform-wide answer; making it hold a
 * per-tenant answer would race across concurrent runs on the same worker
 * instance and hand one firm another firm's feature flags.
 */
export async function effectiveCapabilities(
  admin: { collection: (name: string) => { getOne: (id: string) => Promise<any> } } | null,
  orgId: string | undefined,
): Promise<CapabilitiesConfig> {
  const base = getCapabilities();
  if (!admin || !orgId) return base;

  const hit = orgCache.get(orgId);
  if (hit && Date.now() - hit.at < ORG_TTL_MS) return hit.caps;

  let caps: CapabilitiesConfig = { ...base };
  try {
    const org = await admin.collection('organizations').getOne(orgId);
    const overrides = (org?.capabilities ?? {}) as Record<string, unknown>;
    for (const key of Object.keys(DEFAULT_CAPABILITIES) as CapabilityId[]) {
      if (typeof overrides[key] === 'boolean') caps[key] = overrides[key] as boolean;
    }
    for (const locked of PLAN_LOCKED[String(org?.plan ?? 'trial')] ?? []) {
      caps[locked] = false;
    }
  } catch {
    // No organizations collection (pre-v4 schema) or a transient failure — the
    // platform baseline is the correct, unchanged answer.
    caps = base;
  }

  orgCache.set(orgId, { at: Date.now(), caps });
  return caps;
}
