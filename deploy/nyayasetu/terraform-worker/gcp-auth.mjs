import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
let cachedToken;
let tokenExpiresAt = 0;

export async function applicationDefaultToken() {
  if (cachedToken && Date.now() < tokenExpiresAt - 60_000) return cachedToken;
  try {
    const response = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(2_000),
    });
    if (response.ok) {
      const data = await response.json();
      if (typeof data.access_token === 'string') {
        cachedToken = data.access_token;
        tokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
        return cachedToken;
      }
    }
  } catch {
    // Local development may use gcloud's ADC helper instead.
  }
  try {
    const { stdout } = await execFileAsync('gcloud', ['auth', 'application-default', 'print-access-token'], {
      timeout: 5_000,
      maxBuffer: 8_192,
      windowsHide: true,
    });
    const token = stdout.trim();
    if (token) {
      cachedToken = token;
      tokenExpiresAt = Date.now() + 50 * 60_000;
      return cachedToken;
    }
  } catch {
    throw new Error('application_default_credentials_unavailable');
  }
  throw new Error('application_default_credentials_unavailable');
}

export function isServiceAccountEmail(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{4,29}@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/.test(value);
}
export async function impersonatedToken(email, { tokenProvider = applicationDefaultToken, fetchImpl = fetch } = {}) {
  if (!isServiceAccountEmail(email)) throw new Error('invalid_service_account_email');
  const response = await fetchImpl(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(email)}:generateAccessToken`, {
    method: 'POST', headers: { authorization: `Bearer ${await tokenProvider()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ scope: ['https://www.googleapis.com/auth/cloud-platform'], lifetime: '3600s' }), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(response.status === 403 ? 'impersonation_denied' : 'impersonation_failed');
  const data = await response.json();
  if (!data.accessToken) throw new Error('impersonation_failed');
  return data.accessToken;
}
export function impersonatingTokenProvider(email) {
  let token, expiry = 0;
  return async () => { if (!token || Date.now() >= expiry) { token = await impersonatedToken(email); expiry = Date.now() + 50 * 60000; } return token; };
}
