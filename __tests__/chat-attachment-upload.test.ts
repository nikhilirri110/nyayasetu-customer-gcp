import { describe, it, expect, vi, beforeEach } from 'vitest';

// The module reaches PocketBase at import time via `@/lib/pocketbase`, so stub it
// before importing. `create` is re-stubbed per test to script upload behaviour.
const create = vi.fn();
const getFullList = vi.fn();

vi.mock('@/lib/pocketbase', () => ({
  default: {
    authStore: { model: { id: 'user123' }, isValid: true },
    collection: () => ({ create, getFullList }),
  },
}));

const {
  validateAttachments,
  uploadChatAttachments,
  filesFromAttachments,
  formatBytes,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
} = await import('@/lib/chat-attachment-upload');

/** A File of an exact byte length, without allocating meaningful content. */
function fileOfSize(name: string, bytes: number): File {
  return new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
}

beforeEach(() => {
  create.mockReset();
  getFullList.mockReset();
  // Default: the "Chat attachments" folder already exists.
  getFullList.mockResolvedValue([{ id: 'folder1' }]);
});

describe('validateAttachments', () => {
  it('accepts a normal file', () => {
    const { accepted, rejected } = validateAttachments([fileOfSize('brief.pdf', 1024)]);
    expect(accepted).toHaveLength(1);
    expect(rejected).toHaveLength(0);
  });

  it('rejects a file over the 50MB limit with a readable reason', () => {
    const { accepted, rejected } = validateAttachments([
      fileOfSize('huge.pdf', MAX_ATTACHMENT_BYTES + 1),
    ]);
    expect(accepted).toHaveLength(0);
    expect(rejected[0].name).toBe('huge.pdf');
    expect(rejected[0].reason).toContain('exceeds');
  });

  it('accepts a file exactly at the limit', () => {
    const { accepted } = validateAttachments([fileOfSize('exact.pdf', MAX_ATTACHMENT_BYTES)]);
    expect(accepted).toHaveLength(1);
  });

  it('rejects empty files', () => {
    const { accepted, rejected } = validateAttachments([fileOfSize('empty.pdf', 0)]);
    expect(accepted).toHaveLength(0);
    expect(rejected[0].reason).toContain('empty');
  });

  it('caps the number of files per message and reports the overflow', () => {
    const files = Array.from({ length: MAX_ATTACHMENTS_PER_MESSAGE + 3 }, (_, i) =>
      fileOfSize(`f${i}.pdf`, 10),
    );
    const { accepted, rejected } = validateAttachments(files);
    expect(accepted).toHaveLength(MAX_ATTACHMENTS_PER_MESSAGE);
    expect(rejected).toHaveLength(3);
    expect(rejected[0].reason).toContain(`${MAX_ATTACHMENTS_PER_MESSAGE}-file limit`);
  });
});

