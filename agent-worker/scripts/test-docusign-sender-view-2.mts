// Follow-up: re-request Sender View on the SAME draft envelope from the first
// test, with the fields the OpenAPI spec actually requires:
//   - viewAccess: "envelope" (required, was missing before)
//   - boolean-looking settings sent as the STRING "false"/"true", not JSON booleans
//
// Run: npx tsx --env-file=.env scripts/test-docusign-sender-view-2.mts
import { getConnectorAccessToken } from '../src/connectors/token-broker.js';

const USER_ID = 'hwr32kzf3bydu96';
const ENVELOPE_ID = 'a4c02305-8ea4-8212-8161-a17ba88c1ab3';
const DOCUSIGN_BASE_URL = process.env.DOCUSIGN_BASE_URL || 'https://account-d.docusign.com';

async function main() {
  console.log('[1/3] Getting DocuSign access token');
  const accessToken = await getConnectorAccessToken({
    userId: USER_ID,
    provider: 'docusign',
    operation: 'docusign_send_envelope',
  });

  console.log('[2/3] Fetching DocuSign account info');
  const userInfoRes = await fetch(`${DOCUSIGN_BASE_URL}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!userInfoRes.ok) throw new Error(`userinfo failed: ${userInfoRes.status} ${await userInfoRes.text()}`);
  const userInfo = (await userInfoRes.json()) as { accounts: Array<{ account_id: string; base_uri: string; is_default?: boolean }> };
  const account = userInfo.accounts.find((a) => a.is_default) || userInfo.accounts[0];
  if (!account) throw new Error('No DocuSign account found for this token.');

  console.log('[3/3] Requesting Sender View with viewAccess + string-typed settings');
  const body = {
    returnUrl: 'http://localhost:3000/dashboard',
    viewAccess: 'envelope',
    settings: {
      startingScreen: 'Tagger',
      sendButtonAction: 'redirect',
      showBackButton: 'false',
      backButtonAction: 'redirect',
    },
  };
  console.log('    request body:', JSON.stringify(body));

  const viewRes = await fetch(
    `${account.base_uri}/restapi/v2.1/accounts/${account.account_id}/envelopes/${ENVELOPE_ID}/views/sender`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const text = await viewRes.text();
  if (!viewRes.ok) throw new Error(`Sender view failed: ${viewRes.status} ${text}`);
  const view = JSON.parse(text) as { url: string };

  console.log('\n=== SENDER VIEW URL (open within 10 minutes) ===');
  console.log(view.url);
}

main().catch((err) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
