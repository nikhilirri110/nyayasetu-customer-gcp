// (server-only) Plain drafted text → a clean Word document.
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx';

const FONT = 'Calibri';

function runs(line: string) {
  const out: TextRun[] = [];
  const re = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(new TextRun({ text: line.slice(last, m.index), font: FONT }));
    out.push(new TextRun({ text: m[1], bold: true, font: FONT }));
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(new TextRun({ text: line.slice(last), font: FONT }));
  return out;
}

export async function textToDocx(title: string, text: string): Promise<Buffer> {
  const paras: Paragraph[] = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: title, font: FONT })] })];
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const level = h[1].length === 1 ? HeadingLevel.HEADING_1 : h[1].length === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
      paras.push(new Paragraph({ heading: level, children: [new TextRun({ text: h[2], font: FONT })] }));
    } else if (/^\s*[-*]\s+/.test(line)) {
      paras.push(new Paragraph({ bullet: { level: 0 }, children: runs(line.replace(/^\s*[-*]\s+/, '')), spacing: { after: 80 } }));
    } else {
      paras.push(new Paragraph({ children: runs(line), spacing: { after: 160 } }));
    }
  }
  const doc = new Document({ styles: { default: { document: { run: { font: FONT, size: 22 } } } }, sections: [{ children: paras }] });
  return Packer.toBuffer(doc);
}
