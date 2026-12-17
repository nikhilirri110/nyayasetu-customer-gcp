import { describe, it, expect } from 'vitest';
import { expandAttachmentRefs } from '../src/lib/message-attachments.js';

function makePb(rows: any[]) {
  return {
    collection: () => ({
      getOne: async (id: string) => {
        const row = rows.find((r) => r.id === id);
        if (!row) throw new Error('404');
        return { ...row };
      },
      getFullList: async () => rows.map((r) => ({ ...r })),
    }),
  } as any;
}

const folder = (id: string, name: string, parent = '') => ({
  id,
  name,
  parent,
  caseId: 'case1',
  fileType: 'folder',
});
const file = (id: string, name: string, parent = '') => ({
  id,
  name,
  parent,
  caseId: 'case1',
  fileType: 'application/pdf',
});

describe('expandAttachmentRefs', () => {
  it('passes plain file refs through unchanged', async () => {
    const pb = makePb([file('d1', 'a.pdf')]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'd1' }]);
    expect(out.map((r) => r.id)).toEqual(['d1']);
  });

  it('expands a folder ref to the files inside it', async () => {
    const pb = makePb([folder('f1', 'Discovery'), file('d1', 'a.pdf', 'f1'), file('d2', 'b.pdf', 'f1')]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'f1' }]);
    expect(out.map((r) => r.id).sort()).toEqual(['d1', 'd2']);
  });

  it('expands nested folders recursively', async () => {
    const pb = makePb([
      folder('f1', 'Discovery'),
      folder('f2', 'Depositions', 'f1'),
      file('d1', 'a.pdf', 'f2'),
    ]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'f1' }]);
    expect(out.map((r) => r.id)).toEqual(['d1']);
  });

  it('deduplicates a file that is also reachable through an attached folder', async () => {
    const pb = makePb([folder('f1', 'Discovery'), file('d1', 'a.pdf', 'f1')]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'f1' }, { id: 'd1' }]);
    expect(out.map((r) => r.id)).toEqual(['d1']);
  });

  it('yields nothing for an empty folder', async () => {
    const pb = makePb([folder('f1', 'Empty')]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'f1' }]);
    expect(out).toEqual([]);
  });

  it('keeps a reference whose record cannot be read, so it is reported not dropped', async () => {
    const pb = makePb([]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'gone', name: 'gone.pdf' }]);
    expect(out).toEqual([{ id: 'gone', name: 'gone.pdf' }]);
  });

  it('does not walk a cyclic parent chain forever', async () => {
    // Bad data: two folders that are each other's parent.
    const pb = makePb([folder('f1', 'A', 'f2'), folder('f2', 'B', 'f1'), file('d1', 'a.pdf', 'f1')]);
    const out = await expandAttachmentRefs(pb, 'case1', [{ id: 'f1' }]);
    expect(out.map((r) => r.id)).toEqual(['d1']);
  });
});
