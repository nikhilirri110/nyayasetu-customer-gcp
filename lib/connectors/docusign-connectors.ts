import { signState, type ConnectorProvider } from './shared';

const CLIENT_ID = process.env.DOCUSIGN_CLIENT_ID || '';
const CLIENT_SECRET = process.env.DOCUSIGN_CLIENT_SECRET || '';
const BASE_URL = process.env.DOCUSIGN_BASE_URL || 'https://account-d.docusign.com';

const REDIRECT_URI = process.env.NODE_ENV === 'production'
  ? 'https://app.councilgpt.com/api/connectors/docusign/callback'
  : 'http://127.0.0.1:3000/api/connectors/docusign/callback';

export function connectorsConfigured(): boolean {
  return !!CLIENT_ID && !!CLIENT_SECRET;
}

export function buildAuthorizeUrl(userId: string, provider: ConnectorProvider): string {
  const state = signState(userId, provider);
  const url = new URL(`${BASE_URL}/oauth/auth`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'signature');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'login');
  return url.toString();
}

export async function exchangeCodeForTokens(code: string) {
  const authString = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const response = await fetch(`${BASE_URL}/oauth/token`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${authString}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    console.error('DocuSign token exchange error:', error);
    throw new Error(`DocuSign token exchange failed: ${error}`);
  }

  return response.json();
}

export async function fetchDocusignUserInfo(accessToken: string) {
  const response = await fetch(`${BASE_URL}/oauth/userinfo`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error('Failed to fetch DocuSign user info');
  }

  const data = await response.json();
  const defaultAccount = data.accounts.find((acc: any) => acc.is_default) || data.accounts[0];

  return {
    email: data.email,
    accountId: defaultAccount.account_id,
    baseUri: defaultAccount.base_uri,
  };
}

export async function revokeDocusignToken(token: string) {
  const authString = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  await fetch(`${BASE_URL}/oauth/revoke`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${authString}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ token }),
  }).catch(() => {});
}
