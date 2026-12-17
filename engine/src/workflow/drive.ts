// Google Drive, least privilege: the `drive.file` permission only reaches the
// files a lawyer picks in Google's own file picker (never the rest of their
// Drive), so it needs no restricted-scope review. Picked files are copied into
// a matter as sources (origin "dms"); Google Docs, Sheets and Slides are
// exported to Word, Excel and PowerPoint first.
import { db } from '../pb.js';
import { terms } from '../country.js';
import { audit, sha256 } from '../audit.js';
import { accessToken, connectorFor, vendorFetch, vendorJson, VendorError } from './connector.js';

const API = 'https://www.googleapis.com/drive/v3/files';
export const MAX_DRIVE_BYTES = 50 * 1024 * 1024;

/** Google editor formats and what they are exported as. */
export const EXPORTS: Record<string, { mime: string; ext: string }> = {
  'application/vnd.google-apps.document': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' },
  'application/vnd.google-apps.spreadsheet': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  'application/vnd.google-apps.presentation': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx' },
};
const SOURCE_EXT = /\.(pdf|docx|doc|rtf|odt|txt|md|json|xml|htm|html|eml|msg|xlsx|xlsm|xlsb|xls|ods|csv|tsv|pptx|odp|png|jpg|jpeg|gif|bmp|tif|tiff|webp|heic|heif)$/i;

/** The file name a picked file is stored under (Google formats get their export extension). */
export function exportName(name: string, mimeType: string): string {
  const ex = EXPORTS[mimeType];
  if (!ex) return name;
  return name.toLowerCase().endsWith(`.${ex.ext}`) ? name : `${name}.${ex.ext}`;
}

/** A short-lived token for Google's picker in the lawyer's own browser. */
export async function pickerToken(user: string): Promise<{ token: string; email: string } | null> {
  const c = await connectorFor(user, 'drive');
  if (!c || c.vendor !== 'google') return null;
  return { token: await accessToken(c), email: c.account_email };
}

export async function importDriveFiles(b: { firm: string; user: { id: string; name: string }; matter: string; files: { id: string }[] }) {
  const pb = await db();
  const matter = await pb.collection('matters').getOne<any>(b.matter).catch(() => null);
  if (!matter || matter.firm !== b.firm || !(matter.team || []).includes(b.user.id) || (matter.walled_users || []).includes(b.user.id)) throw Object.assign(new Error(`${terms().Matter} not found`), { status: 404 });
  const c = await connectorFor(b.user.id, 'drive');
  if (!c) throw Object.assign(new Error('Connect Google Drive first (Settings, Mail and calendar).'), { status: 409 });
  const created: string[] = [], skipped: string[] = [];
  for (const f of b.files.slice(0, 25)) {
    const id = String(f.id || '').replace(/[^\w-]/g, '');
    if (!id) continue;
    try {
      const meta = await vendorJson<any>(c, `${API}/${id}?fields=id,name,mimeType,size,modifiedTime&supportsAllDrives=true`);
      const ex = EXPORTS[meta.mimeType];
      const name = exportName(String(meta.name || 'Drive file'), meta.mimeType).replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 200);
      if (!ex && meta.mimeType?.startsWith('application/vnd.google-apps')) { skipped.push(`${meta.name} (this Google format cannot be imported)`); continue; }
      if (!SOURCE_EXT.test(name)) { skipped.push(`${meta.name} (file type not supported)`); continue; }
      if (Number(meta.size || 0) > MAX_DRIVE_BYTES) { skipped.push(`${meta.name} (over 50 MB)`); continue; }
      const res = await vendorFetch(c, ex ? `${API}/${id}/export?mimeType=${encodeURIComponent(ex.mime)}` : `${API}/${id}?alt=media&supportsAllDrives=true`);
      if (!res.ok) throw new VendorError(res.status, `Google ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > MAX_DRIVE_BYTES) { skipped.push(`${meta.name} (over 50 MB)`); continue; }
      const hash = sha256(bytes);
      const dup = await pb.collection('sources').getList(1, 1, { filter: pb.filter('matter = {:m} && content_hash = {:h}', { m: matter.id, h: hash }), fields: 'id' });
      if (dup.items.length) { skipped.push(`${name} (already on the ${terms().matter})`); continue; }
      const mime = ex?.mime || meta.mimeType || 'application/octet-stream';
      const form = new FormData();
      const fields: Record<string, string> = {
        matter: matter.id, title: name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 480), filename: name, folder: 'drive', kind: 'other',
        status: 'queued', origin: 'dms', trust: 'untrusted', version: '1', version_no: '1', received_at: new Date(meta.modifiedTime || Date.now()).toISOString(),
        uploaded_by: b.user.id, mime,
      };
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      form.append('file', new Blob([new Uint8Array(bytes)], { type: mime }), name);
      created.push((await pb.collection('sources').create(form)).id);
    } catch (e: any) {
      skipped.push(`${f.id} (${String(e?.message || e).slice(0, 80)})`);
    }
  }
  if (created.length) await audit({ firm: b.firm, matter: matter.id, actorType: 'user', actor: b.user.id, actorLabel: b.user.name, type: 'source.added', summary: `${b.user.name} added ${created.length} file(s) from Google Drive`, resourceType: 'source', resourceId: created[0] });
  return { created, skipped };
}
