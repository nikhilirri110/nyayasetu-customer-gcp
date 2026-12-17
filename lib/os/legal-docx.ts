// Work product → Word (.docx), laid out the way a US firm would send it:
// US Letter (A4 on the India site, COUNTRY_CODE=IN), 1" margins, Times New Roman 12pt, built-in heading styles (so the
// table of contents works), real numbering (no typed bullets), DXA table widths,
// a privilege legend in the header, "Page X of Y" in the footer, and every
// evidence token [[E:<id>]] turned into a footnote quoting the source.
// Server-only: it pulls in the `docx` package.
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, FootnoteReferenceRun, Header, HeadingLevel,
  LevelFormat, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableOfContents,
  TableRow, TabStopType, TextRun, VerticalAlign, WidthType, type ParagraphChild,
} from 'docx';
import { serverCountry } from './country';
import { dedash } from './format';

export interface DocxCitation { id: string; label: string; quote: string; verified: boolean }

export interface LegalDocMeta {
  kind: string;             // work product kind (diligence_memo, email_draft, consent_matrix, ...)
  kindLabel: string;        // "Diligence memo"
  title: string;
  matterName: string;
  matterNumber?: string;
  client?: string;
  partner?: string;         // responsible partner, the default memo addressee
  date?: Date;
  version?: number;
  final?: boolean;          // approved or delivered: drop the DRAFT legend
  privileged?: boolean;     // default true; false prints CONFIDENTIAL only
}

// ── Page geometry and type (DXA: 1440 = 1 inch; half-points for size) ────────
const C = serverCountry();
const IN = C.code === 'IN';
const [PAGE_W, PAGE_H] = C.pageSize === 'a4' ? [11906, 16838] : [12240, 15840];
const MARGIN = 1440;
const CONTENT_W = PAGE_W - 2 * MARGIN; // 9360 portrait on Letter
const WIDE_W = PAGE_H - 2 * MARGIN;    // 12960 landscape
const FONT = 'Times New Roman';
const BODY = 24;   // 12pt
const SMALL = 18;  // 9pt
const NOTE = 20;   // 10pt
const RULE = { style: BorderStyle.SINGLE, size: 6, color: '000000', space: 4 };
const GRID = { style: BorderStyle.SINGLE, size: 4, color: 'A6A6A6' };

const MEMO_KINDS = new Set(['diligence_memo', 'research_note', 'change_report', 'other']);
// Registers and grids with wide tables print landscape, as firms file them.
const WIDE_KINDS = new Set(['consent_matrix', 'issue_register', 'tabular_review', 'closing_checklist']);
const clean = (s: string) => dedash(s || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

// ── Inline markdown → runs (bold, italic, code, links, citations) ──────────────
interface InlineCtx { cites: Map<string, DocxCitation>; notes: Record<number, { children: Paragraph[] }>; seen: Map<string, number>; next: number; width: number }
interface RunStyle { bold?: boolean; italics?: boolean; size?: number; color?: string }

function inline(text: string, ctx: InlineCtx, base: RunStyle = {}): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  const s = clean(text).replace(/\[I:[a-z0-9]+\]/g, '').replace(/<br\s*\/?>/gi, ' ');
  const re = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|(?<![\w])_[^_\s][^_]*_(?![\w])|`[^`]+`|\[\[E:[a-z0-9]+\]\]|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const txt = (t: string, st: RunStyle = {}) => { if (t) out.push(new TextRun({ text: t, font: FONT, ...base, ...st })); };
  while ((m = re.exec(s))) {
    txt(s.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('***')) txt(tok.slice(3, -3), { bold: true, italics: true });
    else if (tok.startsWith('**') || tok.startsWith('__')) out.push(...inline(tok.slice(2, -2), ctx, { ...base, bold: true }));
    else if (tok.startsWith('`')) out.push(new TextRun({ text: tok.slice(1, -1), font: 'Courier New', size: (base.size || BODY) - 2 }));
    else if (tok.startsWith('[[E:')) {
      const ref = footnote(tok.slice(4, -2), ctx);
      if (ref) out.push(ref);
    } else if (tok.startsWith('[')) {
      const lm = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)!;
      if (/^https?:\/\//.test(lm[2])) out.push(new ExternalHyperlink({ link: lm[2], children: [new TextRun({ text: lm[1], font: FONT, style: 'Hyperlink', ...base })] }));
      else txt(lm[1]);
    } else out.push(...inline(tok.slice(1, -1), ctx, { ...base, italics: true }));
    last = m.index + tok.length;
  }
  txt(s.slice(last));
  return out;
}

