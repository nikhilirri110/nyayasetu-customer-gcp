// (server-only) Connections as stored records: tokens sealed with the secret
// box, never returned to a browser (hidden field). One connection per lawyer
// per vendor; reconnecting replaces the tokens and keeps the sync cursor (a
// revived needs_reconnect connection rereads from its last good sync).
import { adminPb } from '@/lib/os/server';
import { open, seal } from '@/lib/os/secret-box';
import type { ConnectorRecord, FirmRecord } from '@/lib/os/types';
import { workflowOn } from '@/lib/os/workflow';
import type { Feature, StateClaims, Tokens, Vendor } from './oauth';

export const secretContext = (user: string, vendor: Vendor) => `connector:${user}:${vendor}`;

/** The features this firm allows: mail needs Email triage, calendar needs Calendar. */
export function allowedFeatures(firm: FirmRecord | null, wanted: Feature[]): Feature[] {
  return wanted.filter((f) => (f === 'mail' ? workflowOn(firm, 'email_triage') : f === 'drive' ? workflowOn(firm, 'email_triage') || workflowOn(firm, 'calendar') : workflowOn(firm, 'calendar')));
}

export async function saveConnection(claims: StateClaims, tokens: Tokens, email: string): Promise<ConnectorRecord> {
  const pb = await adminPb();
  const existing = await pb.collection('connectors').getFirstListItem<ConnectorRecord & { secret: string }>(pb.filter('user = {:u} && vendor = {:v}', { u: claims.uid, v: claims.vendor })).catch(() => null);
  let refresh = tokens.refresh_token;
  // Google returns a refresh token only on the first consent; keep the old one on reconnect.
  if (!refresh && existing?.secret) {
    try { refresh = open<Tokens>(existing.secret, secretContext(claims.uid, claims.vendor)).refresh_token || ''; } catch { /* key rotated: needs a fresh consent */ }
  }
  if (!refresh) throw new Error('The provider did not grant offline access. Disconnect Nyaya Setu in your account settings and connect again.');
  const now = new Date();
  const days = Math.max(0, Math.min(14, Math.round(claims.backfill || 0)));
  const fields = {
    firm: claims.firm, user: claims.uid, vendor: claims.vendor, account_email: email,
    features: claims.features, scope: tokens.scope.slice(0, 3900),
    secret: seal({ ...tokens, refresh_token: refresh }, secretContext(claims.uid, claims.vendor)),
    status: 'active', last_error: '',
    // Due now: the engine picks it up on its next pass.
    next_mail_sync: now.toISOString(), next_cal_sync: now.toISOString(), lease_until: '',
    settings: { ...(existing?.settings || {}), backfill_days: days },
  };
  if (existing) {
    // A changed mailbox (another account) starts again from now.
    const sameAccount = existing.account_email && existing.account_email === email;
    const revived = existing.status === 'needs_reconnect';
    const rec = await pb.collection('connectors').update<ConnectorRecord>(existing.id, {
      ...fields,
      ...reconnectCursor(existing, !!sameAccount && claims.features.includes('mail'), now, days),
    });
    if (revived) await closeReconnectTasks(pb, existing.id);
    return rec;
  }
  return pb.collection('connectors').create<ConnectorRecord>({ ...fields, connected_at: now.toISOString(), mail_cursor: '', mail_since: new Date(now.getTime() - days * 86400000).toISOString() });
}

/** Mail cursor fields on reconnect: a revived connection drops its stale cursor and reads again from its last good sync (triage skips repeats). */
export function reconnectCursor(existing: Pick<ConnectorRecord, 'status' | 'last_mail_sync'>, keep: boolean, now: Date, days: number) {
  if (existing.status === 'needs_reconnect') return { mail_cursor: '', mail_since: keep && existing.last_mail_sync ? existing.last_mail_sync : new Date(now.getTime() - days * 86400000).toISOString() };
  return keep ? {} : { mail_cursor: '', mail_since: new Date(now.getTime() - days * 86400000).toISOString() };
}

/** The engine's "Reconnect your account" tasks (origin_id = connector id) are done once the lawyer connects again. */
export async function closeReconnectTasks(pb: Awaited<ReturnType<typeof adminPb>>, connectorId: string) {
  const rows = await pb.collection('tasks').getFullList<{ id: string }>({ filter: pb.filter('origin_id = {:c} && status = "open"', { c: connectorId }), fields: 'id' }).catch(() => []);
  await Promise.all(rows.map((t) => pb.collection('tasks').update(t.id, { status: 'done', done_at: new Date().toISOString() }).catch(() => {})));
}

/** The access token for a revoke on disconnect (best effort). */
export function sealedTokens(rec: { secret?: string; user: string; vendor: Vendor }): Tokens | null {
  try { return rec.secret ? open<Tokens>(rec.secret, secretContext(rec.user, rec.vendor)) : null; } catch { return null; }
}

export function publicConnector(c: ConnectorRecord) {
  return {
    id: c.id, vendor: c.vendor, account_email: c.account_email, features: c.features || [], status: c.status,
    last_error: c.last_error, last_mail_sync: c.last_mail_sync, last_cal_sync: c.last_cal_sync, connected_at: c.connected_at,
    backfill_days: c.settings?.backfill_days ?? 0,
  };
}
