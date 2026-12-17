// Work product → PowerPoint (.pptx): a partner briefing deck built with
// pptxgenjs, following the Anthropic pptx skill rules (16:9 wide canvas set
// before any slide, hex colours without "#", native bullets and tables, fresh
// option objects per call, speaker notes via addNotes). Each section becomes a
// slide of short bullets with the full text in the notes; tables become native
// table slides; evidence tokens become numbered source references listed at the end.
// Server-only: it pulls in `pptxgenjs`.
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { dedash } from './format';
import { parse, type Block, type DocxCitation, type LegalDocMeta } from './legal-docx';
import type { FlatTable } from './legal-xlsx';
import { serverCountry } from './country';

// ── Canvas and palette (LAYOUT_WIDE = 13.333" x 7.5") ──────────────────────────
const W = 13.333, H = 7.5, X = 0.65, CW = W - 2 * X;
const INK = '1F2328', MUTED = '6B6F76', ACCENT = '1F3A5F', RULE = 'D9D6CE', PAPER = 'FAF9F6', HEAD = 'E9ECF1', STRIPE = 'F6F7F9';
const SERIF = 'Georgia', SANS = 'Calibri';
const BULLETS_PER_SLIDE = 6, MAX_COLS = 7, TABLE_TOP = 1.55, TABLE_BOTTOM = H - 1.05, CELL_CHARS = 160;

type Run = { text: string; options?: Record<string, unknown> };
/** One paragraph on a slide: a bullet, or (plain) a subheading or quote. */
type Item = { runs: Run[]; level: number; plain?: boolean };

const clean = (s: string) => dedash(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);
const plain = (s: string) => clean(s).replace(/\[\[E:[a-z0-9]+\]\]/g, '').replace(/\[I:[a-z0-9]+\]/g, '').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/[*_`]/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
const longDate = (d: Date) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
/** The first sentence or two, short enough to read on a slide. */
const gist = (s: string, n = 230) => { const t = s.match(/^(.+?[.!?])(\s+.+?[.!?])?(\s|$)/); return clip((t ? t[1] + (t[2] || '') : s).trim(), n); };

interface Refs { byId: Map<string, number>; list: DocxCitation[]; cites: Map<string, DocxCitation> }

/** Inline markdown → text runs: bold kept, citations become [n] markers. */
function runs(text: string, refs: Refs, base: Record<string, unknown> = {}): Run[] {
  const s = clean(text).replace(/\[I:[a-z0-9]+\]/g, '').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/<br\s*\/?>/gi, ' ');
  const out: Run[] = [];
  const re = /(\*\*[^*]+\*\*|\[\[E:[a-z0-9]+\]\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const push = (t: string, o: Record<string, unknown> = {}) => { const v = t.replace(/[*_`]/g, ''); if (v) out.push({ text: v, options: { ...base, ...o } }); };
  while ((m = re.exec(s))) {
    push(s.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) push(tok.slice(2, -2), { bold: true });
    else {
      const id = tok.slice(4, -2);
      if (refs.cites.has(id)) {
        let n = refs.byId.get(id);
        if (!n) { n = refs.list.length + 1; refs.byId.set(id, n); refs.list.push(refs.cites.get(id)!); }
        out.push({ text: ` [${n}]`, options: { ...base, color: ACCENT, fontSize: 11 } });
      }
    }
    last = m.index + tok.length;
  }
  push(s.slice(last));
  return out.length ? out : [{ text: '', options: base }];
}

// ── Slide furniture ──────────────────────────────────────────────────────────
function chrome(pres: PptxGenJS, meta: LegalDocMeta, legend: string) {
  pres.defineSlideMaster({
    title: 'CONTENT',
    background: { color: 'FFFFFF' },
    objects: [
      { line: { x: X, y: H - 0.55, w: CW, h: 0, line: { color: RULE, width: 0.75 } } },
      { text: { text: legend, options: { x: X, y: H - 0.5, w: CW * 0.6, h: 0.3, fontFace: SANS, fontSize: 9, color: MUTED, margin: 0 } } },
      { text: { text: clean([meta.matterName, meta.matterNumber].filter(Boolean).join(' · ')), options: { x: X + CW * 0.6, y: H - 0.5, w: CW * 0.4 - 0.5, h: 0.3, fontFace: SANS, fontSize: 9, color: MUTED, align: 'right', margin: 0 } } },
    ],
    slideNumber: { x: W - X - 0.4, y: H - 0.5, w: 0.4, h: 0.3, fontFace: SANS, fontSize: 9, color: MUTED, align: 'right' },
  });
}