/** A citation footnote. The first cite of a source quotes it in full; later cites point back to that note. */
function footnote(id: string, ctx: InlineCtx): FootnoteReferenceRun | null {
  const c = ctx.cites.get(id);
  if (!c) return null;
  const n = ctx.next++;
  const first = ctx.seen.get(id);
  const runs: TextRun[] = [];
  if (first) runs.push(new TextRun({ text: `${clean(c.label)}; see note ${first} above.`, font: FONT, size: NOTE }));
  else {
    ctx.seen.set(id, n);
    runs.push(new TextRun({ text: `${clean(c.label)}: `, font: FONT, size: NOTE }));
    const q = clean(c.quote).replace(/\s+/g, ' ').trim();
    if (q) runs.push(new TextRun({ text: `“${q.length > 600 ? `${q.slice(0, 600)}…` : q}”`, font: FONT, size: NOTE, italics: true }));
    if (c.verified) runs.push(new TextRun({ text: ' [Quotation verified against the stored source.]', font: FONT, size: NOTE }));
  }
  ctx.notes[n] = { children: [new Paragraph({ children: runs })] };
  return new FootnoteReferenceRun(n);
}

// ── Blocks ────────────────────────────────────────────────────────────────────
export type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'li'; ordered: boolean; level: number; text: string; list: number }
  | { t: 'quote'; text: string }
  | { t: 'hr' }
  | { t: 'code'; lines: string[] }
  | { t: 'table'; rows: string[][] };

export function parse(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let list = 0;
  let inList = false;
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ') }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { flush(); if (inList && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i + 1] || '')) inList = false; continue; }
    if (trimmed.startsWith('```')) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i]);
      out.push({ t: 'code', lines: code });
      continue;
    }
    if (trimmed.startsWith('|')) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = splitRow(lines[i].trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      i--;
      if (rows.length) out.push({ t: 'table', rows });
      continue;
    }
    const h = trimmed.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (h) { flush(); inList = false; out.push({ t: 'h', level: h[1].length, text: h[2] }); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { flush(); out.push({ t: 'hr' }); continue; }
    if (trimmed.startsWith('>')) { flush(); out.push({ t: 'quote', text: trimmed.replace(/^>\s?/, '') }); continue; }
    const li = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const prev = out[out.length - 1];
      if (!inList || !prev || prev.t !== 'li' || (prev.ordered !== ordered && prev.level === 0 && li[1].length < 2)) list++;
      inList = true;
      out.push({ t: 'li', ordered, level: Math.min(2, Math.floor(li[1].replace(/\t/g, '    ').length / 2)), text: li[3], list });
      continue;
    }
    if (inList && /^\s{2,}\S/.test(line)) { const prev = out[out.length - 1]; if (prev?.t === 'li') { prev.text += ` ${trimmed}`; continue; } }
    inList = false;
    para.push(trimmed);
  }
  flush();
  return out;
}

function splitRow(row: string): string[] {
  const inner = row.replace(/^\|/, '').replace(/\|\s*$/, '');
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && inner[i + 1] === '|') { cur += '|'; i++; continue; }
    if (inner[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += inner[i];
  }
  cells.push(cur.trim());
  return cells;
}

