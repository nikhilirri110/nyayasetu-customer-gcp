import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TiptapTransformer } from '@hocuspocus/transformer';

const mocks = vi.hoisted(() => ({
  authRefresh: vi.fn(),
  caseGetOne: vi.fn(),
  docGetOne: vi.fn(),
}));

vi.mock('../src/pocketbase.js', () => ({
  pbForUser: () => ({
    collection: (name: string) => {
      if (name === 'users') return { authRefresh: mocks.authRefresh };
      if (name === 'cases') return { getOne: mocks.caseGetOne };
      throw new Error(`unexpected user collection ${name}`);
    },
  }),
  getAdmin: async () => ({
    collection: (name: string) => {
      if (name === 'editor_docs') return { getOne: mocks.docGetOne };
      throw new Error(`unexpected admin collection ${name}`);
    },
  }),
}));

import { authorize } from '../src/collab.js';
import { getCollabExtensions } from '../src/collab-extensions.js';

describe('authorize', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authRefresh.mockResolvedValue({ record: { id: 'user1', name: 'User One' } });
    mocks.docGetOne.mockResolvedValue({ id: 'doc1', userId: 'owner1', caseId: 'case1' });
  });

  it('rejects a missing token', async () => {
    await expect(authorize('', 'doc1')).rejects.toThrow('missing token');
  });

  it('rejects an invalid token', async () => {
    mocks.authRefresh.mockRejectedValue(new Error('unauthorized'));
    await expect(authorize('bad', 'doc1')).rejects.toThrow('unauthorized');
  });

  it('grants read-write to the doc owner without a case lookup', async () => {
    mocks.docGetOne.mockResolvedValue({ id: 'doc1', userId: 'user1', caseId: 'case1' });
    const ctx = await authorize('tok', 'doc1');
    expect(ctx).toEqual({ userId: 'user1', readOnly: false });
    expect(mocks.caseGetOne).not.toHaveBeenCalled();
  });

  it('grants read-write to the case owner and admin collaborators', async () => {
    mocks.caseGetOne.mockResolvedValue({ id: 'case1', lawyerId: 'user1', access: {} });
    expect((await authorize('tok', 'doc1')).readOnly).toBe(false);

    mocks.caseGetOne.mockResolvedValue({ id: 'case1', lawyerId: 'someone', access: { user1: 'admin' } });
    expect((await authorize('tok', 'doc1')).readOnly).toBe(false);
  });

  it('grants read-only to view/approver collaborators', async () => {
    mocks.caseGetOne.mockResolvedValue({ id: 'case1', lawyerId: 'someone', access: { user1: 'view' } });
    expect((await authorize('tok', 'doc1')).readOnly).toBe(true);

    mocks.caseGetOne.mockResolvedValue({ id: 'case1', lawyerId: 'someone', access: { user1: 'approver' } });
    expect((await authorize('tok', 'doc1')).readOnly).toBe(true);
  });

  it('rejects users with no access to the case (case read fails)', async () => {
    mocks.caseGetOne.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    await expect(authorize('tok', 'doc1')).rejects.toThrow('not found');
  });
});

describe('schema round-trip (transformer ↔ collab extensions)', () => {
  it('preserves rich content through Y.Doc seed + derive', () => {
    const extensions = getCollabExtensions();
    const json = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2, textAlign: null }, content: [{ type: 'text', text: 'Title' }] },
        {
          type: 'paragraph',
          attrs: { textAlign: null },
          content: [
            { type: 'text', text: 'plain ' },
            { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' hi', marks: [{ type: 'highlight', attrs: { color: '#FFF176' } }] },
          ],
        },
      ],
    };
    const ydoc = TiptapTransformer.toYdoc(json, 'default', extensions);
    const roundTripped = TiptapTransformer.fromYdoc(ydoc, 'default');
    const text = JSON.stringify(roundTripped);
    expect(text).toContain('Title');
    expect(text).toContain('bold');
    expect(text).toContain('highlight');
  });
});
