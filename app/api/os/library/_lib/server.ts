// (server-only) Shared helpers for the firm library and account routes.
import { HttpError } from '@/lib/os/server';
import type { Role, UserRecord } from '@/lib/os/types';

/** Roles that may approve or delete firm knowledge. */
export const CURATORS: Role[] = ['partner', 'admin', 'knowledge'];
/** Roles that may invite, change roles and deactivate accounts. */
export const ACCOUNT_ADMINS: Role[] = ['admin', 'partner'];

export function isCurator(user: UserRecord) { return CURATORS.includes(user.role); }

export function requireRole(user: UserRecord, roles: Role[], what: string) {
  if (!roles.includes(user.role)) {
    const list = roles.length > 1 ? `${roles.slice(0, -1).join(', ')} or ${roles[roles.length - 1]}` : roles[0];
    throw new HttpError(403, `${what} needs a ${list}`);
  }
}

/** Load a firm-scoped record or 404 (never reveal other firms' records). */
export async function firmRecord<T extends { firm: string }>(pb: any, collection: string, id: string, user: UserRecord): Promise<T> {
  let rec: T;
  try { rec = await pb.collection(collection).getOne(id); } catch { throw new HttpError(404, 'Not found'); }
  if (rec.firm !== user.firm) throw new HttpError(404, 'Not found');
  return rec;
}

export const DOC_TYPES = /\.(docx|pdf|txt|md)$/i;

/** Extract plain text from an uploaded firm document. */
export async function extractText(file: File): Promise<{ text: string; pages?: number }> {
  if (!DOC_TYPES.test(file.name)) throw new HttpError(400, `${file.name}: use .docx, .pdf, .txt or .md`);
  if (file.size > 50 * 1024 * 1024) throw new HttpError(400, `${file.name}: over 50 MB`);
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = file.name.toLowerCase().split('.').pop();
  let text = '';
  let pages: number | undefined;
  try {
    if (ext === 'docx') {
      const mammoth = (await import('mammoth')).default;
      text = (await mammoth.extractRawText({ buffer: buf })).value || '';
    } else if (ext === 'pdf') {
      const { extractText: pdfText, getDocumentProxy } = await import('unpdf');
      const doc = await getDocumentProxy(new Uint8Array(buf));
      const r = await pdfText(doc, { mergePages: false });
      pages = r.totalPages;
      text = (Array.isArray(r.text) ? r.text : [String(r.text)]).join('\n\n');
    } else {
      text = buf.toString('utf8');
    }
  } catch (e: any) {
    throw new HttpError(400, `Could not read ${file.name}: ${e?.message || 'unreadable file'}`);
  }
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new HttpError(400, `${file.name} has no extractable text (scanned PDF?)`);
  return { text, pages };
}

export function titleFromFilename(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** A ~240-char window around the first match of `q` in `text`. */
export function snippet(text: string, q: string, width = 240) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return { text: text.slice(0, width), start: 0, end: 0 };
  const from = Math.max(0, i - Math.floor(width / 2));
  const to = Math.min(text.length, from + width);
  return { text: (from > 0 ? '…' : '') + text.slice(from, to).replace(/\s+/g, ' ') + (to < text.length ? '…' : ''), start: i, end: i + q.length };
}
