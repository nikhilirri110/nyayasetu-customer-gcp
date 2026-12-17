import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { safeFileName, uniqueFileName, stageDocument } from '../src/lib/vault-files.js';

describe('safeFileName', () => {
  it('keeps a readable name and its extension', () => {
    expect(safeFileName('Demand Letter.pdf')).toBe('Demand-Letter.pdf');
  });

  it('strips path separators so a name cannot escape the target directory', () => {
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFileName('/absolute/path.docx')).toBe('absolute-path.docx');
  });

  it('survives a name with no usable characters', () => {
    expect(safeFileName('???')).toBe('document');
    expect(safeFileName('???.pdf')).toBe('document.pdf');
  });

  it('bounds a pathologically long name while keeping the extension', () => {
    const out = safeFileName('a'.repeat(500) + '.pdf');
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith('.pdf')).toBe(true);
  });
});

describe('uniqueFileName', () => {
  it('returns the name unchanged when free', () => {
    expect(uniqueFileName('a.pdf', new Set())).toBe('a.pdf');
  });

  it('suffixes a collision before the extension', () => {
    expect(uniqueFileName('a.pdf', new Set(['a.pdf']))).toBe('a-2.pdf');
  });

  it('keeps counting past the first collision', () => {
    expect(uniqueFileName('a.pdf', new Set(['a.pdf', 'a-2.pdf']))).toBe('a-3.pdf');
  });
});

const pbStub = () => ({ files: { getToken: async () => 'tok' } }) as any;

let dir: string;
let originalFetch: typeof globalThis.fetch;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vault-files-'));
  originalFetch = globalThis.fetch;
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  await rm(dir, { recursive: true, force: true });
});

describe('stageDocument', () => {
  it('streams a document to disk and returns its workspace-relative path', async () => {
    globalThis.fetch = (async () =>
      new Response(new TextEncoder().encode('hello bytes'), { status: 200 })) as any;

    const taken = new Set<string>();
    const res = await stageDocument(
      pbStub(),
      { id: 'd1', name: 'Notes.txt', file: 'notes_abc.txt' },
      { dir, taken, remainingBytes: 1000 },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.path).toBe('case/files/Notes.txt');
    expect(await readFile(join(dir, 'Notes.txt'), 'utf-8')).toBe('hello bytes');
    expect(taken.has('Notes.txt')).toBe(true);
  });

  it('refuses a document with no file blob', async () => {
    const res = await stageDocument(
      pbStub(),
      { id: 'd1', name: 'Folder', file: '' },
      { dir, taken: new Set(), remainingBytes: 1000 },
    );
    expect(res.ok).toBe(false);
  });

  it('refuses when the byte budget is exhausted', async () => {
    const res = await stageDocument(
      pbStub(),
      { id: 'd1', name: 'a.txt', file: 'a.txt' },
      { dir, taken: new Set(), remainingBytes: 0 },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toMatch(/budget/i);
  });

  it('aborts and removes a partial file that exceeds the remaining budget', async () => {
    globalThis.fetch = (async () =>
      new Response(new TextEncoder().encode('x'.repeat(100)), { status: 200 })) as any;

    const res = await stageDocument(
      pbStub(),
      { id: 'd1', name: 'big.txt', file: 'big.txt' },
      { dir, taken: new Set(), remainingBytes: 10 },
    );

    expect(res.ok).toBe(false);
    await expect(readFile(join(dir, 'big.txt'), 'utf-8')).rejects.toThrow();
  });
});
