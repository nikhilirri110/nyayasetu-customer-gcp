// Archived matters: hidden from lists, the shell, Today and Nyaya Setu (chat, voice,
// phone, MCP) unless opened directly or asked for. Nothing is deleted; the
// status before archiving is kept so restoring puts it back. Pure: safe on the
// client, the server and in tests.
import type { MatterRecord } from './types';
import { terms } from '@/lib/os/country';

export type MatterStatus = MatterRecord['status'];
type Sortable = { status?: string; last_activity?: string; updated?: string };

export const ARCHIVED = 'archived' as const;
/** PocketBase filter for "not archived" on a matters query (prefix with `matter.` on child collections). */
export const NOT_ARCHIVED = 'status != "archived"';
const LIVE_STATUSES: MatterStatus[] = ['onboarding', 'active', 'on_hold', 'closed'];

export const isArchived = (m?: { status?: string } | null) => m?.status === ARCHIVED;

/** Nyaya Setu's order: active, onboarding, on hold, closed, archived; then latest activity. */
const RANK: Record<string, number> = { active: 0, onboarding: 1, on_hold: 2, closed: 3, archived: 4 };
export function sortForLisa<T extends Sortable>(list: T[]): T[] {
  const t = (m: Sortable) => String(m.last_activity || m.updated || '');
  return [...list].sort((a, b) => (RANK[a.status || ''] ?? 2) - (RANK[b.status || ''] ?? 2) || (t(a) < t(b) ? 1 : t(a) > t(b) ? -1 : 0));
}

/** The matters Nyaya Setu should be aware of: archived only when asked for. */
export function visibleForLisa<T extends Sortable>(list: T[], opts: { includeArchived?: boolean } = {}): T[] {
  // Deleted matters (lib/os/data-exit.ts) never: they are gone until a firm admin restores them.
  const live = list.filter((m) => m.status !== 'deleted');
  return sortForLisa(opts.includeArchived ? live : live.filter((m) => !isArchived(m)));
}

/** Field changes to archive a matter. Throws (409) if it already is. */
export function archivePatch(m: { status?: string }, now = new Date()) {
  if (isArchived(m)) throw Object.assign(new Error(`This ${terms().matter} is already archived`), { status: 409 });
  const from = LIVE_STATUSES.includes(m.status as MatterStatus) ? m.status! : 'active';
  return { status: ARCHIVED, archived_from: from, archived_at: now.toISOString() };
}

/** Field changes to restore an archived matter to the status it had. */
export function unarchivePatch(m: { status?: string; archived_from?: string }) {
  if (!isArchived(m)) throw Object.assign(new Error(`This ${terms().matter} is not archived`), { status: 409 });
  const to = LIVE_STATUSES.includes(m.archived_from as MatterStatus) ? m.archived_from! : 'active';
  return { status: to as MatterStatus, archived_from: '', archived_at: '' };
}

/**
 * A spoken or typed name against the caller's matters. Non-archived matters win
 * ties; archived ones are reached by saying "archived" or when nothing else
 * matches. Returns the match, an ambiguity, or null.
 */
export function matchMatterByName<T extends Sortable & { name: string; number?: string; expand?: any }>(
  list: T[], ref: string,
): { match: T } | { ambiguous: T[] } | null {
  const raw = ref.toLowerCase();
  const wantArchived = /\barchived?\b/.test(raw);
  const words = raw.replace(/\b(the|matter|deal|case|archived?)\b/g, ' ').split(/\W+/).filter((w) => w.length > 2);
  if (!words.length) return null;
  const score = (m: T) => {
    const hay = `${m.name} ${m.number || ''} ${m.expand?.client?.name || ''}`.toLowerCase();
    return words.filter((w) => hay.includes(w)).length;
  };
  const scored = list.filter((m) => m.status !== 'deleted').map((m) => ({ m, s: score(m) })).filter((x) => x.s > 0);
  // Preferred pool first (archived if asked for, else live); the other pool only if it is empty.
  const pref = scored.filter((x) => isArchived(x.m) === wantArchived);
  const pool = (pref.length ? pref : scored).sort((a, b) => b.s - a.s);
  if (!pool.length) return null;
  if (pool.length > 1 && pool[0].s === pool[1].s) return { ambiguous: pool.filter((x) => x.s === pool[0].s).map((x) => x.m) };
  return { match: pool[0].m };
}
