import { describe, it, expect, vi, beforeEach } from 'vitest';

// The module reaches PocketBase at import time via `@/lib/pocketbase`, so stub it
// before importing. `getList` is re-stubbed per test to script the document lookup.
const getList = vi.fn();

vi.mock('@/lib/pocketbase', () => ({
  default: {
    authStore: { model: { id: 'user123' }, isValid: true },
    collection: () => ({ getList }),
  },
}));

const { buildAttachmentFileParts, filePartsToAttachedDocs } = await import(
  '@/lib/chat-attachment-parts'
);

beforeEach(() => {
  getList.mockReset();
  getList.mockResolvedValue({ items: [] });
});

describe('buildAttachmentFileParts', () => {
  it('returns nothing for no attachments, without hitting PocketBase', async () => {
    const parts = await buildAttachmentFileParts([]);
    expect(parts).toEqual([]);
    expect(getList).not.toHaveBeenCalled();
  });

  it('builds a file part carrying the vault document id', async () => {
    getList.mockResolvedValue({
      items: [{ id: 'd1', file: 'brief_abc.pdf', fileType: 'application/pdf' }],
    });
    const parts = await buildAttachmentFileParts([{ id: 'd1', name: 'brief.pdf' }]);
    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe('file');
    expect(parts[0].docId).toBe('d1');
    expect(parts[0].filename).toBe('brief.pdf');
    expect(parts[0].mediaType).toBe('application/pdf');
    // A resolvable vault URL so the chip can be previewed.
    expect(parts[0].url).toContain('/api/files/documents/d1/brief_abc.pdf');
  });

  it('keeps a folder attachment as a chip even though it has no file bytes', async () => {
    getList.mockResolvedValue({ items: [{ id: 'f1', file: '', fileType: 'folder' }] });
    const parts = await buildAttachmentFileParts([
      { id: 'f1', name: 'Discovery', fileType: 'folder' },
    ]);
    expect(parts).toHaveLength(1);
    expect(parts[0].docId).toBe('f1');
    expect(parts[0].filename).toBe('Discovery');
    expect(parts[0].url).toBe('');
  });

  it('still produces a chip when the document record cannot be read', async () => {
    getList.mockRejectedValue(new Error('403'));
    const parts = await buildAttachmentFileParts([{ id: 'd1', name: 'brief.pdf' }]);
    expect(parts).toHaveLength(1);
    expect(parts[0].docId).toBe('d1');
    expect(parts[0].filename).toBe('brief.pdf');
    expect(parts[0].url).toBe('');
  });

  it('preserves the order the user attached files in', async () => {
    getList.mockResolvedValue({
      items: [
        { id: 'd2', file: 'b.pdf', fileType: 'application/pdf' },
        { id: 'd1', file: 'a.pdf', fileType: 'application/pdf' },
      ],
    });
    const parts = await buildAttachmentFileParts([
      { id: 'd1', name: 'a.pdf' },
      { id: 'd2', name: 'b.pdf' },
    ]);
    expect(parts.map((p) => p.docId)).toEqual(['d1', 'd2']);
  });

  it('chunks the lookup so a large attachment set stays under the filter limit', async () => {
    // PocketBase rejects filters over 3501 chars; an `id="..."` clause is ~25,
    // so one flat request would lose every preview past ~140 attachments.
    const docs = Array.from({ length: 130 }, (_, i) => ({
      id: `doc${String(i).padStart(12, '0')}`,
      name: `f${i}.pdf`,
    }));
    getList.mockImplementation(async (_page: number, _perPage: number, opts: { filter: string }) => ({
      items: [...opts.filter.matchAll(/id="([^"]+)"/g)].map((m) => ({
        id: m[1], file: `${m[1]}.pdf`, fileType: 'application/pdf',
      })),
    }));

    const parts = await buildAttachmentFileParts(docs);

    expect(getList).toHaveBeenCalledTimes(3);
    for (const call of getList.mock.calls) {
      expect(call[2].filter.length).toBeLessThanOrEqual(3500);
    }
    // Chunking must not drop attachments or reorder them.
    expect(parts).toHaveLength(130);
    expect(parts.map((p) => p.docId)).toEqual(docs.map((d) => d.id));
    expect(parts.every((p) => p.url.length > 0)).toBe(true);
  });
});

describe('filePartsToAttachedDocs', () => {
  it('recovers the vault references from a persisted message', () => {
    const docs = filePartsToAttachedDocs([
      { type: 'text', text: 'look at these' },
      { type: 'file', url: 'u1', filename: 'a.pdf', mediaType: 'application/pdf', docId: 'd1' },
      { type: 'file', url: '', filename: 'Discovery', mediaType: 'folder', docId: 'f1' },
    ]);
    expect(docs).toEqual([
      { id: 'd1', name: 'a.pdf' },
      { id: 'f1', name: 'Discovery', fileType: 'folder' },
    ]);
  });

  it('ignores file parts with no vault id — they cannot be re-sent', () => {
    const docs = filePartsToAttachedDocs([
      { type: 'file', url: 'blob:x', filename: 'stray.pdf', mediaType: 'application/pdf' },
    ]);
    expect(docs).toEqual([]);
  });

  it('returns nothing for a message with no parts', () => {
    expect(filePartsToAttachedDocs(undefined)).toEqual([]);
    expect(filePartsToAttachedDocs([])).toEqual([]);
  });
});