function titled(pres: PptxGenJS, title: string) {
  const s = pres.addSlide({ masterName: 'CONTENT' });
  s.addText(clip(plain(title), 90), { x: X, y: 0.4, w: CW, h: 0.8, fontFace: SERIF, fontSize: 26, color: INK, valign: 'bottom', margin: 0, fit: 'shrink' });
  s.addShape(pres.ShapeType.line, { x: X, y: 1.3, w: 1.2, h: 0, line: { color: ACCENT, width: 2 } });
  return s;
}

function bulletSlide(pres: PptxGenJS, title: string, items: Item[], notes: string[]) {
  const s = titled(pres, title);
  const body: Run[] = [];
  items.forEach((it, i) => {
    it.runs.forEach((r, k) => {
      const first = k === 0;
      const last = k === it.runs.length - 1;
      body.push({
        text: r.text,
        options: {
          ...r.options,
          ...(first ? (it.plain ? { bullet: false, paraSpaceBefore: i ? 8 : 0, paraSpaceAfter: 6 } : { bullet: { indent: 20 }, indentLevel: it.level, paraSpaceAfter: 10 }) : {}),
          ...(last && i < items.length - 1 ? { breakLine: true } : {}),
        },
      });
    });
  });
  s.addText(body as any, { x: X, y: 1.55, w: CW, h: H - 1.55 - 0.8, fontFace: SANS, fontSize: 18, color: INK, valign: 'top', margin: 0, fit: 'shrink' });
  if (notes.length) s.addNotes(notes.join('\n\n'));
}

function tableSlides(pres: PptxGenJS, title: string, rows: string[][], refs: Refs, note?: string) {
  if (rows.length < 1) return;
  const [head, ...data] = rows;
  const cols = Math.min(MAX_COLS, head.length);
  const dropped = head.length - cols;
  const lens = Array.from({ length: cols }, (_, c) => Math.min(60, Math.max(4, ...rows.map((r) => plain(r[c] || '').length))));
  const sum = lens.reduce((a, b) => a + b, 0);
  const colW = lens.map((l) => (l / sum) * CW);
  const size = cols >= 6 ? 10 : cols >= 4 ? 11 : 12;
  // Estimate each row's height from wrapped lines, and fill each slide to the footer.
  const lineH = (size * 1.2) / 72, charW = (size * 0.5) / 72;
  const rowH = (r: string[]) => 0.12 + lineH * Math.max(1, ...colW.map((w, c) => Math.ceil((Math.min(CELL_CHARS, plain(r[c] || '').length + 5) * charW) / Math.max(0.3, w - 0.12))));
  const pageRows: string[][][] = [];
  let used = rowH(head), cur: string[][] = [];
  for (const r of data) {
    const h = rowH(r);
    if (cur.length && used + h > TABLE_BOTTOM - TABLE_TOP) { pageRows.push(cur); cur = []; used = rowH(head); }
    cur.push(r); used += h;
  }
  pageRows.push(cur);
  const pages = pageRows.length;
  for (let p = 0; p < pages; p++) {
    const s = titled(pres, pages > 1 ? `${title} (${p + 1} of ${pages})` : title);
    const slice = pageRows[p];
    const cell = (text: string, header: boolean, stripe: boolean) => ({
      text: header ? plain(text) : runs(clip(text, CELL_CHARS), refs, { fontSize: size }) as any,
      options: { bold: header, fill: { color: header ? HEAD : stripe ? STRIPE : 'FFFFFF' }, color: INK, fontFace: SANS, fontSize: size, valign: 'top' as const, margin: 0.06 },
    });
    s.addTable([
      head.slice(0, cols).map((h) => cell(h, true, false)),
      ...slice.map((r, i) => Array.from({ length: cols }, (_, c) => cell(r[c] || '', false, i % 2 === 1))),
    ], { x: X, y: TABLE_TOP, w: CW, colW, border: { type: 'solid', color: RULE, pt: 0.75 }, autoPage: false });
    const foot = [dropped > 0 ? `${dropped} more column${dropped > 1 ? 's' : ''} in the Excel and Word exports.` : '', note || ''].filter(Boolean).join(' ');
    if (foot) s.addText(foot, { x: X, y: H - 0.95, w: CW, h: 0.3, fontFace: SANS, fontSize: 10, italic: true, color: MUTED, margin: 0 });
  }
}

