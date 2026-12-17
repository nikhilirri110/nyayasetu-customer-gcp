/**
 * Connector health: telling "the user's grant is dead" apart from "the refresh
 * call happened to fail", and recording the former where the UI can see it.
 *
 * Why this matters: when a refresh token is revoked, the only signal today is a
 * log line. listConnectedProviders drops the provider, so the agent is told the
 * account isn't connected — while Settings still shows it green, because that
 * panel reads connector ROWS and never checks whether the token still works.
 * The user has no way to find out they need to reconnect.
 *
 * The app has its own copy of isGrantRevoked (lib/connectors/connector-health.ts).
 * The two packages don't share a module graph; both are tested against the same
 * vendor error fixtures, so they can't silently drift.
 */
import type PocketBase from 'pocketbase';
import { createUserNotification } from './user-notifications.js';

/** Vendor errors that mean the GRANT is gone and only the user can fix it. */
const REVOKED_MARKERS = [
  // Google and Microsoft both use this for a dead/revoked refresh token.
  'invalid_grant',
  // Microsoft refresh token expired through inactivity (90 days).
  'AADSTS700082',
  // Credentials changed (password reset) since the token was issued.
  'AADSTS50173',
  // The user or a tenant admin revoked consent.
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

/** Human label for a provider id, used in the notification the user reads. */
const PROVIDER_LABELS: Record<string, string> = {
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
  return PROVIDER_LABELS[provider] ?? provider;
}

/** Stable per-provider key so repeated failures collapse to one notification. */
export function connectorDedupeKey(provider: string): string {
  return `connector_revoked:${provider}`;
}

/**
 * Record that a provider's grant is dead: flag the row so Settings can show a
 * Reconnect state, and raise a mandatory notification so the user finds out
 * without having to open Settings at all.
 *
 * Best-effort throughout — this runs inside a token refresh on the agent's hot
 * path, and a bookkeeping failure must never take down the run.
 */
export async function markConnectorRevoked(
  admin: PocketBase,
  args: { connectorId: string; userId: string; provider: string; error: string },
): Promise<void> {
  const label = connectorLabel(args.provider);
  try {
    await admin.collection('connectors').update(args.connectorId, {
      needs_reconnect: true,
      last_error: args.error.slice(0, 500),
    });
  } catch (err) {
    console.warn('[connectors] could not flag revoked connector:', (err as Error).message);
  }

  await createUserNotification(admin, {
    userId: args.userId,
    type: 'connector_revoked',
    title: `${label} access expired`,
    body: `LISA can no longer use your ${label} account. Reconnect it to restore access.`,
    link: '/dashboard/settings?section=connectors',
    mandatory: true,
    dedupeKey: connectorDedupeKey(args.provider),
  });
}

/**
 * Clear the revoked flag after a refresh succeeds. Only writes when the flag is
 * actually set, so the common healthy path costs nothing.
 */
export async function markConnectorHealthy(
  admin: PocketBase,
  connector: { id: string; needs_reconnect?: boolean },
): Promise<void> {
  if (!connector.needs_reconnect) return;
  try {
    await admin.collection('connectors').update(connector.id, { needs_reconnect: false, last_error: '' });
  } catch (err) {
    console.warn('[connectors] could not clear revoked flag:', (err as Error).message);
  }
}
