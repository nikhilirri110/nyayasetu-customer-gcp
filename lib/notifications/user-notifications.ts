/**
 * Writing to the user's notification inbox (the `notifications` collection).
 *
 * Server-only: always uses the PocketBase superuser client. The collection's
 * create rule requires case membership, which system notifications — "reconnect
 * your Gmail" — have no caseId for. Creating them server-side keeps that rule
 * tight rather than widening client write access for one internal writer.
 *
 * Mirrored in agent-worker/src/lib/user-notifications.ts; the worker is a
 * separate package and cannot import from here.
 */
import { getPocketBaseAdmin } from '@/lib/pocketbase-admin';

export interface UserNotificationInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  caseId?: string;
  /** Mandatory notices sit pinned in the panel until explicitly acknowledged. */
  mandatory?: boolean;
  /** Collapses repeat reports of one ongoing condition into a single notice. */
  dedupeKey?: string;
}

/**
 * Create a notification, skipping it when an UNACKNOWLEDGED one with the same
 * dedupeKey already exists.
 *
 * Keying on unacknowledged (not merely existing) is the whole point: a user who
 * clicks "Got it" without actually reconnecting should hear about it again the
 * next time the connector fails, rather than being silenced permanently by one
 * dismissal. Returns true when a record was created.
 *
 * Uniqueness is enforced by a PARTIAL UNIQUE INDEX in PocketBase —
 * `idx_notifications_dedupe_open` on (user_id, dedupeKey) WHERE dedupeKey != ''
 * AND acknowledgedAt = ''. The read below is only a cheap fast path: two
 * concurrent callers (the worker mid-run and the panel's health check, or two
 * open tabs) both see zero and both proceed, which is exactly how duplicates
 * appeared in testing. The index is what actually makes this safe; acknowledging
 * sets acknowledgedAt, dropping the row out of the index so the next genuine
 * failure can raise a fresh notice.
 */
export async function createUserNotification(input: UserNotificationInput): Promise<boolean> {
  const admin = await getPocketBaseAdmin();
  if (!admin) return false;

  try {
    if (input.dedupeKey) {
      const existing = await admin.collection('notifications').getList(1, 1, {
        filter: `user_id = "${input.userId}" && dedupeKey = "${input.dedupeKey}" && acknowledgedAt = ""`,
        fields: 'id',
      });
      if (existing.totalItems > 0) return false;
    }

    await admin.collection('notifications').create({
      user_id: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link ?? '',
      caseId: input.caseId ?? '',
      mandatory: input.mandatory ?? false,
      dedupeKey: input.dedupeKey ?? '',
    });
    return true;
  } catch (error) {
    // The unique index rejecting a duplicate is the system working, not a
    // failure — report it as "did not create" without the alarming log line.
    if (isDuplicateKey(error)) return false;
    // Notifications are a side channel. Failing to write one must never break
    // the operation that triggered it.
    console.warn('[notifications] could not create notification:', (error as Error).message);
    return false;
  }
}

/** A PocketBase/SQLite unique-constraint rejection, however it surfaces. */
export function isDuplicateKey(error: unknown): boolean {
  const message = JSON.stringify(
    (error as { response?: unknown; message?: string })?.response ?? (error as Error)?.message ?? '',
  ).toLowerCase();
  return message.includes('unique') || message.includes('validation_not_unique');
}
