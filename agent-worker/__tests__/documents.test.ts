import { describe, it, expect } from 'vitest';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { extractTextFromBuffer } from '../src/jobs/documents.js';

const buf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

async function makeDocx(text: string): Promise<ArrayBuffer> {
  const doc = new Document({
    sections: [{ children: [new Paragraph({ children: [new TextRun(text)] })] }],
  });
  const nodeBuf = await Packer.toBuffer(doc);
  return Uint8Array.from(nodeBuf).buffer;
}

describe('extractTextFromBuffer', () => {
  it('decodes plain-text files', async () => {
    const res = await extractTextFromBuffer(buf('hello world'), 'notes.txt', 'text/plain');
    expect(res.status).toBe('success');
    expect(res.text).toBe('hello world');
  });
  it('reports unsupported types', async () => {
    const res = await extractTextFromBuffer(buf('x'), 'img.png', 'image/png');
    expect(res.status).toBe('unsupported');
  });
  it('extracts text from a real .docx via mammoth (by extension)', async () => {
    const docx = await makeDocx('This lease commences on 2026-01-01.');
    const res = await extractTextFromBuffer(docx, 'lease.docx', '');
    expect(res.status).toBe('success');
    expect(res.text).toContain('This lease commences on 2026-01-01.');
  });
  it('extracts a .docx by MIME type when the name lacks an extension', async () => {
    const docx = await makeDocx('Party A agrees to indemnify Party B.');
    const res = await extractTextFromBuffer(
      docx,
      'upload-blob',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(res.status).toBe('success');
    expect(res.text).toContain('indemnify Party B');
  });
});