describe('uploadChatAttachments', () => {
  it('returns {id,name} refs — never file bytes', async () => {
    create.mockImplementation(async (form: FormData) => ({
      id: `doc-${form.get('name')}`,
    }));

    const result = await uploadChatAttachments({
      caseId: 'case1',
      files: [fileOfSize('a.pdf', 100), fileOfSize('b.pdf', 100)],
    });

    expect(result.attached).toEqual([
      { id: 'doc-a.pdf', name: 'a.pdf' },
      { id: 'doc-b.pdf', name: 'b.pdf' },
    ]);
    expect(result.failed).toHaveLength(0);
    // The whole point: the caller gets references, so nothing here carries bytes.
    expect(JSON.stringify(result).length).toBeLessThan(200);
  });

  it('preserves input order even when uploads finish out of order', async () => {
    // First file resolves last — order must still follow the drop order.
    create.mockImplementation(async (form: FormData) => {
      const name = form.get('name') as string;
      await new Promise((r) => setTimeout(r, name === 'first.pdf' ? 30 : 1));
      return { id: `doc-${name}` };
    });

    const result = await uploadChatAttachments({
      caseId: 'case1',
      files: [fileOfSize('first.pdf', 10), fileOfSize('second.pdf', 10), fileOfSize('third.pdf', 10)],
    });

    expect(result.attached.map((a) => a.name)).toEqual(['first.pdf', 'second.pdf', 'third.pdf']);
  });

  it('keeps the successful uploads when one file fails', async () => {
    create.mockImplementation(async (form: FormData) => {
      const name = form.get('name') as string;
      if (name === 'bad.pdf') throw new Error('boom');
      return { id: `doc-${name}` };
    });

    const result = await uploadChatAttachments({
      caseId: 'case1',
      files: [fileOfSize('good.pdf', 10), fileOfSize('bad.pdf', 10)],
    });

    expect(result.attached).toEqual([{ id: 'doc-good.pdf', name: 'good.pdf' }]);
    expect(result.failed).toEqual([{ name: 'bad.pdf', reason: 'boom' }]);
  });

  it('sends the documents field shape the vault expects', async () => {
    let captured: FormData | null = null;
    create.mockImplementation(async (form: FormData) => {
      captured = form;
      return { id: 'doc1' };
    });

    await uploadChatAttachments({ caseId: 'case42', files: [fileOfSize('x.pdf', 77)] });

    expect(captured!.get('name')).toBe('x.pdf');
    expect(captured!.get('caseId')).toBe('case42');
    expect(captured!.get('uploadedBy')).toBe('user123');
    expect(captured!.get('fileSize')).toBe('77');
    expect(captured!.get('parent')).toBe('folder1');
    expect(captured!.get('file')).toBeInstanceOf(File);
  });

  it('reports progress for every file', async () => {
    create.mockResolvedValue({ id: 'doc1' });
    const seen: number[] = [];

    await uploadChatAttachments({
      caseId: 'case1',
      files: [fileOfSize('a.pdf', 10), fileOfSize('b.pdf', 10), fileOfSize('c.pdf', 10)],
      onProgress: (p) => seen.push(p.done),
    });

    expect(seen.sort()).toEqual([1, 2, 3]);
  });

  it('falls back to the case root when the folder cannot be created', async () => {
    getFullList.mockRejectedValue(new Error('no access'));
    let captured: FormData | null = null;
    create.mockImplementation(async (form: FormData) => {
      // First create() is the folder attempt — fail it; second is the file.
      if (form.get('fileType') === 'folder') throw new Error('cannot create folder');
      captured = form;
      return { id: 'doc1' };
    });

    // A case id no other test has used: the folder lookup is cached per case for
    // the page's lifetime, so reusing one would hit the cached folder instead.
    const result = await uploadChatAttachments({
      caseId: 'case-no-folder',
      files: [fileOfSize('a.pdf', 10)],
    });

    expect(result.attached).toHaveLength(1);
    expect(captured!.get('parent')).toBe('');
  });

  it('does nothing for an empty file list', async () => {
    const result = await uploadChatAttachments({ caseId: 'case1', files: [] });
    expect(result).toEqual({ attached: [], failed: [] });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('filesFromAttachments', () => {
  it('recovers Files from data: URLs without needing the original File object', async () => {
    const { files, unreadable } = await filesFromAttachments([
      { url: 'data:text/plain;base64,aGVsbG8=', filename: 'hello.txt', mediaType: 'text/plain' },
    ]);

    expect(unreadable).toHaveLength(0);
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('hello.txt');
    expect(await files[0].text()).toBe('hello');
  });

  it('reports attachments whose url is missing rather than dropping them silently', async () => {
    const { files, unreadable } = await filesFromAttachments([{ filename: 'ghost.pdf' }]);
    expect(files).toHaveLength(0);
    expect(unreadable).toEqual(['ghost.pdf']);
  });
});

describe('formatBytes', () => {
  it('formats sizes the way the rejection messages read', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(50 * 1024 * 1024)).toBe('50 MB');
  });
});
