/**
 * Vendor-agnostic pieces shared by lib/google-connectors.ts and
 * lib/microsoft-connectors.ts: the unified provider id space, the signed
 * OAuth `state` param (proves which user/provider a callback belongs to
 * without a session cookie — the callback is a top-level nav from the
 * provider, so there's no Authorization header to read), and which vendor a
 * given provider belongs to.
 */
import crypto from 'node:crypto';

export const CONNECTOR_PROVIDERS = [
  'gmail',
  'google_calendar',
  'google_meet',
  'google_drive',
  'google_sheets',
  'outlook_mail',
  'outlook_calendar',
  'microsoft_files',
  'teams_messages',
  'docusign',
] as const;
export type ConnectorProvider = (typeof CONNECTOR_PROVIDERS)[number];

export function isConnectorProvider(value: string): value is ConnectorProvider {
  return (CONNECTOR_PROVIDERS as readonly string[]).includes(value);
}

export type ConnectorVendor = 'google' | 'microsoft' | 'docusign';

export function vendorOf(provider: ConnectorProvider): ConnectorVendor {
  if (provider === 'docusign') return 'docusign';
  return provider === 'outlook_mail' ||
    provider === 'outlook_calendar' ||
    provider === 'microsoft_files' ||
    provider === 'teams_messages'
    ? 'microsoft'
    : 'google';
}

const STATE_SECRET = process.env.CONNECTOR_STATE_SECRET || '';

type StatePayload = {
  uid: string;
  provider: ConnectorProvider;
  nonce: string;
  exp: number;
};

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/** Signs {uid, provider} into an opaque, tamper-proof, short-lived OAuth `state` value. */
export function signState(uid: string, provider: ConnectorProvider): string {
  if (!STATE_SECRET) throw new Error('CONNECTOR_STATE_SECRET is not configured');
  const payload: StatePayload = {
    uid,
    provider,
    nonce: crypto.randomBytes(12).toString('hex'),
    exp: Math.floor(Date.now() / 1000) + 10 * 60,
  };
  const body = base64url(JSON.stringify(payload));
  const sig = base64url(crypto.createHmac('sha256', STATE_SECRET).update(body).digest());
  return `${body}.${sig}`;
}

/** Verifies and decodes a `state` value produced by signState. Returns null if invalid/expired. */
export function verifyState(state: string): StatePayload | null {
  if (!STATE_SECRET) return null;
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;

  const expectedSig = base64url(crypto.createHmac('sha256', STATE_SECRET).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as StatePayload;
    if (!payload?.uid || !isConnectorProvider(payload.provider)) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * The tiny self-closing HTML page every vendor's OAuth callback route
 * responds with — postMessages the result back to the settings window
 * (opener) that spawned the consent popup, then closes itself.
 */
export function popupResponse(ok: boolean, provider: string | null, message?: string): Response {
  const payload = JSON.stringify({ type: 'lisa-connector-result', ok, provider });
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>${ok ? 'Connected' : 'Connection failed'}</title></head>
<body style="font:14px system-ui;color:#444;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <p>${ok ? 'Connected. You can close this window.' : `Could not connect${message ? `: ${message.replace(/[<>&]/g, '')}` : '.'}`}</p>
  <script>
    try { window.opener && window.opener.postMessage(${payload}, window.location.origin); } catch (e) {}
    window.close();
  </script>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
