/**
 * Worker-side copy of the Settings > Skills on/off state. Duplicated from the
 * app's lib/agent-skills.ts by design (separate packages, no shared imports —
 * same pattern as limits.ts / DEFAULT_LIMITS, see that file's header). Read
 * with a short TTL cache so every run doesn't hit PocketBase, and refreshed
 * from the same `global/skills` record the Settings > Skills tab writes via
 * POST /api/skills (see app/api/skills/route.ts).
 */
export const SKILLS_GLOBAL_ID = 'skills';

export type SkillSettings = Record<string, boolean>;

export const DEFAULT_SKILL_SETTINGS: SkillSettings = {};

const SKILLS_TTL_MS = 60_000;
let lastLoad = 0;
let activeSkillSettings: SkillSettings = { ...DEFAULT_SKILL_SETTINGS };

function extractData(record: Record<string, unknown> | undefined): unknown {
  if (!record) return undefined;
  return record.data ?? record.skills ?? record.value;
}

export function sanitizeSkillSettings(raw: unknown): SkillSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const next: SkillSettings = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'boolean') next[key] = value;
  }
  return next;
}

/** A skill with no entry (or a non-boolean entry) defaults to enabled — matches
 * sanitizeAgentSkillSettings in the app, which only ever writes explicit booleans. */
export function isSkillEnabled(id: string): boolean {
  return activeSkillSettings[id] !== false;
}

export async function refreshSkillSettingsFromGlobal(
  pb: { collection: (name: string) => { getOne: (id: string) => Promise<any> } },
  opts: { force?: boolean } = {},
): Promise<void> {
  const now = Date.now();
  if (!opts.force && now - lastLoad < SKILLS_TTL_MS) return;
  lastLoad = now;
  try {
    const record = await pb.collection('global').getOne(SKILLS_GLOBAL_ID);
    activeSkillSettings = sanitizeSkillSettings(extractData(record));
  } catch {
    activeSkillSettings = sanitizeSkillSettings(undefined);
  }
}
