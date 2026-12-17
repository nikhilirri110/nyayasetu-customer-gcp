/**
 * Pure read-model helpers for the notification panel.
 *
 * Split out from the hook so the badge count and the mandatory/dismissable
 * partition can be unit-tested over fixtures without React or PocketBase.
 */

export interface NotificationRecord {
  id: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  caseId?: string;
  mandatory?: boolean;
  /** Empty string or undefined when unset — PocketBase stores blank dates as ''. */
  readAt?: string;
  acknowledgedAt?: string;
  created?: string;
}

/** PocketBase writes unset dates as '', so a truthiness check is not enough. */
function isSet(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

export function isAcknowledged(n: NotificationRecord): boolean {
  return isSet(n.acknowledgedAt);
}

export function isRead(n: NotificationRecord): boolean {
  return isSet(n.readAt);
}

/**
 * Notices that demand an explicit "Got it". A mandatory notification that has
 * been acknowledged drops into the ordinary list rather than vanishing, so the
 * user can still find what they dismissed.
 */
export function actionRequired(items: NotificationRecord[]): NotificationRecord[] {
  return items.filter((n) => n.mandatory && !isAcknowledged(n));
}

/** Everything else, newest first. */
export function dismissable(items: NotificationRecord[]): NotificationRecord[] {
  return items.filter((n) => !(n.mandatory && !isAcknowledged(n)));
}

/**
 * The sidebar badge: unacknowledged mandatory notices plus unread ordinary
 * ones. Mandatory items keep counting even after the panel has been opened —
 * merely seeing "reconnect Gmail" is not the same as dealing with it.
 */
export function badgeCount(items: NotificationRecord[]): number {
  return items.filter((n) => (n.mandatory ? !isAcknowledged(n) : !isRead(n))).length;
}

/** Newest first; records without a `created` sort last rather than throwing. */
export function byNewest(a: NotificationRecord, b: NotificationRecord): number {
  return Date.parse(b.created ?? '') - Date.parse(a.created ?? '') || 0;
}
