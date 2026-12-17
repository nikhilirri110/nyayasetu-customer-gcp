// Local OCR for scanned PDFs and images (DOC_READER=local only; the default
// is the model reader in reader.ts). Runs entirely on this machine:
// MuPDF (WASM) renders pages (PDF, multi-page TIFF, any image), Tesseract (WASM)
// reads them. Document content never leaves the process. The only network use
// is a one-time download of the public English language model, cached under
// engine/.cache/tesseract.
import { createWorker, type Worker } from 'tesseract.js';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

export const OCR_ENABLED = process.env.OCR !== '0';
const MAX_PAGES = Number(process.env.OCR_MAX_PAGES || '60');
const CACHE = fileURLToPath(new URL('../.cache/tesseract', import.meta.url));

let worker: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getWorker() {
  if (!worker) {
    mkdirSync(CACHE, { recursive: true });
    worker = createWorker('eng', 1, { cachePath: CACHE, logger: () => {} });
  }
  return worker;
}

/** Serialise OCR jobs: one worker, one page at a time (CPU-bound). */
function run<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

export interface OcrPage { text: string; confidence: number }

async function recognise(image: Buffer | Uint8Array): Promise<OcrPage> {
  const w = await getWorker();
  const { data } = await w.recognize(Buffer.from(image));
  return { text: data.text || '', confidence: Number(data.confidence || 0) };
}

/**
 * Render and OCR pages of a PDF or image file. `magic` is a mime type or file
 * name MuPDF uses to pick the format. `only` limits OCR to those page indexes.
 * Pages that are not OCRed come back as null.
 */
export async function ocrDocument(buf: Buffer | Uint8Array, magic: string, only?: number[]): Promise<{ pages: (OcrPage | null)[]; total: number }> {
  const mupdf = await import('mupdf');
  const doc = mupdf.Document.openDocument(new Uint8Array(buf), magic);
  const total = doc.countPages();
  const want = new Set((only ?? [...Array(total).keys()]).slice(0, MAX_PAGES));
  const pages: (OcrPage | null)[] = [];
  const isPdf = /pdf/i.test(magic);
  for (let i = 0; i < total; i++) {
    if (!want.has(i)) { pages.push(null); continue; }
    const page = doc.loadPage(i);
    const [x0, y0, x1, y1] = page.getBounds();
    const long = Math.max(x1 - x0, y1 - y0) || 1;
    // PDFs: ~200 dpi. Images: about 2400 px on the long edge. Never over 3500 px.
    const scale = Math.min(isPdf ? 2.8 : 2400 / long, 3500 / long);
    const png = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceGray, false, true).asPNG();
    pages.push(await run(() => recognise(png)));
  }
  return { pages, total };
}

export async function stopOcr() {
  if (worker) { const w = await worker; worker = null; await w.terminate(); }
}
