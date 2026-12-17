import { getAdmin } from '../src/pocketbase.js';
import { createConnectorActionRequest } from '../src/connectors/execute-action.js';

const admin = await getAdmin();

for (const docId of ['5dyiqvrdfvmf3xe', '9npuio4yf0ba5tk']) {
  console.log('\n=== testing document', docId, '===');
  try {
    const result = await createConnectorActionRequest({
      userId: 'hwr32kzf3bydu96',
      chatId: 'diagnostic-chat',
      runId: 'diagnostic-run',
      admin,
      pb: admin,
      proposal: {
        provider: 'docusign',
        operation: 'docusign_create_draft',
        input: {
          documentId: docId,
          subject: 'testflight',
          signers: [
            { name: 'deep', email: 'deep.ganta@gmail.com', dateAnchorString: '\\d1\\' },
            { name: 'Aman', email: 'deepamanganta@gmail.com', dateAnchorString: '\\d2\\' },
          ],
        },
      },
    });
    console.log('SUCCEEDED, request id:', result.id);
  } catch (e) {
    console.log('FAILED:', e.message);
  }
}
