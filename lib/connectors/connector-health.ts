/**
 * Connector health, app side.
 *
 * `isGrantRevoked` is duplicated from agent-worker/src/lib/connector-health.ts —
 * the worker is a separate package with no path into the Next.js tree (same
 * reason lib/connectors/*.ts is duplicated there). Both copies are tested
 * against the same vendor error fixtures so they cannot silently drift.
 */
import { getPocketBaseAdmin } from '@/lib/pocketbase-admin';
import { createUserNotification } from '@/lib/notifications/user-notifications';
import type { ConnectorProvider } from '@/lib/connectors/shared';

/** Vendor errors that mean the GRANT is gone and only the user can fix it. */
const REVOKED_MARKERS = [
  'invalid_grant',
  'AADSTS700082',
  'AADSTS50173',
  'AADSTS65001',
];

/**
 * True only when the vendor said the grant itself is bad.
 *
 * A 500, a timeout or a socket error must NOT match: those are transient, and
 * flipping needs_reconnect on them would tell the user to redo an OAuth flow
 * that was never broken. `invalid_client` is deliberately excluded too — that
 * means OUR client credentials are wrong, which reconnecting cannot fix.
 */
export function isGrantRevoked(message: string | undefined | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  if (lower.includes('invalid_client')) return false;
  return REVOKED_MARKERS.some((marker) => lower.includes(marker.toLowerCase()));
}

export const CONNECTOR_LABELS: Record<string, string> = {
  gmail: 'Gmail',
  google_calendar: 'Google Calendar',
  google_meet: 'Google Meet',
  google_drive: 'Google Drive',
  google_sheets: 'Google Sheets',
  outlook_mail: 'Outlook Mail',
  outlook_calendar: 'Outlook Calendar',
  microsoft_files: 'OneDrive & SharePoint',
  teams_messages: 'Teams Messages',
  docusign: 'DocuSign',
};

export function connectorLabel(provider: string): string {
  return CONNECTOR_LABELS[provider] ?? provider;
}

export function connectorDedupeKey(provider: string): string {
  return `connector_revoked:${provider}`;
}

/**
 * Decide whether a stored connector is worth probing.
 *
 * Only expired tokens tell us anything: an access token that is still valid is
 * valid by definition, so burning a vendor refresh call on it would teach us
 * nothing and eat quota. This is what keeps the on-open health check cheap.
 */
export function needsProbe(tokenExpiresAt: string | undefined, now = Date.now()): boolean {
  const expiresAt = Date.parse(tokenExpiresAt ?? '');
  if (!Number.isFinite(expiresAt)) return true; // unparseable — treat as unknown
  return expiresAt <= now;
}

/** Flag a connector row as needing reconnection and raise the user's notice. */
export async function markConnectorRevoked(args: {
  connectorId: string;
  userId: string;
  provider: ConnectorProvider | string;
  error: string;
}): Promise<void> {
  const admin = await getPocketBaseAdmin();
  if (!admin) return;
  const label = connectorLabel(args.provider);

  try {
    await admin.collection('connectors').update(args.connectorId, {
      needs_reconnect: true,
      last_error: args.error.slice(0, 500),
    });
  } catch (error) {
    console.warn('[connectors] could not flag revoked connector:', (error as Error).message);
  }

  await createUserNotification({
    userId: args.userId,
    type: 'connector_revoked',
    title: `${label} access expired`,
    body: `LISA can no longer use your ${label} account. Reconnect it to restore access.`,
    link: '/dashboard/settings?section=connectors',
    mandatory: true,
    dedupeKey: connectorDedupeKey(args.provider),
  });
}

/** Clear the flag once a connector refreshes successfully again. */
export async function markConnectorHealthy(connector: {
  id: string;
  needs_reconnect?: boolean;
}): Promise<void> {
  if (!connector.needs_reconnect) return;
  const admin = await getPocketBaseAdmin();
  if (!admin) return;
  try {
    await admin.collection('connectors').update(connector.id, { needs_reconnect: false, last_error: '' });
  } catch (error) {
    console.warn('[connectors] could not clear revoked flag:', (error as Error).message);
  }
}
