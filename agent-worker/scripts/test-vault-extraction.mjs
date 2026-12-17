/**
 * Robustness harness: download EVERY file in a case vault and run it through the
 * worker's real extraction pipeline (extract-document-text → vision OCR fallback),
 * exactly as fetch_file_content does. Reports per file: method used, chars
 * extracted, status. Surfaces any document a lawyer would find "unreadable".
 *
 * Usage:  CASE_ID=xxx PB_ADMIN_EMAIL=.. PB_ADMIN_PASSWORD=.. bun run scripts/test-vault-extraction.mjs
 */
import PocketBase from 'pocketbase';
import { extractTextFromBuffer, looksLikeText } from '../src/lib/extract-document-text.ts';
import { visionTranscribe } from '../src/lib/vision-extract.ts';
import { config } from '../src/config.ts';

const PB_URL = process.env.POCKETBASE_URL || 'https://staging.us.councilgpt.com';
const CASE_ID = process.env.CASE_ID;
if (!CASE_ID) { console.error('Set CASE_ID'); process.exit(1); }

const pb = new PocketBase(PB_URL);
pb.autoCancellation(false);
await pb.collection('_superusers').authWithPassword(process.env.PB_ADMIN_EMAIL, process.env.PB_ADMIN_PASSWORD);

const docs = await pb.collection('documents').getFullList({
  filter: `caseId = "${CASE_ID}"`,
  fields: 'id,name,fileType,fileSize,file',
  sort: 'name',
});
const files = docs.filter((d) => d.fileType !== 'folder' && d.file);
console.log(`Case ${CASE_ID}: ${files.length} files. OCR provider=${config.llmProvider} model=${config.vaultOcrModel}\n`);

const token = await pb.files.getToken().catch(() => '');
let okText = 0, okOcr = 0, failed = 0;

for (const d of files) {
  const fname = typeof d.file === 'string' ? d.file : d.file?.name;
  const url = `${PB_URL}/api/files/documents/${d.id}/${fname}${token ? `?token=${token}` : ''}`;
  let buf;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    buf = await res.arrayBuffer();
  } catch (e) {
    console.log(`❌ ${d.name}  DOWNLOAD FAILED: ${e.message}`);
    failed++;
    continue;
  }

  const r = await extractTextFromBuffer(buf, d.name, d.fileType || '');
  let method, chars, ok = false;
  if (r.status === 'success' && r.text.trim()) {
    method = 'text-layer'; chars = r.text.trim().length; ok = true; okText++;
  } else if (r.status !== 'success' && looksLikeText(buf)) {
    const raw = new TextDecoder('utf-8').decode(buf).trim();
    if (raw) { method = 'raw-text'; chars = raw.length; ok = true; okText++; }
  }
  if (!ok) {
    // No text layer → OCR (scanned/photocopied PDF or image)
    const v = await visionTranscribe(buf, d.name, d.fileType || '', 200000);
    if (v.status === 'success' && v.text) {
      method = `OCR(vision)`; chars = v.text.length; ok = true; okOcr++;
    } else {
      method = `UNREADABLE (extract:${r.error || r.status}; ocr:${v.status}:${v.error || ''})`;
      chars = 0; failed++;
    }
  }
  const sizeKB = Math.round((d.fileSize || buf.byteLength) / 1024);
  console.log(`${ok ? '✅' : '❌'} ${d.name}  [${sizeKB}KB]  → ${method}  (${chars} chars)`);
}

console.log(`\nSummary: ${okText} via text, ${okOcr} via OCR, ${failed} unreadable, of ${files.length} files.`);
