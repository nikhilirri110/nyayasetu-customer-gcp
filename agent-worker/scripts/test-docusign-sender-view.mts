// One-off diagnostic: create a DRAFT DocuSign envelope for a real vault
// document, then request an embedded Sender View URL with
// sendButtonAction: 'redirect' + startingScreen: 'Tagger' so a human can drag
// tab placement WITHOUT DocuSign itself sending the envelope. Prints the URL.
//
// Run: npx tsx --env-file=.env scripts/test-docusign-sender-view.mts
import { getAdmin } from '../src/pocketbase.js';
import { getConnectorAccessToken } from '../src/connectors/token-broker.js';
import { resolveVaultDocumentBytes } from '../src/connectors/attachments.js';
import { buildDocusignEnvelopePayload } from '../src/connectors/docusign-api.js';

const USER_ID = 'hwr32kzf3bydu96';
const DOC_ID = '50gcnfqgrw3snqf'; // Sample NDA - DocuSign Ready
const DOCUSIGN_BASE_URL = process.env.DOCUSIGN_BASE_URL || 'https://account-d.docusign.com';

async function main() {
  const admin = await getAdmin();
  if (!admin) throw new Error('No PocketBase admin client — check POCKETBASE_ADMIN_TOKEN in .env');

  console.log('[1/5] Getting DocuSign access token for user', USER_ID);
  const accessToken = await getConnectorAccessToken({
    userId: USER_ID,
    provider: 'docusign',
    operation: 'docusign_send_envelope',
  });

  console.log('[2/5] Fetching DocuSign account info');
  const userInfoRes = await fetch(`${DOCUSIGN_BASE_URL}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!userInfoRes.ok) throw new Error(`userinfo failed: ${userInfoRes.status} ${await userInfoRes.text()}`);
  const userInfo = (await userInfoRes.json()) as { accounts: Array<{ account_id: string; base_uri: string; is_default?: boolean }> };
  const account = userInfo.accounts.find((a) => a.is_default) || userInfo.accounts[0];
  if (!account) throw new Error('No DocuSign account found for this token.');
  console.log('    account_id:', account.account_id, 'base_uri:', account.base_uri);

  console.log('[3/5] Loading vault document', DOC_ID);
  const doc = await resolveVaultDocumentBytes(admin, DOC_ID);
  console.log('    document:', doc.name, doc.filename, `${doc.bytes.length} bytes`);

  console.log('[4/5] Building DRAFT envelope payload');
  const payload: any = buildDocusignEnvelopePayload({
    documentId: DOC_ID,
    subject: 'Backend test — draft + Sender View (DO NOT SIGN)',
    message: 'Internal test of draft envelope + Sender View tab placement. Safe to ignore/void.',
    signers: [
      { name: 'Deep', email: 'deep.ganta@gmail.com', dateAnchorString: '\\d1\\' },
      { name: 'Aman', email: 'deepamanganta@gmail.com', dateAnchorString: '\\d2\\' },
    ],
    _documentBytesBase64: doc.contentBase64,
    _documentFilename: doc.filename,
  });
  payload.status = 'created'; // draft — never actually sent to signers

  const envRes = await fetch(`${account.base_uri}/restapi/v2.1/accounts/${account.account_id}/envelopes`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!envRes.ok) throw new Error(`Envelope create failed: ${envRes.status} ${await envRes.text()}`);
  const env = (await envRes.json()) as { envelopeId: string; status: string };
  console.log('    envelopeId:', env.envelopeId, 'status:', env.status);

  console.log('[5/5] Requesting Sender View (drag-to-fix, redirect instead of send)');
  const viewRes = await fetch(
    `${account.base_uri}/restapi/v2.1/accounts/${account.account_id}/envelopes/${env.envelopeId}/views/sender`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        returnUrl: 'http://localhost:3000/dashboard',
        settings: {
          startingScreen: 'Tagger',
          sendButtonAction: 'redirect',
          showBackButton: false,
        },
      }),
    },
  );
  if (!viewRes.ok) throw new Error(`Sender view failed: ${viewRes.status} ${await viewRes.text()}`);
  const view = (await viewRes.json()) as { url: string };

  console.log('\n=== DRAFT ENVELOPE ===');
  console.log('envelopeId:', env.envelopeId, '(status: created — not sent to signers)');
  console.log('\n=== SENDER VIEW URL (open within 10 minutes) ===');
  console.log(view.url);
}

main().catch((err) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
