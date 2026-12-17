import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { materializeCaseCorpus, describeCaseCorpus, textFileName } from '../src/lib/case-workspace.js';

function makePb(docs: any[], cachedRows: any[] = []) {
  return {
    collection: (name: string) => ({
      getFullList: async (opts: any) => {
        if (name === 'documents') return docs;
        // document_text batch lookup: honour the id filter so tests can model a
        // partially-warm cache.
        const ids = [...String(opts?.filter ?? '').matchAll(/docId = "([^"]+)"/g)].map((m) => m[1]);
        return cachedRows.filter((r) => ids.includes(r.docId));
      },
    }),
  } as any;
}

let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'case-ws-'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe('textFileName', () => {
  it('produces an ordered, readable, filesystem-safe name', () => {
    expect(textFileName(0, 'Demand Letter.pdf')).toBe('0001-demand-letter.txt');
    expect(textFileName(11, 'Client Interview (2025).docx')).toBe('0012-client-interview-2025.txt');
  });

  it('sorts lexically in document order', () => {
    const names = [textFileName(0, 'a'), textFileName(9, 'b'), textFileName(10, 'c')];
    expect([...names].sort()).toEqual(names);
  });

  it('survives a name with no usable characters', () => {
    expect(textFileName(0, '???.pdf')).toBe('0001-document.txt');
  });
});

