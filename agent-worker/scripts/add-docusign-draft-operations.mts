// One-off, explicitly user-authorized schema change: adds
// "docusign_create_draft" and "docusign_send_approved_draft" to the EXISTING
// `operation` select field on the EXISTING `connector_action_requests`
// collection. Fetches the full current collection first and only edits that
// one field's values array — everything else round-trips unchanged.
//
// Run: npx tsx --env-file=.env scripts/add-docusign-draft-operations.mts
import PocketBase from 'pocketbase';

const PB_URL = process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';
const ADMIN_TOKEN = process.env.POCKETBASE_ADMIN_TOKEN;

const NEW_VALUES = ['docusign_create_draft', 'docusign_send_approved_draft'];

async function main() {
  if (!ADMIN_TOKEN) throw new Error('POCKETBASE_ADMIN_TOKEN is not set in .env');

  const pb = new PocketBase(PB_URL);
  pb.authStore.save(ADMIN_TOKEN, null);

  console.log('Fetching current connector_action_requests collection schema...');
  const collection = await pb.collections.getOne('connector_action_requests');

  const operationField = (collection.fields as any[]).find((f) => f.name === 'operation');
  if (!operationField) throw new Error('operation field not found on connector_action_requests');

  console.log('Current operation values:', operationField.values);
  const missing = NEW_VALUES.filter((v) => !operationField.values.includes(v));
  if (!missing.length) {
    console.log('Both values already present — nothing to do.');
    return;
  }

  operationField.values = [...operationField.values, ...missing];
  console.log('New operation values:', operationField.values);

  console.log('Updating collection (only the operation field changes)...');
  const updated = await pb.collections.update('connector_action_requests', {
    fields: collection.fields,
  });

  const confirmField = (updated.fields as any[]).find((f) => f.name === 'operation');
  console.log('\nConfirmed operation values on server:', confirmField.values);
}

main().catch((err) => {
  console.error('FAILED:', err instanceof Error ? err.message : err);
  if ((err as any)?.response) console.error(JSON.stringify((err as any).response, null, 2));
  process.exit(1);
});
