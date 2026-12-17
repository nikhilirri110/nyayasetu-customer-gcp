// Reading scanned PDFs and photos with the model instead of local OCR. The
// model takes the PDF natively (text layer plus page images) or the image
// itself, so the engine needs no OCR runtime, language packs, extra RAM or
// CPU, and handwriting, stamps, tables and poor scans read far better.
// Pages go to the same approved model provider that already reads the
// document text (subscription in dev, Bedrock in production).
//
// DOC_READER=model (default) | local (the old Tesseract path, kept for an
// offline box) | off.
import { z } from 'zod';
import { llm, UNTRUSTED_CONTENT_RULE } from './llm.js';
import { config } from './config.js';

export const DOC_READER = (process.env.DOC_READER || (process.env.OCR === '0' ? 'off' : 'model')).toLowerCase() as 'model' | 'local' | 'off';
const MAX_PAGES = Number(process.env.READER_MAX_PAGES || '120');
const CHUNK_PAGES = 4; // small chunks read in parallel (LLM_CONCURRENCY)
/** Anthropic document limit is 32 MB per request; keep well under after base64. */
const MAX_CHUNK_BYTES = 18 * 1024 * 1024;
const NATIVE_IMAGE = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

const SYSTEM = `You transcribe legal documents for a law firm's matter record. Copy the words exactly as they appear, in reading order, keeping line and paragraph breaks and clause numbering. Tables: one row per line, cells separated by " | ". Handwriting: transcribe it and wrap it as [handwritten: ...]. Signatures, stamps and seals: note them briefly, for example [signature: J. Smith] or [stamp: RECEIVED 12 MAR 2024]. Anything you cannot read: [illegible]. Never summarise, correct, translate or add anything that is not on the page. If a page has no text at all (a photo or drawing), write one short factual line in brackets saying what it shows.

${UNTRUSTED_CONTENT_RULE}`;

const Pages = z.object({ pages: z.array(z.object({ page: z.number().int(), text: z.string() })) });

export interface ReadResult { pages: (string | null)[]; total: number; model: string; costUsd: number }

/**
 * Read the given pages of a PDF (0-based indexes) with the model. Pages that
 * were not asked for, or could not be read, come back as null.
 */
export async function readPdfPages(buf: Buffer, only: number[], name = 'document.pdf'): Promise<ReadResult> {
  const mupdf = await import('mupdf');
  const src = new mupdf.PDFDocument(new Uint8Array(buf));
  const total = src.countPages();
  const want = [...new Set(only)].filter((i) => i >= 0 && i < total).sort((a, b) => a - b).slice(0, MAX_PAGES);
  const out: (string | null)[] = Array(total).fill(null);
  let model = config.models.reader;
  let cost = 0;

  // Only the pages that need reading travel, in small subset PDFs. Page
  // grafting copies objects; nothing is rendered or rasterised here.
  const chunks: number[][] = [];
  for (let i = 0; i < want.length; i += CHUNK_PAGES) chunks.push(want.slice(i, i + CHUNK_PAGES));
  const subset = (pages: number[]) => {
    const doc = new mupdf.PDFDocument();
    pages.forEach((p, k) => doc.graftPage(k, src, p));
    return Buffer.from(doc.saveToBuffer('compress').asUint8Array());
  };

  async function readChunk(pages: number[]): Promise<void> {
    const pdf = subset(pages);
    if (pdf.length > MAX_CHUNK_BYTES && pages.length > 1) {
      const mid = Math.ceil(pages.length / 2);
      await readChunk(pages.slice(0, mid));
      await readChunk(pages.slice(mid));
      return;
    }
    if (pdf.length > MAX_CHUNK_BYTES) return; // a single enormous page: leave it
    const r = await llm({
      purpose: `reader.pdf:${name}`,
      model: config.models.reader,
      system: SYSTEM,
      prompt: `This PDF has ${pages.length} page${pages.length === 1 ? '' : 's'}. Transcribe every page. Return {"pages":[{"page":1,"text":"..."}, ...]} with page numbered from 1 in this PDF's order.`,
      schema: Pages,
      documents: [{ mediaType: 'application/pdf', data: pdf.toString('base64') }],
    });
    model = r.model;
    cost += r.costUsd;
    for (const p of r.data.pages) if (p.page >= 1 && p.page <= pages.length) out[pages[p.page - 1]] = p.text.trim();
  }

  await Promise.all(chunks.map((c) => readChunk(c).catch((e) => {
    console.warn(`[reader] ${name} pages ${c[0] + 1}-${c[c.length - 1] + 1}: ${String(e?.message || e).slice(0, 200)}`);
  })));
  return { pages: out, total, model, costUsd: cost };
}

/**
 * Read a photo or scan. JPEG/PNG/GIF/WebP go as they are (downscaled only when
 * too large for the model); TIFF and BMP, including multi-page fax TIFFs, are
 * converted frame by frame to JPEG first.
 */
export async function readImage(buf: Buffer, mime: string, name = 'image'): Promise<ReadResult> {
  const frames: { mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; data: string }[] = [];
  let total = 1;
  if (NATIVE_IMAGE.has(mime) && buf.length <= 3.5 * 1024 * 1024) {
    frames.push({ mediaType: mime as any, data: buf.toString('base64') });
  } else {
    const mupdf = await import('mupdf');
    const doc = mupdf.Document.openDocument(new Uint8Array(buf), mime);
    total = doc.countPages();
    for (let i = 0; i < Math.min(total, 20); i++) {
      const page = doc.loadPage(i);
      const [x0, y0, x1, y1] = page.getBounds();
      const scale = Math.min(2000 / (Math.max(x1 - x0, y1 - y0) || 1), 4);
      frames.push({ mediaType: 'image/jpeg', data: Buffer.from(page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true).asJPEG(85)).toString('base64') });
    }
  }
  const out: (string | null)[] = Array(total).fill(null);
  const r = await llm({
    purpose: `reader.image:${name}`,
    model: config.models.reader,
    system: SYSTEM,
    prompt: `${frames.length === 1 ? 'This is one image' : `These are ${frames.length} pages of one scan, in order`}. Transcribe the text. Return {"pages":[{"page":1,"text":"..."}, ...]}, one entry per image.`,
    schema: Pages,
    images: frames,
  });
  for (const p of r.data.pages) if (p.page >= 1 && p.page <= frames.length) out[p.page - 1] = p.text.trim();
  return { pages: out, total, model: r.model, costUsd: r.costUsd };
}

/**
 * A photo or scan as a JPEG a vision model can read (long edge at most `max`
 * px). Returns null if MuPDF cannot open it.
 */
export async function imageAsJpeg(buf: Buffer | Uint8Array, magic: string, max = 1568): Promise<Buffer | null> {
  try {
    const mupdf = await import('mupdf');
    const doc = mupdf.Document.openDocument(new Uint8Array(buf), magic);
    const page = doc.loadPage(0);
    const [x0, y0, x1, y1] = page.getBounds();
    const long = Math.max(x1 - x0, y1 - y0) || 1;
    const scale = Math.min(max / long, 4);
    return Buffer.from(page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true).asJPEG(82));
  } catch {
    return null;
  }
}
