/**
 * Access proof for retrieval.
 *
 * `document_chunks` is superuser-only, so the tool that reads it has to establish
 * for itself that the caller is entitled to the matter. Rather than reimplement
 * the case-access rules here — and risk them drifting from the ones PocketBase
 * already enforces on `cases` — this asks the question the cheapest honest way:
 * can the CALLER'S OWN token read the case record?
 *
 * If yes, PocketBase's existing (already security-reviewed) `cases` rule has
 * granted access and we are simply not re-deciding it. If no, retrieval refuses.
 * One round-trip, no duplicated policy, and it stays correct automatically when
 * the case rules change.
 *
 * On top of that sits the ethical wall: a firm-level deny list checked AFTER the
 * allow decision, so a conflicts screen cannot be defeated by someone adding
 * themselves to the matter. That check runs against the superuser client because
 * the wall itself must not be readable by the person it screens out.
 */
import type PocketBase from 'pocketbase';

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; ok: boolean }>();

export function invalidateAccessCache(): void {
  cache.clear();
}

/**
 * True when `userPb` (a client authenticated as the run's user) can read the case.
 * Cached briefly — a single agent turn can call retrieval a dozen times, and each
 * one paying for a case read would be pure latency.
 */
export async function canReadCase(userPb: PocketBase, caseId: string): Promise<boolean> {
  if (!caseId) return false;
  const key = `${userPb.authStore.record?.id ?? 'anon'}:${caseId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ok;

  let ok = false;
  try {
    await userPb.collection('cases').getOne(caseId, { fields: 'id' });
    ok = true;
  } catch {
    ok = false;
  }
  cache.set(key, { at: Date.now(), ok });
  return ok;
}

/**
 * Firm-level conflicts screen. Returns true when the user is walled OFF.
 *
 * Fails OPEN on a lookup error, by design: the wall is a compliance control on
 * top of case membership, not the only thing between a user and the data, and a
 * transient PocketBase failure must not lock an entire firm out of its matters.
 * The allowlist mode still fails CLOSED for anyone not named, because that mode
 * exists precisely to say "only these four people."
 */
export async function isWalledOff(
  admin: PocketBase | null,
  caseId: string,
  userId: string,
): Promise<boolean> {
  if (!admin || !caseId || !userId) return false;
  try {
    const res = await admin
      .collection('ethical_walls')
      .getList(1, 1, { filter: admin.filter('caseId = {:caseId}', { caseId }) });
    const wall = res.items[0] as unknown as Record<string, unknown> | undefined;
    if (!wall) return false;
    const blocked = Array.isArray(wall.blocked_users) ? (wall.blocked_users as string[]) : [];
    if (blocked.includes(userId)) return true;
    const allowed = Array.isArray(wall.allowed_users) ? (wall.allowed_users as string[]) : [];
    return allowed.length > 0 && !allowed.includes(userId);
  } catch {
    return false;
  }
}

/**
 * Combined gate used by every retrieval entry point: the caller must be able to
 * read the case AND must not be screened off it.
 */
export async function assertCaseReadable(
  userPb: PocketBase,
  admin: PocketBase | null,
  caseId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!(await canReadCase(userPb, caseId))) {
    return { ok: false, reason: 'You do not have access to this case.' };
  }
  const userId = userPb.authStore.record?.id;
  if (userId && (await isWalledOff(admin, caseId, String(userId)))) {
    // Deliberately vague to the agent: naming the wall tells a screened user
    // that the matter exists and that they were specifically excluded from it.
    return { ok: false, reason: 'This matter is not available to you.' };
  }
  return { ok: true };
}
