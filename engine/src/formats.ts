// Readers for the files lawyers actually receive: spreadsheets, legacy Word,
// Outlook messages, email with attachments, slides, RTF and OpenDocument.
// Each returns plain text split into pages (sheets, slides, attachments) so
// every passage keeps an address. All parsing is local.
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import WordExtractor from 'word-extractor';
import MsgReaderModule from '@kenjiuno/msgreader';
import PostalMime from 'postal-mime';

export interface Read { pages: string[]; meta: Record<string, unknown> }
/** Reads a nested attachment (email / msg) with the main pipeline. */
export type Inner = (filename: string, buf: Buffer) => Promise<string>;

// CommonJS default export: tsx and tsc disagree on interop, so resolve at runtime.
const MsgReader: any = (MsgReaderModule as any).default ?? MsgReaderModule;

const MAX_ROWS = Number(process.env.SHEET_MAX_ROWS || '5000');
const ROWS_PER_BLOCK = 25;

// ── Spreadsheets (xlsx, xlsm, xls, xlsb, ods, csv, tsv) ────────────────────
export function readSheet(buf: Buffer, ext: string): Read {
  const wb = ext === 'csv' || ext === 'tsv'
    ? XLSX.read(buf.toString('utf8'), { type: 'string', raw: true, FS: ext === 'tsv' ? '\t' : undefined } as any)
    : XLSX.read(buf, { type: 'buffer', cellDates: true, cellHTML: false, cellFormula: false });
  const pages: string[] = [];
  const sheets: string[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const first = XLSX.utils.decode_range(ws['!ref']).s.r;
    const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, blankrows: true, defval: '' });
    const kept: { n: number; cells: string[] }[] = [];
    rows.forEach((r, i) => {
      const cells = (r || []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim());
      if (cells.some(Boolean)) kept.push({ n: first + i + 1, cells });
    });
    if (!kept.length) continue;
    let width = 0;
    for (const k of kept) { let w = k.cells.length; while (w && !k.cells[w - 1]) w--; width = Math.max(width, w); }
    const line = (k: { cells: string[] }) => k.cells.slice(0, width).join(' | ');
    const shown = kept.slice(0, MAX_ROWS);
    let out = `Sheet "${name}": ${kept.length} rows, ${width} columns\n\n`;
    for (let i = 0; i < shown.length; i += ROWS_PER_BLOCK) {
      const block = shown.slice(i, i + ROWS_PER_BLOCK);
      // Repeat the header row in each block so a passage read alone still makes sense.
      out += `Rows ${block[0].n}-${block[block.length - 1].n}\n${i > 0 ? `${line(shown[0])}\n` : ''}${block.map(line).join('\n')}\n\n`;
    }
    if (kept.length > MAX_ROWS) out += `(${kept.length - MAX_ROWS} further rows were not read)\n`;
    pages.push(out);
    sheets.push(name);
  }
  return { pages, meta: { sheets } };
}

// ── Legacy Word (.doc) ────────────────────────────────────────────────────
export async function readDoc(buf: Buffer): Promise<Read> {
  const doc = await new WordExtractor().extract(buf);
  const parts = [doc.getBody(), doc.getFootnotes() && `Footnotes\n\n${doc.getFootnotes()}`, doc.getEndnotes() && `Endnotes\n\n${doc.getEndnotes()}`].filter(Boolean) as string[];
  return { pages: [parts.join('\n\n')], meta: {} };
}

// ── Email (.eml) with attachments ─────────────────────────────────────────
const addr = (a?: { name?: string; address?: string } | null) => (a ? (a.name && a.address ? `${a.name} <${a.address}>` : a.address || a.name || '') : '');

export async function readEml(buf: Buffer, inner: Inner, htmlToText: (h: string) => string): Promise<Read> {
  const email = await PostalMime.parse(buf);
  const meta: Record<string, unknown> = {
    from: addr(email.from as any), to: (email.to || []).map(addr as any).join(', '), cc: (email.cc || []).map(addr as any).join(', '),
    date: email.date || '', subject: email.subject || '',
  };
  const head = headerBlock(meta);
  const body = (email.text || (email.html ? htmlToText(email.html) : '')).trim();
  const atts = (email.attachments || []).filter((a) => a.disposition !== 'inline' || !a.mimeType?.startsWith('image/'));
  const pages = [`${head}\n\n${body}`];
  const names: string[] = [];
  for (const a of atts.slice(0, 20)) {
    const name = a.filename || `attachment.${(a.mimeType || 'bin').split('/').pop()}`;
    names.push(name);
    const content = typeof a.content === 'string' ? Buffer.from(a.content) : Buffer.from(a.content as ArrayBuffer);
    pages.push(await attachmentPage(name, content, inner));
  }
  if (names.length) meta.attachments = names;
  return { pages, meta };
}

