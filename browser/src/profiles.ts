// Where each browser keeps its Chrome profile. No Playwright here, so the
// root test run (which does not install the browser package) can load it.
import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export const ID = /^[a-z0-9]{6,40}$/;

/**
 * Where a browser's profile lives. With the firm known (the engine sends it,
 * the live-view ticket carries it) profiles sit under firm-<id>/, so one
 * firm's saved portal sessions never share a directory with another's. A
 * profile made before firms were known is moved into its firm's directory the
 * first time the firm is known; without a firm an existing firm directory is
 * found by id, else the old flat location is used.
 */
export function profileDir(root: string, id: string, firm?: string): string {
  const flat = join(root, id);
  if (firm && ID.test(firm)) {
    const dir = join(root, `firm-${firm}`, id);
    if (!existsSync(dir) && existsSync(flat)) {
      mkdirSync(join(root, `firm-${firm}`), { recursive: true, mode: 0o700 });
      try { renameSync(flat, dir); } catch { /* keep using the new, empty one */ }
    }
    return dir;
  }
  try {
    for (const d of readdirSync(root)) if (d.startsWith('firm-') && existsSync(join(root, d, id))) return join(root, d, id);
  } catch { /* no profiles yet */ }
  return flat;
}
