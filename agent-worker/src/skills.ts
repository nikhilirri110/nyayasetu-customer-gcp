/**
 * Per-run workspace + Skills setup.
 *
 * The Claude Agent SDK discovers Skills from `<cwd>/.claude/skills/*` when
 * `settingSources` includes "project". We create an isolated workspace per run
 * (so concurrent runs don't trample each other's files / sessions) and copy the
 * bundled skills into it.
 */
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';
import { isSkillEnabled } from './skill-settings.js';
import { getCapabilities } from './capabilities.js';

export interface Workspace {
  cwd: string;
  cleanup: () => Promise<void>;
}

/**
 * Remove workspaces left behind by runs that died before cleanup (an OOM kill, a
 * container replacement mid-run). Cloud Run reuses warm instances across users, and
 * `/tmp` is tmpfs — so a leaked workspace both holds one case's documents where a
 * later run could reach them and permanently consumes the instance's memory.
 *
 * Called once at startup. Ignores workspaces younger than `minAgeMs` so it can
 * never delete a concurrent run's directory out from under it.
 */
export async function sweepStaleWorkspaces(minAgeMs = 60 * 60 * 1000): Promise<number> {
  let removed = 0;
  try {
    const entries = await readdir(config.workspaceRoot, { withFileTypes: true });
    const cutoff = Date.now() - minAgeMs;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = join(config.workspaceRoot, entry.name);
      try {
        const info = await stat(dir);
        if (info.mtimeMs > cutoff) continue;
        await rm(dir, { recursive: true, force: true });
        removed++;
      } catch {
        /* raced with another cleanup — fine */
      }
    }
  } catch {
    // The root not existing yet is the normal cold-start case.
    return removed;
  }
  if (removed > 0) console.log(`[skills] swept ${removed} stale workspace(s) from ${config.workspaceRoot}`);
  return removed;
}

export async function prepareWorkspace(runId: string): Promise<Workspace> {
  const cwd = join(config.workspaceRoot, runId);
  const skillsDest = join(cwd, '.claude', 'skills');
  await mkdir(skillsDest, { recursive: true });

  // The master Skills capability toggle (Settings > Capabilities) overrides every
  // per-skill toggle — off means no skill loads at all, regardless of individual
  // settings. Call refreshCapabilitiesFromGlobal(pb) / refreshSkillSettingsFromGlobal(pb)
  // before this to pick up recent toggles.
  if (existsSync(config.skillsSrcDir) && getCapabilities().skills !== false) {
    // Only copy skills the Settings > Skills tab has left enabled — a run
    // must never call into a skill the org just turned off. isSkillEnabled
    // falls back to "enabled" for anything never explicitly toggled off.
    const entries = await readdir(config.skillsSrcDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!isSkillEnabled(entry.name)) continue;
      await cp(join(config.skillsSrcDir, entry.name), join(skillsDest, entry.name), { recursive: true });
    }
  } else if (!existsSync(config.skillsSrcDir)) {
    console.warn(`[skills] source dir not found: ${config.skillsSrcDir}`);
  }

  return {
    cwd,
    cleanup: async () => {
      try {
        await rm(cwd, { recursive: true, force: true });
      } catch (err) {
        console.warn(`[skills] cleanup failed for ${cwd}:`, (err as Error).message);
      }
    },
  };
}
