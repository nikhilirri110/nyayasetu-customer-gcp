// End-to-end smoke test of the REAL new pipeline (createConnectorActionRequest
// -> approve -> executeApprovedConnectorAction) for docusign_create_draft and
// docusign_send_approved_draft, against the actual DocuSign demo account and
// vault document already used throughout this session. No mocks — this
// exercises the exact code paths the agent will call.
//
// Run: npx tsx --env-file=.env scripts/test-docusign-draft-pipeline.mts
import { getAdmin } from '../src/pocketbase.js';
import { createConnectorActionRequest, executeApprovedConnectorAction } from '../src/connectors/execute-action.js';

const USER_ID = 'hwr32kzf3bydu96';
const CHAT_ID = 'smoke-test-chat';
const CASE_ID = 'smoke-test-case';
const DOC_ID = '50gcnfqgrw3snqf'; // Sample NDA - DocuSign Ready

async function main() {
  const admin = await getAdmin();
  if (!admin) throw new Error('No PocketBase admin client.');

  console.log('[1/4] Requesting docusign_create_draft (self-test + approval-card creation)...');
  const draftRequest = await createConnectorActionRequest({
    userId: USER_ID,
    chatId: CHAT_ID,
    runId: 'run-draft-1',
    admin,
    pb: admin, // admin client also satisfies the PocketBase interface used to read the vault doc
    proposal: {
      provider: 'docusign',
      operation: 'docusign_create_draft',
      input: {
        documentId: DOC_ID,
        subject: 'Pipeline smoke test — draft (DO NOT SIGN)',
        message: 'Automated smoke test of the draft+Sender-View pipeline.',
        signers: [
          { name: 'Deep', email: 'deep.ganta@gmail.com', dateAnchorString: '\\d1\\' },
          { name: 'Aman', email: 'deepamanganta@gmail.com', dateAnchorString: '\\d2\\' },
        ],
      },
    },
  });
  console.log('    connector_action_requests id:', draftRequest.id, 'status:', draftRequest.status);

  console.log('[2/4] Approving + executing docusign_create_draft...');
  await admin.collection('connector_action_requests').update(draftRequest.id, {
    status: 'approved',
    approved_at: new Date().toISOString(),
  });
  const draftResult = await executeApprovedConnectorAction({
    userId: USER_ID,
    runId: 'run-draft-1',
    actionId: draftRequest.id,
    admin,
    caseId: CASE_ID,
    pb: admin,
  }) as any;
  console.log('    envelopeId:', draftResult.envelopeId, 'status:', draftResult.status);
  console.log('    draftRequestId:', draftResult.draftRequestId, '(should equal', draftRequest.id, ')');
  console.log('    tabSnapshot entries:', draftResult.tabSnapshot.length);
  console.log('\n=== SENDER VIEW URL (open within 10 minutes if you want to inspect/drag-fix) ===');
  console.log(draftResult.senderViewUrl);

  console.log('\n[3/4] Requesting docusign_send_approved_draft (without touching anything in DocuSign)...');
  const sendRequest = await createConnectorActionRequest({
    userId: USER_ID,
    chatId: CHAT_ID,
    runId: 'run-send-1',
    admin,
    pb: admin,
    proposal: {
      provider: 'docusign',
      operation: 'docusign_send_approved_draft',
      input: { draftRequestId: draftResult.draftRequestId },
    },
  });
  console.log('    connector_action_requests id:', sendRequest.id, 'status:', sendRequest.status);

  console.log('[4/4] Approving + executing docusign_send_approved_draft...');
  await admin.collection('connector_action_requests').update(sendRequest.id, {
    status: 'approved',
    approved_at: new Date().toISOString(),
  });
  const sendResult = await executeApprovedConnectorAction({
    userId: USER_ID,
    runId: 'run-send-1',
    actionId: sendRequest.id,
    admin,
    pb: admin,
  }) as any;
  console.log('\n=== FINAL RESULT ===');
  console.log('envelopeId:', sendResult.envelopeId, 'status:', sendResult.status, 'changed:', sendResult.changed);
  console.log('(changed should be false — nothing was touched in DocuSign between draft creation and this send)');

  const draftRecordAfter = await admin.collection('connector_action_requests').getOne(draftRequest.id);
  console.log('\noriginal create-draft request action_input.docusignDraftState.sent:', (draftRecordAfter as any).action_input?.docusignDraftState?.sent);

  console.log('\n[bonus] Confirming a second send attempt is correctly rejected as already-sent...');
  try {
    await createConnectorActionRequest({
      userId: USER_ID,
      chatId: CHAT_ID,
      runId: 'run-send-2',
      admin,
      pb: admin,
      proposal: {
        provider: 'docusign',
        operation: 'docusign_send_approved_draft',
        input: { draftRequestId: draftResult.draftRequestId },
      },
    });
    console.log('    UNEXPECTED: second send request was accepted!');
  } catch (err) {
    console.log('    correctly rejected:', (err as Error).message);
  }
}

main().catch((err) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
