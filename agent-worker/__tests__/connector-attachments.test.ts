import { describe, expect, it, vi, afterEach } from 'vitest';
import { resolveEmailAttachments, resolveVaultDocumentBytes } from '../src/connectors/attachments.js';

function fakePb(docs: Record<string, any>) {
  return {
    files: { async getToken() { return 'tok'; } },
    collection(name: string) {
      if (name !== 'documents') throw new Error(`unexpected collection ${name}`);
      return {
        async getOne(id: string) {
          const doc = docs[id];
          if (!doc) throw new Error('not found');
          return doc;
        },
      };
    },
  } as any;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('resolveEmailAttachments', () => {
  it('returns an empty array when no refs are given', async () => {
    const pb = fakePb({});
    expect(await resolveEmailAttachments(pb, undefined)).toEqual([]);
    expect(await resolveEmailAttachments(pb, [])).toEqual([]);
  });

  it('downloads and base64-encodes a vault document by id', async () => {
    const pb = fakePb({
      doc1: { id: 'doc1', name: 'Motion.docx', fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', file: 'motion.docx' },
    });
    const bytes = Buffer.from('hello world');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes, { status: 200 }));

    const resolved = await resolveEmailAttachments(pb, [{ documentId: 'doc1' }]);
    expect(resolved).toHaveLength(1);
    expect(resolved[0].filename).toBe('Motion.docx');
    expect(resolved[0].mimeType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(Buffer.from(resolved[0].contentBase64, 'base64').toString()).toBe('hello world');
  });

  it('prefers an explicit filename override', async () => {
    const pb = fakePb({ doc1: { id: 'doc1', name: 'Motion.docx', fileType: 'text/plain', file: 'motion.docx' } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(Buffer.from('x'), { status: 200 }));
    const resolved = await resolveEmailAttachments(pb, [{ documentId: 'doc1', filename: 'Renamed.txt' }]);
    expect(resolved[0].filename).toBe('Renamed.txt');
  });

  it('rejects attaching a folder', async () => {
    const pb = fakePb({ f1: { id: 'f1', name: 'Pleadings', fileType: 'folder' } });
    await expect(resolveEmailAttachments(pb, [{ documentId: 'f1' }])).rejects.toThrow('folder');
  });

  it('rejects an unknown document id', async () => {
    const pb = fakePb({});
    await expect(resolveEmailAttachments(pb, [{ documentId: 'missing' }])).rejects.toThrow('not found or is not accessible');
  });

  it('rejects a single attachment over the per-file limit', async () => {
    const pb = fakePb({ doc1: { id: 'doc1', name: 'Big.pdf', fileType: 'application/pdf', file: 'big.pdf' } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(Buffer.alloc(4 * 1024 * 1024), { status: 200 }));
    await expect(resolveEmailAttachments(pb, [{ documentId: 'doc1' }])).rejects.toThrow(/attachment limit/);
  });

  it('rejects when the combined attachment size exceeds the total cap', async () => {
    const pb = fakePb({
      doc1: { id: 'doc1', name: 'A.pdf', fileType: 'application/pdf', file: 'a.pdf' },
      doc2: { id: 'doc2', name: 'B.pdf', fileType: 'application/pdf', file: 'b.pdf' },
      doc3: { id: 'doc3', name: 'C.pdf', fileType: 'application/pdf', file: 'c.pdf' },
      doc4: { id: 'doc4', name: 'D.pdf', fileType: 'application/pdf', file: 'd.pdf' },
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(Buffer.alloc(2.9 * 1024 * 1024), { status: 200 }));
    await expect(
      resolveEmailAttachments(pb, [{ documentId: 'doc1' }, { documentId: 'doc2' }, { documentId: 'doc3' }, { documentId: 'doc4' }]),
    ).rejects.toThrow(/email size limit/);
  });

  it('surfaces a clear error when the file download fails', async () => {
    const pb = fakePb({ doc1: { id: 'doc1', name: 'Motion.docx', fileType: 'text/plain', file: 'motion.docx' } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    await expect(resolveEmailAttachments(pb, [{ documentId: 'doc1' }])).rejects.toThrow('Could not download');
  });
});

describe('resolveVaultDocumentBytes', () => {
  it('downloads vault bytes without applying email attachment limits', async () => {
    const pb = fakePb({ doc1: { id: 'doc1', name: 'Large.pdf', fileType: 'application/pdf', file: 'large.pdf' } });
    const bytes = Buffer.alloc(4 * 1024 * 1024, 1);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes, { status: 200 }));
    const resolved = await resolveVaultDocumentBytes(pb, 'doc1');
    expect(resolved.filename).toBe('large.pdf');
    expect(resolved.fileType).toBe('application/pdf');
    expect(resolved.bytes).toHaveLength(bytes.length);
    expect(resolved.contentBase64).toBe(bytes.toString('base64'));
  });

  it('rejects records without an attached file', async () => {
    const pb = fakePb({ doc1: { id: 'doc1', name: 'NoFile.pdf', fileType: 'application/pdf' } });
    await expect(resolveVaultDocumentBytes(pb, 'doc1')).rejects.toThrow('no file attached');
  });

  it('rejects failed downloads', async () => {
    const pb = fakePb({ doc1: { id: 'doc1', name: 'Missing.pdf', fileType: 'application/pdf', file: 'missing.pdf' } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    await expect(resolveVaultDocumentBytes(pb, 'doc1')).rejects.toThrow('Could not download');
  });
});
