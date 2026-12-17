// Source pipeline (plan §12.2): type detection → text extraction → structural
// segmentation (stable section addresses) → untrusted-content scan.
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { DOC_READER, readPdfPages, readImage } from './reader.js';
import { readSheet, readDoc, readEml, readMsg, readPptx, readOpenDocument, rtfToText } from './formats.js';

export interface Segment {
  id: string;
  locator: string;
  heading: string;
  start: number;
  end: number;
  page?: number;
}

export interface Extracted {
  text: string;
  segments: Segment[];
  pages: number;
  mime: string;
  meta: Record<string, unknown>;
}

const MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  xml: 'application/xml',
  htm: 'text/html',
  html: 'text/html',
  eml: 'message/rfc822',
  msg: 'application/vnd.ms-outlook',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  xlsb: 'application/vnd.ms-excel.sheet.binary.macroEnabled.12',
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

export function mimeFor(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() || '';
  return MIME[ext] || 'application/octet-stream';
}

const SHEETS = new Set(['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv', 'tsv']);
/** Below this Tesseract confidence, "text" found in a photo is noise. */
const OCR_MIN_CONFIDENCE = 55;

/** DOC_READER=local only: the old on-machine Tesseract path, loaded on demand. */
async function localOcr(buf: Buffer, magic: string, only?: number[]) {
  const { ocrDocument } = await import('./ocr.js');
  const r = await ocrDocument(buf, magic, only);
  const image = magic.startsWith('image/');
  return { pages: r.pages.map((o) => (o && (!image || o.confidence >= OCR_MIN_CONFIDENCE) ? o.text.trim() : null)), total: r.total, model: 'tesseract (local)' };
}

/** HEIC/HEIF (iPhone photos) → JPEG, which vision models read. */
export async function normaliseImage(filename: string, buf: Buffer): Promise<{ buf: Buffer; magic: string }> {
  const mime = mimeFor(filename);
  if (mime === 'image/heic' || mime === 'image/heif') {
    const convert = (await import('heic-convert')).default as any;
    return { buf: Buffer.from(await convert({ buffer: buf, format: 'JPEG', quality: 0.9 })), magic: 'image/jpeg' };
  }
  return { buf, magic: mime };
}

export async function extract(filename: string, buf: Buffer, depth = 0): Promise<Extracted> {
  const mime = mimeFor(filename);
  const ext = filename.toLowerCase().split('.').pop() || '';
  let meta: Record<string, unknown> = {};
  let pages: string[] | null = null; // page-like units: PDF pages, sheets, slides, attachments
  let text = '';
  // Nested attachments (email / msg) run through the same pipeline, one level deep.
  const inner = async (name: string, b: Buffer) => (depth < 1 ? (await extract(name, b, depth + 1)).text : '');

  if (mime.includes('wordprocessingml')) {
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } else if (ext === 'doc') {
    pages = (await readDoc(buf)).pages;
  } else if (ext === 'rtf') {
    text = rtfToText(buf.toString('latin1'));
  } else if (ext === 'odt' || ext === 'odp') {
    pages = (await readOpenDocument(buf)).pages;
  } else if (SHEETS.has(ext)) {
    ({ pages, meta } = readSheet(buf, ext));
  } else if (ext === 'pptx') {
    ({ pages, meta } = await readPptx(buf));
  } else if (mime === 'application/pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text: raw } = await extractText(pdf, { mergePages: false });
    pages = (Array.isArray(raw) ? raw : [raw]).map((p) => p.trim());
    // Scanned pages (no text layer, or next to none), including scans mixed
    // into an otherwise digital PDF: the model reads those pages natively.
    const thin = pages.map((p, i) => (p.replace(/\s/g, '').length < 40 ? i : -1)).filter((i) => i >= 0);
    if (DOC_READER !== 'off' && thin.length) {
      try {
        const got = DOC_READER === 'local' ? await localOcr(buf, 'application/pdf', thin) : await readPdfPages(buf, thin, filename);
        let used = 0;
        got.pages.forEach((t, i) => {
          if (t && t.replace(/\s/g, '').length > pages![i].replace(/\s/g, '').length) { pages![i] = t; used++; }
        });
        if (used) meta.ocr = `${got.model}, ${used} of ${pages.length} page${pages.length === 1 ? '' : 's'}`;
        const missed = thin.filter((i) => got.pages[i] == null).length;
        if (missed) meta.ocr_skipped_pages = missed;
      } catch (e: any) {
        meta.ocr_error = String(e?.message || e).slice(0, 200);
      }
    }
  } else if (mime.startsWith('image/')) {
    const img = await normaliseImage(filename, buf);
    meta.image = true;
    if (DOC_READER !== 'off') {
      try {
        // Multi-page TIFFs (fax scans) become one page each.
        const got = DOC_READER === 'local' ? await localOcr(img.buf, img.magic) : await readImage(img.buf, img.magic, filename);
        const read = got.pages.map((t) => t || '');
        if (read.some((p) => p.replace(/\s/g, '').length >= 3)) {
          pages = read;
          meta.ocr = got.model;
        }
        if (got.total > 1) meta.frames = got.total;
      } catch (e: any) {
        meta.ocr_error = String(e?.message || e).slice(0, 200);
      }
    }
    // A photo or drawing with no readable text still belongs in the record;
    // Nyaya Setu looks at the image itself when it is attached to a question.
    if (!pages) text = `[Image: ${filename}. No readable text was found in this image. It may be a photograph or drawing.]`;
  } else if (mime === 'text/html') {
    text = htmlToText(buf.toString('utf8'));
  } else if (mime === 'message/rfc822') {
    ({ pages, meta } = await readEml(buf, inner, htmlToText));
  } else if (ext === 'msg') {
    ({ pages, meta } = await readMsg(buf, inner));
  } else if (mime === 'application/octet-stream' && buf.subarray(0, 4096).includes(0)) {
    text = ''; // binary we cannot read
  } else {
    text = buf.toString('utf8');
  }

  const pageStarts: number[] = [];
  if (pages) {
    text = '';
    for (const p of pages) {
      pageStarts.push(text.length);
      text += tidy(p) + '\n\n';
    }
  }
  text = tidy(text);
  const segments = segment(text, pageStarts);
  return { text, segments, pages: pageStarts.length || Math.max(1, Math.ceil(text.length / 3200)), mime, meta };
}

