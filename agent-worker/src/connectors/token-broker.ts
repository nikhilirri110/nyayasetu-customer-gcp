import { config } from '../config.js';
import { getAdmin } from '../pocketbase.js';
import type { ConnectedServiceProvider, ConnectorOperation } from './types.js';

export type ConnectorProviderId =
  | 'gmail'
  | 'google_calendar'
  | 'google_meet'
  | 'google_drive'
  | 'google_sheets'
  | 'outlook_mail'
  | 'outlook_calendar'
  | 'microsoft_files'
  | 'teams_messages'
  | 'docusign';

interface ConnectorRecord {
  id: string;
  user: string;
  provider: ConnectorProviderId;
  access_token: string;
  refresh_token?: string;
  token_expires_at: string;
  scope?: string;
}
export class ConnectorAccessError extends Error {
  constructor(message: string, readonly code: 'not_connected' | 'reconnect_required' | 'not_configured') {
    super(message);
  }
}

export function connectorIdFor(
  provider: ConnectedServiceProvider,
  operation: ConnectorOperation,
): ConnectorProviderId {
  if (provider === 'docusign') {
    if (operation.startsWith('docusign_')) return 'docusign';
    throw new ConnectorAccessError('This operation is not available for DocuSign.', 'not_connected');
  }
  if (provider === 'google') {
    if (operation.startsWith('email_')) return 'gmail';
    if (operation.startsWith('calendar_')) return 'google_calendar';
    if (operation.startsWith('file_')) return 'google_drive';
    if (operation.startsWith('spreadsheet_')) return 'google_sheets';
    if (operation === 'meeting_create') return 'google_meet';
    throw new ConnectorAccessError('This operation is not available for Google.', 'not_connected');
  }
  if (operation.startsWith('docusign_')) {
    throw new ConnectorAccessError('This operation is not available for Microsoft.', 'not_connected');
  }
  if (operation.startsWith('email_')) return 'outlook_mail';
  if (operation.startsWith('calendar_') || operation === 'meeting_create') return 'outlook_calendar';
  if (operation.startsWith('file_') || operation.startsWith('spreadsheet_')) return 'microsoft_files';
  if (operation.startsWith('teams_')) return 'teams_messages';
  throw new ConnectorAccessError('This operation is not available for Microsoft.', 'not_connected');
}

function refreshConfiguration(provider: ConnectedServiceProvider): {
  clientId: string;
  clientSecret: string;
  tokenUrl: string;
  authHeader?: boolean;
} {
  if (provider === 'docusign') {
    const baseUrl = process.env.DOCUSIGN_BASE_URL || 'https://account-d.docusign.com';
    return {
      clientId: process.env.DOCUSIGN_CLIENT_ID || '',
      clientSecret: process.env.DOCUSIGN_CLIENT_SECRET || '',
      tokenUrl: `${baseUrl}/oauth/token`,
      authHeader: true,
    };
  }
  if (provider === 'google') {
    return {
      clientId: config.googleConnectorClientId,
      clientSecret: config.googleConnectorClientSecret,
      tokenUrl: 'https://oauth2.googleapis.com/token',
    };
  }
  return {
    clientId: config.microsoftConnectorClientId,
    clientSecret: config.microsoftConnectorClientSecret,
    tokenUrl: `https://login.microsoftonline.com/${encodeURIComponent(config.microsoftConnectorTenant)}/oauth2/v2.0/token`,
  };
}

const refreshInFlight = new Map<string, Promise<string>>();

async function refreshRecord(record: ConnectorRecord, provider: ConnectedServiceProvider): Promise<string> {
  const existing = refreshInFlight.get(record.id);
  if (existing) return existing;

  const refresh = (async () => {
    const cfg = refreshConfiguration(provider);
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new ConnectorAccessError(`${provider} connector refresh is not configured on the worker.`, 'not_configured');
    }
    if (!record.refresh_token) {
      throw new ConnectorAccessError(`Reconnect the ${provider} account to continue.`, 'reconnect_required');
    }
    const response = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(cfg.authHeader ? { 'Authorization': `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64')}` } : {})
      },
      body: new URLSearchParams({
        refresh_token: record.refresh_token,
        ...(cfg.authHeader ? {} : { client_id: cfg.clientId, client_secret: cfg.clientSecret }),
        grant_type: 'refresh_token',
      }),
    });
    if (!response.ok) {
      throw new ConnectorAccessError(`Reconnect the ${provider} account to continue.`, 'reconnect_required');
    }
    const body = (await response.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!body.access_token) {
      throw new ConnectorAccessError(`Reconnect the ${provider} account to continue.`, 'reconnect_required');
    }
    const admin = await getAdmin();
    if (!admin) throw new ConnectorAccessError('Connector token storage is not configured.', 'not_configured');
    await admin.collection('connectors').update(record.id, {
      access_token: body.access_token,
      ...(body.refresh_token ? { refresh_token: body.refresh_token } : {}),
      token_expires_at: new Date(Date.now() + Math.max(60, body.expires_in ?? 3600) * 1000).toISOString(),
    });
    return body.access_token;
  })().finally(() => refreshInFlight.delete(record.id));

  refreshInFlight.set(record.id, refresh);
  return refresh;
}

export async function getConnectorAccessToken(args: {
  userId: string;
  provider: ConnectedServiceProvider;
  operation: ConnectorOperation;
}): Promise<string> {
  if (!/^[a-zA-Z0-9_-]+$/.test(args.userId)) {
    throw new ConnectorAccessError('Invalid run user.', 'not_connected');
  }
  const admin = await getAdmin();
  if (!admin) throw new ConnectorAccessError('Connector token storage is not configured.', 'not_configured');
  const connectorId = connectorIdFor(args.provider, args.operation);

  let record: ConnectorRecord;
  try {
    record = await admin
      .collection('connectors')
      .getFirstListItem<ConnectorRecord>(`user = "${args.userId}" && provider = "${connectorId}"`);
  } catch {
    throw new ConnectorAccessError(`Connect ${connectorId.replace(/_/g, ' ')} in Settings before using this action.`, 'not_connected');
  }

  const expiresAt = Date.parse(record.token_expires_at);
  if (record.access_token && Number.isFinite(expiresAt) && expiresAt - Date.now() >= 5 * 60_000) {
    return record.access_token;
  }
  return refreshRecord(record, args.provider);
}
