/**
 * Read-only: OCR a single named vault file end-to-end through the real pipeline
 * (extract → vision fallback). Prints method + a transcript preview so we can
 * eyeball OCR quality on a real scanned/photocopied PDF.
 *
 * Usage: CASE_ID=xxx FILE="Complaint.pdf" bun run scripts/test-ocr-one.mjs
 */
import PocketBase from 'pocketbase';
import { extractTextFromBuffer, looksLikeText } from '../src/lib/extract-document-text.ts';
import { visionTranscribe } from '../src/lib/vision-extract.ts';
import { config } from '../src/config.ts';

const PB_URL = process.env.POCKETBASE_URL || 'https://staging.us.councilgpt.com';
const CASE_ID = process.env.CASE_ID;
const FILE = process.env.FILE;
const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);
await pb.collection('_superusers').authWithPassword(process.env.PB_ADMIN_EMAIL, process.env.PB_ADMIN_PASSWORD);

const docs = await pb.collection('documents').getFullList({
  filter: `caseId = "${CASE_ID}" && name = "${FILE}"`,
  fields: 'id,name,fileType,fileSize,file',
});
if (!docs.length) { console.error(`No file named ${FILE} in ${CASE_ID}`); process.exit(1); }
const d = docs[0];
const fname = typeof d.file === 'string' ? d.file : d.file?.name;
const token = await pb.files.getToken().catch(() => '');
const res = await fetch(`${PB_URL}/api/files/documents/${d.id}/${fname}${token ? `?token=${token}` : ''}`);
const buf = await res.arrayBuffer();
console.log(`${d.name} [${Math.round(buf.byteLength / 1024)}KB]  provider=${config.llmProvider} ocrModel=${config.vaultOcrModel}\n`);

const r = await extractTextFromBuffer(buf, d.name, d.fileType || '');
console.log(`text-layer: status=${r.status} chars=${r.text.trim().length}`);

if (!(r.status === 'success' && r.text.trim())) {
  console.log('No text layer → running vision OCR...');
  const t0 = Date.now();
  const v = await visionTranscribe(buf, d.name, d.fileType || '', 200000);
  console.log(`OCR: status=${v.status} chars=${v.text.length} took=${Math.round((Date.now() - t0) / 1000)}s ${v.error ? 'err=' + v.error : ''}\n`);
  if (v.text) console.log('--- transcript preview (first 1500 chars) ---\n' + v.text.slice(0, 1500));
} else {
  console.log('--- text preview ---\n' + r.text.slice(0, 800));
}