// ── Outlook (.msg) with attachments ───────────────────────────────────────
export async function readMsg(buf: Buffer, inner: Inner): Promise<Read> {
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  const reader = new MsgReader(ab);
  const d = reader.getFileData() as any;
  const who = (r: any) => (r?.name && r?.email && r.name !== r.email ? `${r.name} <${r.email}>` : r?.email || r?.name || '');
  const recips = (d.recipients || []) as any[];
  const meta: Record<string, unknown> = {
    from: who({ name: d.senderName, email: d.senderSmtpAddress || d.senderEmail }),
    to: recips.filter((r) => (r.recipType || 'to') === 'to').map(who).join(', '),
    cc: recips.filter((r) => r.recipType === 'cc').map(who).join(', '),
    date: d.messageDeliveryTime || d.clientSubmitTime || '', subject: d.subject || '',
  };
  const pages = [`${headerBlock(meta)}\n\n${String(d.body || '').trim()}`];
  const names: string[] = [];
  for (const a of ((d.attachments || []) as any[]).slice(0, 20)) {
    if (a.attachmentHidden) continue;
    try {
      const att = reader.getAttachment(a);
      const name = att.fileName || a.fileName || 'attachment';
      names.push(name);
      pages.push(a.innerMsgContent ? `Attachment: ${name}\n\n(embedded message)` : await attachmentPage(name, Buffer.from(att.content), inner));
    } catch { /* unreadable attachment: skip */ }
  }
  if (names.length) meta.attachments = names;
  return { pages, meta };
}

function headerBlock(meta: Record<string, unknown>) {
  return (['from', 'to', 'cc', 'date', 'subject'] as const)
    .filter((k) => meta[k])
    .map((k) => `${k[0].toUpperCase()}${k.slice(1)}: ${meta[k]}`)
    .join('\n');
}

async function attachmentPage(name: string, buf: Buffer, inner: Inner) {
  let text = '';
  try { text = await inner(name, buf); } catch { /* unreadable */ }
  return `Attachment: ${name}\n\n${text.trim() || '(no readable text)'}`;
}

// ── PowerPoint (.pptx) and OpenDocument (.odt, .odp) ──────────────────────
const decodeXml = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');

function drawingText(xml: string): string {
  return xml.split(/<\/a:p>/)
    .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => decodeXml(m[1])).join(''))
    .map((s) => s.trim()).filter(Boolean).join('\n');
}

export async function readPptx(buf: Buffer): Promise<Read> {
  const zip = await JSZip.loadAsync(buf);
  const num = (n: string) => Number(n.match(/(\d+)\.xml$/)?.[1] || 0);
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  const pages: string[] = [];
  for (const s of slides) {
    const body = drawingText(await zip.file(s)!.async('string'));
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${num(s)}.xml`);
    const notes = notesFile ? drawingText(await notesFile.async('string')).replace(/^\d+$/m, '').trim() : '';
    pages.push(`Slide ${num(s)}\n\n${body}${notes ? `\n\nSpeaker notes\n${notes}` : ''}`);
  }
  return { pages, meta: { slides: slides.length } };
}

export async function readOpenDocument(buf: Buffer): Promise<Read> {
  const zip = await JSZip.loadAsync(buf);
  const xml = (await zip.file('content.xml')?.async('string')) || '';
  const text = xml
    .replace(/<text:(?:tab|s)\s*\/>/g, ' ')
    .replace(/<text:line-break\s*\/>/g, '\n')
    .replace(/<\/text:(?:p|h)>/g, '\n\n')
    .replace(/<[^>]+>/g, '');
  return { pages: [decodeXml(text)], meta: {} };
}

// ── RTF ───────────────────────────────────────────────────────────────────
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'pict', 'object', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'fldinst']);

export function rtfToText(rtf: string): string {
  let out = '';
  let skip = false;
  const stack: boolean[] = [];
  let i = 0;
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') {
      stack.push(skip);
      i++;
      const m = /^\\(\*\\)?([a-z]+)/i.exec(rtf.slice(i, i + 40));
      if (m && (m[1] || RTF_SKIP.has(m[2].toLowerCase()))) skip = true;
      continue;
    }
    if (c === '}') { skip = stack.pop() ?? false; i++; continue; }
    if (c === '\\') {
      const m = /^\\([a-z]+)(-?\d+)? ?|^\\'([0-9a-f]{2})|^\\([\s\S])/i.exec(rtf.slice(i, i + 40));
      if (!m) { i++; continue; }
      i += m[0].length;
      if (skip) continue;
      if (m[3]) out += String.fromCharCode(parseInt(m[3], 16));
      else if (m[4] !== undefined) {
        if ('{}\\'.includes(m[4])) out += m[4];
        else if (m[4] === '~') out += ' ';
        else if (m[4] === '\n' || m[4] === '\r') out += '\n';
      } else {
        const w = m[1].toLowerCase();
        if (w === 'par' || w === 'line' || w === 'sect' || w === 'page' || w === 'row') out += '\n';
        else if (w === 'tab' || w === 'cell') out += '\t';
        else if (w === 'u' && m[2]) {
          let n = Number(m[2]);
          if (n < 0) n += 65536;
          out += String.fromCharCode(n);
          if (rtf[i] === '?') i++; // the ANSI fallback character
        }
      }
      continue;
    }
    if (c !== '\r' && c !== '\n' && !skip) out += c;
    i++;
  }
  return out;
}
