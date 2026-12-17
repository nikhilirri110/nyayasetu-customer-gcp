import PocketBase from 'pocketbase';
const PB_URL = process.env.POCKETBASE_URL || process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';
const pb = new PocketBase(PB_URL);
pb.authStore.save(process.env.POCKETBASE_ADMIN_TOKEN, null);

const collection = await pb.collections.getOne('connector_action_requests');
console.log(JSON.stringify(collection, null, 2));
