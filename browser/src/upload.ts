// A matter document into the page Lisa is on (POST /s/:id/upload): the engine
// sends the file's bytes (it read them from the matter, after the advocate's
// acknowledgement) and this sets them on a file input, the way a person picks
// a file. Nothing is written to disk. No Playwright here, so the root test run
// can load it.
//  - At most 50 MB; anything larger is refused before it is read in full.
//  - The file goes on the named input (?ref=e12), else the focused one, else
//    the only file input on the page; anything else is refused.
//  - The network guard stays: a page on an address the guard refuses never
//    gets a file, and the page's own upload request still goes through it.
import type { IncomingMessage } from 'node:http';

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', txt: 'text/plain', mp4: 'video/mp4', zip: 'application/zip',
};

/** A safe file name: the last path part, no control or reserved characters, at most 200 characters. */
export function uploadName(raw: string | null | undefined): string | null {
  const base = String(raw || '').split(/[\\/]/).pop() || '';
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|?*:]/g, '').replace(/^\.+/, '').trim().slice(0, 200);
  return clean || null;
}

export function mimeFor(name: string): string {
  const ext = name.toLowerCase().split('.').pop() || '';
  return MIME[ext] || 'application/octet-stream';
}

/** The request body, refused (413) once it passes max bytes. */
export async function readLimited(req: AsyncIterable<unknown> & Partial<Pick<IncomingMessage, 'headers'>>, max = MAX_UPLOAD_BYTES): Promise<Buffer> {
  const declared = Number(req.headers?.['content-length'] || 0);
  if (declared > max) throw Object.assign(new Error('That file is over 50 MB.'), { status: 413 });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(c as Uint8Array);
    size += b.length;
    if (size > max) throw Object.assign(new Error('That file is over 50 MB.'), { status: 413 });
    chunks.push(b);
  }
  if (!size) throw Object.assign(new Error('No file was sent.'), { status: 400 });
  return Buffer.concat(chunks);
}

/** Which file input gets the file: the named ref, the focused input, or the only one on the page. */
export interface FileInputs { byRef(ref: string): Promise<boolean>; focused(): Promise<boolean>; count(): Promise<number> }
export async function pickFileInput(ref: string | null, page: FileInputs): Promise<{ by: 'ref'; ref: string } | { by: 'focused' } | { by: 'only' }> {
  if (ref) {
    if (!/^e\d{1,6}$/.test(ref)) throw Object.assign(new Error('Unknown element. Read the page again for current refs.'), { status: 400 });
    if (!(await page.byRef(ref))) throw Object.assign(new Error('That element is not a file input.'), { status: 400 });
    return { by: 'ref', ref };
  }
  if (await page.focused()) return { by: 'focused' };
  const n = await page.count();
  if (n === 1) return { by: 'only' };
  throw Object.assign(new Error(n ? 'There is more than one file input on the page: name the one to use.' : 'There is no file input on the page.'), { status: 400 });
}