describe('materializeCaseCorpus', () => {
  it('writes one text file per cached document plus a manifest', async () => {
    const pb = makePb(
      [
        { id: 'd1', name: 'Demand Letter.pdf', fileType: 'application/pdf', fileSize: 2048, category: 'Correspondence' },
        { id: 'd2', name: 'Contract.pdf', fileType: 'application/pdf', fileSize: 4096 },
      ],
      [
        { docId: 'd1', text: 'the demand letter body', status: 'ok' },
        { docId: 'd2', text: 'the contract body', status: 'ok' },
      ],
    );

    const result = await materializeCaseCorpus({ pb, caseId: 'c1', cwd });

    expect(result).toMatchObject({ documents: 2, withText: 2, truncated: false });
    // Numbering follows the order PocketBase returns (it sorts by name server-side;
    // this mock returns the list as given, so indices track the input order).
    const files = (await readdir(join(cwd, 'case'))).sort();
    expect(files).toEqual(['0001-demand-letter.txt', '0002-contract.txt', 'manifest.json'].sort());

    const manifest = JSON.parse(await readFile(join(cwd, 'case', 'manifest.json'), 'utf-8'));
    expect(manifest.caseId).toBe('c1');
    expect(manifest.files).toHaveLength(2);
    expect(manifest.files.every((f: any) => f.hasText)).toBe(true);
  });

  it('excludes folders from the corpus', async () => {
    const pb = makePb(
      [
        { id: 'f1', name: 'Pleadings', fileType: 'folder' },
        { id: 'd1', name: 'Motion.pdf', fileType: 'application/pdf' },
      ],
      [{ docId: 'd1', text: 'motion body', status: 'ok' }],
    );

    const result = await materializeCaseCorpus({ pb, caseId: 'c1', cwd });
    expect(result.documents).toBe(1);
  });

  it('still lists documents with no cached text, explaining why', async () => {
    const pb = makePb(
      [
        { id: 'd1', name: 'Readable.pdf' },
        { id: 'd2', name: 'Never read.pdf' },
        { id: 'd3', name: 'Bad scan.pdf' },
      ],
      [
        { docId: 'd1', text: 'body', status: 'ok' },
        { docId: 'd3', text: '', status: 'failed', note: 'not machine-readable' },
      ],
    );

    const result = await materializeCaseCorpus({ pb, caseId: 'c1', cwd });
    expect(result).toMatchObject({ documents: 3, withText: 1 });

    const manifest = JSON.parse(await readFile(join(cwd, 'case', 'manifest.json'), 'utf-8'));
    const byName = Object.fromEntries(manifest.files.map((f: any) => [f.name, f]));

    expect(byName['Readable.pdf'].textPath).toBe('case/0001-readable.txt');
    expect(byName['Never read.pdf'].hasText).toBe(false);
    expect(byName['Never read.pdf'].note).toMatch(/not extracted yet/);
    expect(byName['Bad scan.pdf'].note).toBe('not machine-readable');
  });

  it('writes the document text verbatim so grep matches the real content', async () => {
    const pb = makePb(
      [{ id: 'd1', name: 'Contract.pdf' }],
      [{ docId: 'd1', text: 'Defendant breached on March 3, 2025.', status: 'ok' }],
    );

    await materializeCaseCorpus({ pb, caseId: 'c1', cwd });
    const body = await readFile(join(cwd, 'case', '0001-contract.txt'), 'utf-8');
    expect(body).toBe('Defendant breached on March 3, 2025.');
  });

  it('truncates an oversized document and says so in the manifest', async () => {
    const huge = 'x'.repeat(500_000);
    const pb = makePb([{ id: 'd1', name: 'Huge.pdf' }], [{ docId: 'd1', text: huge, status: 'ok' }]);

    await materializeCaseCorpus({ pb, caseId: 'c1', cwd });

    const body = await readFile(join(cwd, 'case', '0001-huge.txt'), 'utf-8');
    expect(body.length).toBe(400_000);
    const manifest = JSON.parse(await readFile(join(cwd, 'case', 'manifest.json'), 'utf-8'));
    expect(manifest.files[0].note).toMatch(/truncated/);
  });

  it('caps the number of indexed documents and reports the total', async () => {
    const docs = Array.from({ length: 520 }, (_, i) => ({ id: `d${i}`, name: `Doc ${i}.pdf` }));
    const pb = makePb(docs, []);

    const result = await materializeCaseCorpus({ pb, caseId: 'c1', cwd });

    expect(result.documents).toBe(500);
    expect(result.truncated).toBe(true);
    const manifest = JSON.parse(await readFile(join(cwd, 'case', 'manifest.json'), 'utf-8'));
    expect(manifest.totalInCase).toBe(520);
  });

  it('returns an empty result for a case with no documents, writing nothing', async () => {
    const pb = makePb([], []);
    const result = await materializeCaseCorpus({ pb, caseId: 'c1', cwd });

    expect(result).toEqual({ documents: 0, withText: 0, textBytes: 0, truncated: false });
    await expect(readdir(join(cwd, 'case'))).rejects.toThrow();
  });

  it('degrades to an empty corpus when the case cannot be listed', async () => {
    const pb = {
      collection: () => ({
        getFullList: async () => {
          throw new Error('forbidden');
        },
      }),
    } as any;

    const result = await materializeCaseCorpus({ pb, caseId: 'c1', cwd });
    expect(result.documents).toBe(0);
  });

  it('scopes the query to the case — the isolation boundary', async () => {
    let seenFilter = '';
    const pb = {
      collection: (name: string) => ({
        getFullList: async (opts: any) => {
          if (name === 'documents') {
            seenFilter = opts.filter;
            return [];
          }
          return [];
        },
      }),
    } as any;

    await materializeCaseCorpus({ pb, caseId: 'case-abc', cwd });
    expect(seenFilter).toBe('caseId = "case-abc"');
  });
});

describe('describeCaseCorpus', () => {
  it('says nothing when no corpus was built, adding no prompt weight', () => {
    expect(describeCaseCorpus({ documents: 0, withText: 0, textBytes: 0, truncated: false })).toBe('');
  });

  it('points the agent at grep rather than at reading documents individually', () => {
    const text = describeCaseCorpus({ documents: 80, withText: 80, textBytes: 3_000_000, truncated: false });
    expect(text).toContain('case/manifest.json');
    expect(text).toContain('Grep');
    expect(text).toContain('80 document(s)');
  });

  it('explains the gap when some documents have no text', () => {
    const text = describeCaseCorpus({ documents: 10, withText: 7, textBytes: 1000, truncated: false });
    expect(text).toContain('3 document(s) have no text on disk yet');
    expect(text).toContain('fetch_file_content');
  });

  it('warns when the corpus was capped', () => {
    const text = describeCaseCorpus({ documents: 500, withText: 500, textBytes: 1000, truncated: true });
    expect(text).toContain('search_case_files');
  });

  it('stays short — it is an index, not the content', () => {
    const text = describeCaseCorpus({ documents: 500, withText: 400, textBytes: 9_000_000, truncated: true });
    expect(text.length).toBeLessThan(1200);
  });
});