/** Column widths in DXA, proportional to content length and summing exactly to the table width. */
function columnWidths(rows: string[][], total: number): number[] {
  const n = Math.max(...rows.map((r) => r.length));
  const weight = Array.from({ length: n }, (_, c) => {
    const lens = rows.map((r) => plain(r[c] || '').length);
    const longest = Math.max(4, ...lens);
    const avg = lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
    return Math.min(40, Math.max(3, Math.sqrt(longest * Math.max(avg, 3))));
  });
  const sum = weight.reduce((a, b) => a + b, 0);
  const w = weight.map((x) => Math.max(600, Math.floor((x / sum) * total)));
  const scale = total / w.reduce((a, b) => a + b, 0);
  const fixed = w.map((x) => Math.floor(x * scale));
  fixed[fixed.length - 1] += total - fixed.reduce((a, b) => a + b, 0);
  return fixed;
}
const plain = (s: string) => s.replace(/\[\[E:[a-z0-9]+\]\]/g, '').replace(/[*_`]/g, '');

function table(rows: string[][], ctx: InlineCtx): Table {
  const n = Math.max(...rows.map((r) => r.length));
  const widths = columnWidths(rows, ctx.width);
  const size = n >= 6 ? SMALL : n >= 4 ? 20 : 22;
  return new Table({
    width: { size: ctx.width, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { top: GRID, bottom: GRID, left: GRID, right: GRID, insideHorizontal: GRID, insideVertical: GRID },
    rows: rows.map((r, ri) => new TableRow({
      tableHeader: ri === 0,
      cantSplit: true,
      children: Array.from({ length: n }, (_, c) => new TableCell({
        width: { size: widths[c], type: WidthType.DXA },
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        verticalAlign: VerticalAlign.TOP,
        shading: ri === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E7E6E6' } : undefined,
        children: String(r[c] ?? '').split(/<br\s*\/?>/i).map((part) => new Paragraph({
          spacing: { before: 0, after: 0, line: 240 },
          keepNext: ri === 0,
          children: inline(part, ctx, { size, bold: ri === 0 || undefined }),
        })),
      })),
    })),
  });
}

// ── Front matter ──────────────────────────────────────────────────────────────
/** Pull "**To:** x · **From:** y" style fields from the top of the document. */
function takeFields(blocks: Block[], names: string[]): { fields: Map<string, string>; rest: Block[] } {
  const fields = new Map<string, string>();
  const want = new RegExp(`\\*\\*(${names.join('|')}):\\*\\*\\s*`, 'gi');
  let i = 0;
  for (; i < Math.min(blocks.length, 6); i++) {
    const b = blocks[i];
    if (b.t !== 'p' && b.t !== 'li') break;
    if (!new RegExp(`\\*\\*(${names.join('|')}):\\*\\*`, 'i').test(b.text)) break;
    const parts = b.text.split(want);
    for (let k = 1; k < parts.length; k += 2) {
      const value = parts[k + 1].replace(/\s+·\s*(\*\*[^*]+\*\*)?\s*$/, '').split(/\s+·\s+/)[0].trim();
      fields.set(parts[k].toLowerCase(), value);
      const tail = parts[k + 1].split(/\s+·\s+/).slice(1).join(' ').replace(/\*\*/g, '').trim();
      if (tail && !fields.has('legend')) fields.set('legend', tail);
    }
  }
  return { fields, rest: blocks.slice(i) };
}

function captionTable(rows: [string, string][], ctx: InlineCtx): Table {
  const widths = [1440, ctx.width - 1440];
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  return new Table({
    width: { size: ctx.width, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
    rows: rows.map(([k, v]) => new TableRow({
      children: [
        new TableCell({ width: { size: widths[0], type: WidthType.DXA }, children: [new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: `${k}:`, bold: true, font: FONT, size: BODY })] })] }),
        new TableCell({ width: { size: widths[1], type: WidthType.DXA }, children: [new Paragraph({ spacing: { after: 120 }, children: inline(v, ctx, { bold: k === 'RE' || k === 'SUBJECT' || undefined }) })] }),
      ],
    })),
  });
}

const rule = () => new Paragraph({ border: { bottom: RULE }, spacing: { before: 60, after: 240 }, children: [] });
const longDate = (d: Date) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

// ── The document ──────────────────────────────────────────────────────────────
export async function renderLegalDocx(markdown: string, meta: LegalDocMeta, cites: DocxCitation[] = []): Promise<Buffer> {
  let blocks = parse(markdown || '');
  const widest = Math.max(0, ...blocks.map((b) => (b.t === 'table' ? Math.max(...b.rows.map((r) => r.length)) : 0)));
  const landscape = WIDE_KINDS.has(meta.kind) && widest >= 6;
  const ctx: InlineCtx = { cites: new Map(cites.map((c) => [c.id, c])), notes: {}, seen: new Map(), next: 1, width: landscape ? WIDE_W : CONTENT_W };
  const date = meta.date || new Date();
  const privileged = meta.privileged !== false;
  const isEmail = meta.kind === 'email_draft';
  const isMemo = MEMO_KINDS.has(meta.kind);

  // A leading H1 is the document title; the front matter prints it instead.
  let title = clean(meta.title);
  if (blocks[0]?.t === 'h' && blocks[0].level === 1) { title = clean(blocks[0].text) || title; blocks = blocks.slice(1); }
  // Promote headings so the first heading level used becomes Heading 1.
  const minLevel = Math.min(6, ...blocks.filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h').map((b) => b.level));

  const front: (Paragraph | Table)[] = [];
  if (isEmail) {
    const { fields, rest } = takeFields(blocks, ['To', 'Cc', 'Bcc', 'Subject', 'From']);
    blocks = rest;
    front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 }, children: [new TextRun({ text: 'DRAFT CORRESPONDENCE', bold: true, font: FONT, size: 28, characterSpacing: 40 })] }));
    front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: `Not sent. For ${C.lawyer} review before release.`, italics: true, font: FONT, size: NOTE })] }));
    const rows: [string, string][] = [];
    if (fields.get('from')) rows.push(['FROM', fields.get('from')!]);
    rows.push(['TO', fields.get('to') || '']);
    if (fields.get('cc')) rows.push(['CC', fields.get('cc')!]);
    rows.push(['DATE', longDate(date)]);
    rows.push(['SUBJECT', fields.get('subject') || title]);
    front.push(captionTable(rows, ctx), rule());
  } else if (isMemo) {
    const { fields, rest } = takeFields(blocks, ['To', 'From', 'Cc', 'Date', 'Re', 'Subject']);
    blocks = rest;
    front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: 'MEMORANDUM', bold: true, font: FONT, size: 32, characterSpacing: 60 })] }));
    if (privileged) front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360 }, children: [new TextRun({ text: IN ? 'Privileged and Confidential | Legal Advice | Prepared for the Client' : 'Privileged and Confidential | Attorney-Client Communication | Attorney Work Product', italics: true, font: FONT, size: NOTE })] }));
    const rows: [string, string][] = [
      ['TO', fields.get('to') || meta.partner || `${meta.matterName} ${C.terms.matter} team`],
      ['FROM', fields.get('from') || `Nyaya Setu, prepared for ${C.lawyer} review`],
    ];
    if (fields.get('cc')) rows.push(['CC', fields.get('cc')!]);
    rows.push(['DATE', fields.get('date') && !/^\d{4}-\d{2}-\d{2}$/.test(fields.get('date')!) ? fields.get('date')! : longDate(fields.get('date') ? new Date(`${fields.get('date')}T12:00:00`) : date)]);
    rows.push(['RE', fields.get('re') || fields.get('subject') || `${title}${meta.matterNumber ? ` (${C.terms.matterNo} ${meta.matterNumber})` : ''}`]);
    front.push(captionTable(rows, ctx), rule());
  } else {
    front.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: meta.kindLabel.toUpperCase(), bold: true, font: FONT, size: SMALL, characterSpacing: 40, color: '404040' })] }));
    front.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: title, font: FONT })] }));
    const line = [meta.client, `${meta.matterName}${meta.matterNumber ? ` (${C.terms.matterNo} ${meta.matterNumber})` : ''}`, longDate(date), meta.version ? `Version ${meta.version}` : ''].filter(Boolean).join(' | ');
    front.push(new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: clean(line), font: FONT, size: NOTE, color: '404040' })] }));
    front.push(rule());
  }

  // Contents only for long documents: five or more top-level sections and real length.
  const tops = blocks.filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h' && b.level === minLevel);
  const withToc = !isEmail && tops.length >= 5 && markdown.split(/\s+/).length > 1200;
  if (withToc) {
    const entries = blocks.filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h' && b.level - minLevel < 2)
      .map((b) => ({ title: clean(plain(b.text)), level: b.level - minLevel + 1 }));
    front.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: 'CONTENTS', bold: true, font: FONT, size: BODY, characterSpacing: 40 })] }));
    front.push(new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-2', cachedEntries: entries }));
    front.push(rule());
  }

  const body: (Paragraph | Table)[] = [];
  blocks.forEach((b, bi) => {
    if (b.t === 'h') {
      const lvl = Math.min(3, b.level - minLevel + 1);
      body.push(new Paragraph({ heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][lvl - 1], children: inline(b.text, ctx) }));
    } else if (b.t === 'p') {
      body.push(new Paragraph({ children: inline(b.text, ctx) }));
    } else if (b.t === 'li') {
      body.push(new Paragraph({
        numbering: b.ordered ? { reference: 'legal-decimal', level: b.level, instance: b.list } : { reference: 'legal-bullet', level: b.level },
        spacing: { after: blocks[bi + 1]?.t === 'li' ? 80 : 200 },
        children: inline(b.text, ctx),
      }));
    } else if (b.t === 'quote') {
      body.push(new Paragraph({ indent: { left: 720, right: 720 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'A6A6A6', space: 8 } }, children: inline(b.text, ctx, { italics: true }) }));
    } else if (b.t === 'hr') {
      body.push(rule());
    } else if (b.t === 'code') {
      for (const l of b.lines) body.push(new Paragraph({ spacing: { after: 0, line: 240 }, indent: { left: 360 }, children: [new TextRun({ text: clean(l) || ' ', font: 'Courier New', size: NOTE })] }));
    } else if (b.t === 'table') {
      body.push(table(b.rows, ctx), new Paragraph({ spacing: { after: 120 }, children: [] }));
    }
  });
  if (!body.length) body.push(new Paragraph({ children: [new TextRun({ text: 'No content yet.', italics: true, font: FONT })] }));

  const legend = isEmail
    ? `DRAFT CORRESPONDENCE | NOT SENT`
    : [privileged ? 'PRIVILEGED AND CONFIDENTIAL' : 'CONFIDENTIAL', privileged ? (IN ? 'LEGAL ADVICE' : 'ATTORNEY WORK PRODUCT') : '', meta.final ? '' : 'DRAFT'].filter(Boolean).join(' | ');
  const matterLine = clean(`${meta.matterName}${meta.matterNumber ? ` (No. ${meta.matterNumber})` : ''}`);

  const doc = new Document({
    creator: 'Nyaya Setu',
    lastModifiedBy: 'Nyaya Setu',
    title,
    subject: matterLine,
    description: `${meta.kindLabel} prepared by Nyaya Setu for ${C.lawyer} review.`,
    keywords: [meta.kindLabel, meta.matterNumber || ''].filter(Boolean).join(', '),
    features: { updateFields: withToc },
    footnotes: ctx.notes,
    styles: {
      default: {
        document: { run: { font: FONT, size: BODY }, paragraph: { spacing: { after: 160, line: 276 } } },
        heading1: { run: { font: FONT, size: BODY, bold: true, allCaps: true, color: '000000' }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, keepLines: true, outlineLevel: 0 } },
        heading2: { run: { font: FONT, size: BODY, bold: true, color: '000000' }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, keepLines: true, outlineLevel: 1 } },
        heading3: { run: { font: FONT, size: BODY, bold: true, italics: true, color: '000000' }, paragraph: { spacing: { before: 200, after: 100 }, keepNext: true, keepLines: true, outlineLevel: 2 } },
        title: { run: { font: FONT, size: 32, bold: true, color: '000000' }, paragraph: { spacing: { after: 80 } } },
        hyperlink: { run: { color: '1F3864', underline: {} } },
        footnoteText: { run: { font: FONT, size: NOTE }, paragraph: { spacing: { after: 60, line: 240 } } },
      },
    },
    numbering: {
      config: [
        {
          reference: 'legal-bullet',
          levels: [0, 1, 2].map((level) => ({
            level, format: LevelFormat.BULLET, text: ['•', '◦', '▪'][level], alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } },
          })),
        },
        {
          reference: 'legal-decimal',
          levels: [
            { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } },
            { level: 1, format: LevelFormat.LOWER_LETTER, text: '(%2)', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 360 } } } },
            { level: 2, format: LevelFormat.LOWER_ROMAN, text: '(%3)', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1440, hanging: 360 } } } },
          ],
        },
      ],
    },
    sections: [{
      properties: { page: { size: { width: PAGE_W, height: PAGE_H, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN, header: 720, footer: 720 } } },
      headers: {
        default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: legend, font: FONT, size: 16, bold: true, characterSpacing: 20 })] })] }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'A6A6A6', space: 4 } },
            tabStops: [{ type: TabStopType.RIGHT, position: ctx.width }],
            spacing: { after: 0 },
            children: [
              new TextRun({ text: matterLine, font: FONT, size: 16 }),
              new TextRun({ children: ['\tPage ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], font: FONT, size: 16 }),
            ],
          })],
        }),
      },
      children: [...front, ...body],
    }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
