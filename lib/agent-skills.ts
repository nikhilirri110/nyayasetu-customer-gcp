import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const SKILLS_GLOBAL_ID = 'skills';

export type AgentSkillDefinition = {
  id: string;
  label: string;
  description: string;
};

export type AgentSkillSettings = Record<string, boolean>;

const SKILLS_DIR = join(process.cwd(), 'agent-worker', 'skills');

function humanizeSkillId(id: string) {
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function frontmatterValue(source: string, key: string) {
  const match = source.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return match?.[1]?.trim().replace(/^["']|["']$/g, '') || undefined;
}

export async function listAgentSkills(): Promise<AgentSkillDefinition[]> {
  let entries;
  try {
    entries = await readdir(SKILLS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }

  const skills = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const id = entry.name;
        const fallback: AgentSkillDefinition = {
          id,
          label: humanizeSkillId(id),
          description: 'Bundled agent skill.',
        };
        try {
          const source = await readFile(join(SKILLS_DIR, id, 'SKILL.md'), 'utf8');
          const title = source.match(/^#\s+(.+)$/m)?.[1]?.trim();
          return {
            id,
            label: title || humanizeSkillId(frontmatterValue(source, 'name') || id),
            description: frontmatterValue(source, 'description') || fallback.description,
          };
        } catch {
          return fallback;
        }
      })
  );

  return skills.sort((a, b) => a.label.localeCompare(b.label));
}

export function sanitizeAgentSkillSettings(
  raw: unknown,
  skills: AgentSkillDefinition[]
): AgentSkillSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const next: AgentSkillSettings = {};
  for (const skill of skills) {
    next[skill.id] = typeof source[skill.id] === 'boolean' ? source[skill.id] as boolean : true;
  }
  return next;
}
