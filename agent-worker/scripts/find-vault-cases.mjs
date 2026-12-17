/**
 * Read-only: find staging cases that have the most documents, so we can pick a
 * realistic case to test vault visibility end-to-end. Prints anonymized counts
 * only (case id, doc count, folder count) — no file names or contents.
 */
import PocketBase from 'pocketbase';

const PB_URL = process.env.POCKETBASE_URL || 'https://staging.us.councilgpt.com';
const EMAIL = process.env.PB_ADMIN_EMAIL;
const PASSWORD = process.env.PB_ADMIN_PASSWORD;

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);

await pb.collection('_superusers').authWithPassword(EMAIL, PASSWORD);

const docs = await pb.collection('documents').getFullList({
  fields: 'id,caseId,fileType,name',
  sort: '-created',
});

const byCase = new Map();
for (const d of docs) {
  if (!d.caseId) continue;
  const c = byCase.get(d.caseId) || { files: 0, folders: 0 };
  if (d.fileType === 'folder') c.folders++;
  else c.files++;
  byCase.set(d.caseId, c);
}

const ranked = [...byCase.entries()]
  .map(([caseId, c]) => ({ caseId, ...c, total: c.files + c.folders }))
  .sort((a, b) => b.files - a.files)
  .slice(0, 12);

console.log(`PB=${PB_URL}  total documents=${docs.length}  cases-with-docs=${byCase.size}`);
console.log('Top cases by file count:');
for (const r of ranked) {
  // Look up the owning user so the smoke test can run as that user's token if needed.
  let userId = '?';
  try {
    const cse = await pb.collection('cases').getOne(r.caseId, { fields: 'id,user,userId,owner' });
    userId = cse.user || cse.userId || cse.owner || '?';
  } catch {}
  console.log(`  case=${r.caseId}  files=${r.files}  folders=${r.folders}  owner=${userId}`);
}