// ── Sections: headings split the document into slides ─────────────────────────
interface Section { title: string; blocks: Block[] }

function sections(blocks: Block[], fallback: string): Section[] {
  const top = blocks.some((b) => b.t === 'h' && b.level === 2) ? 2 : 1;
  const out: Section[] = [];
  let cur: Section = { title: fallback, blocks: [] };
  for (const b of blocks) {
    if (b.t === 'h' && b.level <= top) { if (cur.blocks.length) out.push(cur); cur = { title: b.text, blocks: [] }; continue; }
    cur.blocks.push(b);
  }
  if (cur.blocks.length) out.push(cur);
  return out;
}

const FIELD = /^\**\s*(to|from|date|re|cc|bcc|subject|matter|client)\s*:?\**\s*:/i;

export async function renderLegalPptx(markdown: string, meta: LegalDocMeta, cites: DocxCitation[] = [], table?: FlatTable): Promise<Buffer> {
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  pres.author = 'Nyaya Setu';
  pres.company = 'Nyaya Setu';
  pres.title = clean(meta.title);
  pres.subject = `${meta.kindLabel}: ${meta.matterName}`;
  const privileged = meta.privileged !== false;
  const legend = [privileged ? 'PRIVILEGED AND CONFIDENTIAL' : 'CONFIDENTIAL', privileged ? (serverCountry().code === 'IN' ? 'LEGAL ADVICE' : 'ATTORNEY WORK PRODUCT') : '', meta.final ? '' : 'DRAFT'].filter(Boolean).join(' | ');
  chrome(pres, meta, legend);
  const refs: Refs = { byId: new Map(), list: [], cites: new Map(cites.map((c) => [c.id, c])) };

  // Title slide.
  const t = pres.addSlide();
  t.background = { color: PAPER };
  t.addShape(pres.ShapeType.rect, { x: 0, y: 0, w: 0.28, h: H, fill: { color: ACCENT }, line: { color: ACCENT, width: 0 } });
  t.addText(meta.kindLabel.toUpperCase(), { x: 1.1, y: 1.7, w: 10.5, h: 0.4, fontFace: SANS, fontSize: 13, bold: true, color: ACCENT, charSpacing: 3, margin: 0 });
  t.addText(clip(plain(meta.title), 140), { x: 1.1, y: 2.15, w: 10.8, h: 1.9, fontFace: SERIF, fontSize: 38, color: INK, valign: 'top', margin: 0, fit: 'shrink' });
  t.addShape(pres.ShapeType.line, { x: 1.1, y: 4.25, w: 1.6, h: 0, line: { color: ACCENT, width: 2 } });
  const facts = [
    [meta.matterName, meta.matterNumber].filter(Boolean).join(' · '),
    meta.client ? `Client: ${meta.client}` : '',
    meta.partner ? `Responsible partner: ${meta.partner}` : '',
    [meta.date ? longDate(meta.date) : '', meta.version ? `Version ${meta.version}` : ''].filter(Boolean).join(' · '),
  ].filter(Boolean);
  t.addText(facts.map((f, i) => ({ text: clean(f), options: { breakLine: i < facts.length - 1 } })), { x: 1.1, y: 4.5, w: 10.5, h: 1.4, fontFace: SANS, fontSize: 15, color: MUTED, valign: 'top', margin: 0, paraSpaceAfter: 4 });
  t.addText(legend, { x: 1.1, y: H - 0.8, w: 10.5, h: 0.3, fontFace: SANS, fontSize: 10, bold: true, color: '8A1C1C', margin: 0 });

  // Body: drop the memo caption lines and a leading H1 that repeats the title.
  let blocks = parse(markdown || '').filter((b) => !((b.t === 'p' || b.t === 'li') && FIELD.test(b.text.trim())));
  if (blocks[0]?.t === 'h' && blocks[0].level === 1) blocks = blocks.slice(1);
  for (const sec of sections(blocks, meta.title)) {
    let items: Item[] = [];
    let notes: string[] = [];
    let part = 0;
    const flush = () => {
      if (!items.length) return;
      bulletSlide(pres, part++ ? `${sec.title} (continued)` : sec.title, items, notes);
      items = []; notes = [];
    };
    for (const b of sec.blocks) {
      if (b.t === 'table') { flush(); tableSlides(pres, sec.title, b.rows, refs); continue; }
      if (b.t === 'hr' || b.t === 'code') continue;
      if (b.t === 'h') { notes.push(plain(b.text)); items.push({ runs: runs(`**${b.text.replace(/\*\*/g, '')}**`, refs, { color: ACCENT }), level: 0, plain: true }); }
      else if (b.t === 'li') { notes.push(`- ${plain(b.text)}`); items.push({ runs: runs(clip(b.text, 260), refs), level: Math.min(1, b.level) }); }
      else if (b.t === 'quote') { notes.push(plain(b.text)); items.push({ runs: runs(`“${clip(plain(b.text), 260)}”`, refs, { italic: true, color: MUTED }), level: 0, plain: true }); }
      else if (b.t === 'p') {
        notes.push(plain(b.text));
        const short = gist(b.text);
        items.push({ runs: runs(short.length < b.text.length && !/\[\[E:/.test(short) ? short : clip(b.text, 260), refs), level: 0 });
      }
      if (items.length >= BULLETS_PER_SLIDE) flush();
    }
    flush();
  }

  // Tabular work product whose text has no table of its own: the rows themselves.
  if (table?.rows.length && !blocks.some((b) => b.t === 'table')) tableSlides(pres, `${meta.kindLabel}: ${table.rows.length} rows`, [table.columns.map((c) => c.label), ...table.rows], refs, 'Full detail and source quotes are in the Excel export.');

  // Sources: every citation used, numbered in order of first use.
  for (let i = 0; i < refs.list.length; i += 5) {
    const s = titled(pres, i ? 'Sources (continued)' : 'Sources');
    const body: Run[] = [];
    refs.list.slice(i, i + 5).forEach((c, k, arr) => {
      const n = i + k + 1;
      body.push({ text: `[${n}] `, options: { bold: true, color: ACCENT } });
      body.push({ text: clean(c.label), options: { bold: true } });
      body.push({ text: c.verified ? '  Verified against source' : '', options: { color: '2F7A4D', fontSize: 11 } });
      body.push({ text: '', options: { breakLine: true } });
      body.push({ text: `“${clip(plain(c.quote), 230)}”`, options: { italic: true, color: MUTED, fontSize: 13, paraSpaceAfter: 12, ...(k < arr.length - 1 ? { breakLine: true } : {}) } });
    });
    s.addText(body as any, { x: X, y: 1.55, w: CW, h: H - 1.55 - 0.8, fontFace: SANS, fontSize: 14, color: INK, valign: 'top', margin: 0, fit: 'shrink' });
  }

  const out = await pres.write({ outputType: 'nodebuffer' });
  return onePPrPerParagraph(Buffer.from(out as ArrayBuffer));
}

/** pptxgenjs writes an <a:pPr> before every run, so a paragraph with bold or a
 *  citation gets several, and later ones (buNone) cancel the bullet. The schema
 *  allows one, first: keep it and drop the rest. */
async function onePPrPerParagraph(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  const PPR = /<a:pPr[^>]*\/>|<a:pPr[^>]*>[\s\S]*?<\/a:pPr>/g;
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async('string');
    zip.file(name, xml.replace(/<a:p>[\s\S]*?<\/a:p>/g, (p) => { let n = 0; return p.replace(PPR, (m) => (n++ === 0 ? m : '')); }));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
