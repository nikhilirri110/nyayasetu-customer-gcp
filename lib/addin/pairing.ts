/**
 * Pairing an Office add-in to a LISA account.
 *
 * The problem: a Word task pane runs in an embedded webview with its own cookie
 * jar and no access to the browser session the lawyer is already signed into.
 * Every obvious answer is worse than it looks — asking for a password breaks
 * every Google-OAuth user, a full OAuth dance needs a client registration and a
 * redirect surface Office does not make easy, and a long-lived API key is a new
 * credential class to issue, store, rotate and revoke.
 *
 * So this does the smallest correct thing: a **one-time transfer of the session
 * the user already has**, exactly like pairing a TV app. Signed in on the web,
 * the user generates a short code; the add-in exchanges it once, within five
 * minutes, for that session's own bearer token. No new auth model, no new
 * authorization surface — the add-in is then just another client holding a
 * normal PocketBase token, and every existing route authorizes it the same way
 * it authorizes the browser.
 *
 * The trade is that the add-in's access expires with the session that minted it.
 * That is the honest behavior: the add-in cannot outlive the login it came from,
 * and when it lapses it says "reconnect in LISA" rather than silently holding
 * credentials for a user who has left the firm.
 *
 * Codes are stored HASHED. The row also carries the token itself, which is why
 * `addin_pairings` is superuser-only and both fields are hidden.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type PocketBase from 'pocketbase';

export const PAIRING_COLLECTION = 'addin_pairings';

/** Codes live five minutes. Long enough to alt-tab, short enough to not matter if seen. */
export const PAIRING_TTL_MS = 5 * 60_000;

/**
 * Crockford-style alphabet: no I, L, O, U, or 0/1. A pairing code is read off one
 * screen and typed into another, so the characters people confuse are removed
 * rather than explained.
 */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;

export function generatePairingCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  // Grouped for reading aloud: "K7M2-9XPQ".
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

export function hashCode(code: string): string {
  return createHash('sha256').update(normalizeCode(code)).digest('hex');
}

/** Constant-time compare so a wrong code cannot be narrowed by response timing. */
function hashesMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export interface PairingRecord {
  id: string;
  code_hash: string;
  token: string;
  user: string;
  expires: string;
  used: boolean;
  client: string;
}

/**
 * Mint a pairing code for an already-authenticated session.
 *
 * Any unused code the same user already has is invalidated first: two live codes
 * for one account is a strictly worse security position than one, and the UI
 * only ever shows the newest.
 */
export async function createPairing(
  admin: PocketBase,
  args: { userId: string; token: string; client?: string },
): Promise<{ code: string; expiresAt: string }> {
  const code = generatePairingCode();
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();

  const stale = await admin
    .collection(PAIRING_COLLECTION)
    .getFullList({
      filter: admin.filter('user = {:user} && used = false', { user: args.userId }),
      fields: 'id',
    })
    .catch(() => []);
  await Promise.allSettled(
    stale.map((row) => admin.collection(PAIRING_COLLECTION).delete(row.id)),
  );

  await admin.collection(PAIRING_COLLECTION).create({
    code_hash: hashCode(code),
    token: args.token,
    user: args.userId,
    expires: expiresAt,
    used: false,
    client: (args.client ?? 'word').slice(0, 40),
  });

  return { code, expiresAt };
}

export type ExchangeResult =
  | { ok: true; token: string; userId: string }
  | { ok: false; reason: 'not_found' | 'expired' | 'used' };

/**
 * Redeem a code exactly once.
 *
 * Deliberately returns the same `not_found` for a code that never existed and
 * one belonging to another user — there is nothing to learn from the difference,
 * and distinguishing them turns the endpoint into an oracle.
 */
export async function redeemPairing(admin: PocketBase, rawCode: string): Promise<ExchangeResult> {
  const hash = hashCode(rawCode);
  if (!hash) return { ok: false, reason: 'not_found' };

  const row = await admin
    .collection(PAIRING_COLLECTION)
    .getFirstListItem(admin.filter('code_hash = {:hash}', { hash }))
    .catch(() => null);
  if (!row) return { ok: false, reason: 'not_found' };

  const record = row as unknown as PairingRecord;
  if (!hashesMatch(record.code_hash, hash)) return { ok: false, reason: 'not_found' };
  if (record.used) return { ok: false, reason: 'used' };
  if (new Date(record.expires).getTime() < Date.now()) return { ok: false, reason: 'expired' };

  // Burn it before returning the token. If the update fails we refuse rather
  // than hand out a code that could be redeemed twice.
  try {
    await admin.collection(PAIRING_COLLECTION).update(record.id, { used: true });
  } catch {
    return { ok: false, reason: 'not_found' };
  }

  return { ok: true, token: record.token, userId: record.user };
}

/**
 * Delete expired and spent codes. Called opportunistically on mint rather than
 * from a cron: the table only grows when someone pairs, so the write path is
 * exactly where the cleanup belongs.
 */
export async function prunePairings(admin: PocketBase): Promise<void> {
  const cutoff = new Date(Date.now() - PAIRING_TTL_MS).toISOString();
  try {
    const stale = await admin.collection(PAIRING_COLLECTION).getFullList({
      filter: admin.filter('expires < {:cutoff} || used = true', { cutoff }),
      fields: 'id',
    });
    await Promise.allSettled(stale.map((row) => admin.collection(PAIRING_COLLECTION).delete(row.id)));
  } catch {
    /* housekeeping must never fail the request that triggered it */
  }
}
