// Markdown (Nyaya Setu's house format) → Word .docx with footnoted, verified citations.
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, FootnoteReferenceRun, AlignmentType, Table, TableRow, TableCell,
  WidthType, BorderStyle, Header, Footer, PageNumber, ShadingType,
} from 'docx';
import { COUNTRY } from './country.js';

export interface CitationInfo { id: string; label: string; quote: string; verified: boolean }

// Matches the app's export builder (lib/os/legal-docx.ts): Times New Roman 12pt on US Letter
// (A4 on the India site, COUNTRY_CODE=IN).
const FONT = 'Times New Roman';

function runs(text: string, cites: Map<string, CitationInfo>, fn: Map<string, number>, notes: Record<number, any>, opts: { bold?: boolean } = {}): (TextRun | FootnoteReferenceRun)[] {
  const out: (TextRun | FootnoteReferenceRun)[] = [];
  const re = /(\*\*[^*]+\*\*|_[^_]+_|\[\[E:[a-z0-9]+\]\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), bold: opts.bold, font: FONT }));
    const tok = m[0];
    if (tok.startsWith('**')) out.push(new TextRun({ text: tok.slice(2, -2), bold: true, font: FONT }));
    else if (tok.startsWith('_')) out.push(new TextRun({ text: tok.slice(1, -1), italics: true, font: FONT }));
    else {
      const id = tok.slice(4, -2);
      const c = cites.get(id);
      if (c) {
        let n = fn.get(id);
        if (!n) {
          n = fn.size + 1;
          fn.set(id, n);
          notes[n] = { children: [new Paragraph({ children: [new TextRun({ text: `${c.label}: “${c.quote.trim().slice(0, 400).replace(/—/g, ', ')}”${c.verified ? ' [verified against source]' : ''}`, size: 16, font: FONT })] })] };
        }
        out.push(new FootnoteReferenceRun(n));
      }
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), bold: opts.bold, font: FONT }));
  return out;
}

export async function markdownToDocx(md: string, meta: { title: string; matter: string; cites: CitationInfo[] }): Promise<Buffer> {
  const cites = new Map(meta.cites.map((c) => [c.id, c]));
  const fn = new Map<string, number>();
  const notes: Record<number, any> = {};
  const children: (Paragraph | Table)[] = [];
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      i--;
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: rows.map((r, ri) => new TableRow({
          tableHeader: ri === 0,
          children: r.map((c) => new TableCell({
            shading: ri === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'EDEDE8' } : undefined,
            borders: { top: { style: BorderStyle.SINGLE, size: 2, color: 'D0D0C8' }, bottom: { style: BorderStyle.SINGLE, size: 2, color: 'D0D0C8' }, left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } },
            children: [new Paragraph({ children: runs(c, cites, fn, notes, { bold: ri === 0 }) as any })],
          })),
        })),
      }));
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const level = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][h[1].length - 1];
      children.push(new Paragraph({ heading: level, spacing: { before: 240, after: 120 }, children: runs(h[2], cites, fn, notes) as any }));
      continue;
    }
    const b = line.match(/^\s*[-*]\s+(.*)$/);
    if (b) { children.push(new Paragraph({ bullet: { level: line.startsWith('  ') ? 1 : 0 }, spacing: { after: 80 }, children: runs(b[1], cites, fn, notes) as any })); continue; }
    const n = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (n) { children.push(new Paragraph({ spacing: { after: 80 }, indent: { left: 360, hanging: 360 }, children: [new TextRun({ text: `${n[1]}.\t`, font: FONT }), ...(runs(n[2], cites, fn, notes) as any)] })); continue; }
    children.push(new Paragraph({ spacing: { after: 140 }, alignment: AlignmentType.JUSTIFIED, children: runs(line, cites, fn, notes) as any }));
  }

  const doc = new Document({
    creator: 'Nyaya Setu, Nyaya Setu',
    title: meta.title,
    styles: { default: { document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 276 } } } } },
    footnotes: notes,
    sections: [{
      properties: { page: { size: COUNTRY.pageSize === 'a4' ? { width: 11906, height: 16838 } : { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: COUNTRY.docxHeader, size: 16, color: '8A1C1C', bold: true, font: FONT })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${meta.matter} | Prepared by Nyaya Setu for ${COUNTRY.lawyer} review | Page `, size: 16, font: FONT }), new TextRun({ children: [PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, font: FONT })] })] }) },
      children,
    }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
