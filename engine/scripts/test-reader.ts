// Manual check of the model reader: builds an image-only (scanned) PDF from a
// public CUAD contract and runs it through extract(). Usage: tsx scripts/test-reader.ts <pdf>
import { readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import { extract } from '../src/extract.js';

const src = mupdf.Document.openDocument(readFileSync(process.argv[2]), 'application/pdf');
const out = new mupdf.Buffer();
const w = new mupdf.DocumentWriter(out, 'pdf', '');
for (let i = 0; i < Math.min(3, src.countPages()); i++) {
  const page = src.loadPage(i);
  const b = page.getBounds();
  const pix = page.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceGray, false, true);
  const img = new mupdf.Image(pix);
  const dev = w.beginPage(b);
  dev.fillImage(img, [b[2] - b[0], 0, 0, b[3] - b[1], b[0], b[1]], 1);
  w.endPage();
}
w.close();
const scanned = Buffer.from(out.asUint8Array());
const t = Date.now();
const x = await extract('scanned-contract.pdf', scanned);
console.log(JSON.stringify({ ms: Date.now() - t, pages: x.pages, meta: x.meta, chars: x.text.length }));
console.log(x.text.slice(0, 900));