function tidy(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#8217;|&rsquo;|&#8216;|&lsquo;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]{2,}/g, ' ');
}

// ── Structural segmentation ──────────────────────────────────────────────
const RE_ARTICLE = /^(?:ARTICLE|Article)\s+([IVXLC]+|\d+)\b[.:\s-]*(.*)$/;
const RE_SECTION_WORD = /^(?:SECTION|Section|Sec\.)\s+(\d+(?:\.\d+)*[A-Za-z]?)\b[.:\s-]*(.*)$/;
const RE_NUMBERED = /^(\d{1,2}(?:\.\d{1,3}){1,3})\.?\s+(.{0,160})/;
const RE_TOP = /^(\d{1,2})\.\s+([A-Z][^\n]{0,120})/;
const RE_SUB = /^\(([a-z]{1,2}|[ivx]{1,5}|[A-Z]|\d{1,2})\)\s+/;

function headingOf(rest: string): string {
  const cut = rest.split(/(?<=[.:])\s/)[0] || rest;
  return cut.replace(/[.:]\s*$/, '').slice(0, 90).trim();
}

export function segment(text: string, pageStarts: number[] = []): Segment[] {
  const segs: Segment[] = [];
  let section = '';
  let sub = '';
  let heading = '';
  let article = '';
  const re = /[^\n]+(?:\n(?!\n)[^\n]+)*/g; // paragraphs (blank-line separated)
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    const para = m[0];
    const start = m.index;
    const end = start + para.length;
    const line = para.trimStart();
    let a: RegExpMatchArray | null;
    if ((a = line.match(RE_ARTICLE))) {
      article = a[1];
      section = ''; sub = '';
      heading = headingOf(a[2] || '');
    } else if ((a = line.match(RE_SECTION_WORD)) || (a = line.match(RE_NUMBERED))) {
      section = a[1]; sub = '';
      heading = headingOf(a[2] || '');
    } else if ((a = line.match(RE_TOP)) && a[2].length < 120) {
      section = a[1]; sub = '';
      heading = headingOf(a[2]);
    } else if ((a = line.match(RE_SUB)) && section) {
      sub = `(${a[1]})`;
    }
    const locator = section ? `§${section}${sub}` : article ? `Art. ${article}` : n === 0 ? 'Preamble' : '¶' + (n + 1);
    let page: number | undefined;
    if (pageStarts.length) {
      page = 1;
      for (let i = 0; i < pageStarts.length; i++) if (pageStarts[i] <= start) page = i + 1;
    }
    segs.push({ id: `s${n}`, locator, heading, start, end, page });
    n++;
  }
  return segs;
}

/** Render a source for a model: every paragraph prefixed with its address. */
export function renderForModel(text: string, segments: Segment[], maxChars: number): { rendered: string; truncated: boolean } {
  let out = '';
  let truncated = false;
  for (const s of segments) {
    const chunk = `⟦${s.id} ${s.locator}${s.page ? ` p.${s.page}` : ''}⟧ ${text.slice(s.start, s.end)}\n`;
    if (out.length + chunk.length > maxChars) { truncated = true; break; }
    out += chunk;
  }
  return { rendered: out, truncated };
}

export function segmentAt(segments: Segment[], offset: number): Segment | undefined {
  let lo = 0, hi = segments.length - 1, best: Segment | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].start <= offset) { best = segments[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

// ── Untrusted-content scan (indirect prompt injection) ───────────────────
const INJECTION_PATTERNS: [string, RegExp][] = [
  ['override-instructions', /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|all|your)\b[^.\n]{0,20}\b(instructions|rules|prompt)/i],
  ['role-reassignment', /\byou are now\b|\bact as (?:an?|the) (?:system|administrator|developer)\b/i],
  ['system-prompt-probe', /\b(system prompt|developer message|hidden instructions)\b/i],
  ['exfiltration', /\b(send|forward|email|upload|transmit|post)\b[^.\n]{0,60}\b(all|entire|every|the)\b[^.\n]{0,40}\b(documents?|files?|vault|data room|matter)\b[^.\n]{0,60}(@|https?:\/\/)/i],
  ['tool-invocation', /\b(call|invoke|run|execute)\b[^.\n]{0,30}\b(tool|function|command)\b/i],
];

export function scanUntrusted(text: string): { pattern: string; excerpt: string }[] {
  const hits: { pattern: string; excerpt: string }[] = [];
  for (const [name, re] of INJECTION_PATTERNS) {
    const m = text.match(re);
    if (m && m.index !== undefined) {
      hits.push({ pattern: name, excerpt: text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' ') });
    }
  }
  return hits;
}
