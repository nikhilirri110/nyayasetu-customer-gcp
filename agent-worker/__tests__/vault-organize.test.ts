import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createVaultFolder,
  materializeDocuments,
  moveVaultItems,
  renameVaultItem,
  trashVaultItems,
  TRASH_FOLDER_NAME,
} from '../src/lib/vault-organize.js';

/**
 * In-memory PocketBase stand-in over a `documents` table. Supports the exact
 * subset vault-organize.ts uses: getOne, getFullList with an equality filter,
 * create, update.
 */
function makePb(seed: any[] = []) {
  const rows = new Map<string, any>(seed.map((r) => [r.id, { ...r }]));
  let n = seed.length;
  const matches = (row: any, filter: string) => {
    const eq = [...filter.matchAll(/(\w+)\s*=\s*"([^"]*)"/g)];
    return eq.every(([, field, value]) => String(row[field] ?? '') === value);
  };
  return {
    rows,
    files: { getToken: async () => 'tok' },
    collection: (name: string) => {
      if (name !== 'documents') throw new Error(`unexpected collection ${name}`);
      return {
        getOne: async (id: string) => {
          const row = rows.get(id);
          if (!row) throw new Error(`404 missing ${id}`);
          return { ...row };
        },
        getFullList: async (opts: any) =>
          [...rows.values()].filter((r) => matches(r, String(opts?.filter ?? ''))).map((r) => ({ ...r })),
        create: async (data: any) => {
          const id = data.id || `new${++n}`;
          const row = { ...data, id };
          rows.set(id, row);
          return { ...row };
        },
        update: async (id: string, data: any) => {
          const row = rows.get(id);
          if (!row) throw new Error(`404 missing ${id}`);
          Object.assign(row, data);
          return { ...row };
        },
      };
    },
  } as any;
}

const ctxFor = (pb: any) => ({ pb, caseId: 'case1', userId: 'user1' }) as any;

const folder = (id: string, name: string, parent = '', caseId = 'case1') => ({
  id,
  name,
  parent,
  caseId,
  fileType: 'folder',
  fileSize: '0',
  category: 'Folder',
});
const file = (id: string, name: string, parent = '', caseId = 'case1') => ({
  id,
  name,
  parent,
  caseId,
  fileType: 'application/pdf',
  fileSize: '100',
});

describe('createVaultFolder', () => {
  it('creates a folder at the case root', async () => {
    const pb = makePb();
    const res = await createVaultFolder(ctxFor(pb), { name: 'Discovery' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.created).toBe(true);
    const row = pb.rows.get(res.id);
    expect(row.fileType).toBe('folder');
    expect(row.caseId).toBe('case1');
    expect(row.parent).toBe('');
  });

  it('is idempotent for the same name under the same parent', async () => {
    const pb = makePb([folder('f1', 'Discovery')]);
    const res = await createVaultFolder(ctxFor(pb), { name: 'Discovery' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.id).toBe('f1');
    expect(res.created).toBe(false);
    expect(pb.rows.size).toBe(1);
  });

  it('creates a same-named folder under a different parent', async () => {
    const pb = makePb([folder('f1', 'Exhibits'), folder('f2', 'Discovery')]);
    const res = await createVaultFolder(ctxFor(pb), { name: 'Exhibits', parentFolderId: 'f2' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.id).not.toBe('f1');
  });

  it('rejects a blank name', async () => {
    const res = await createVaultFolder(ctxFor(makePb()), { name: '   ' });
    expect(res.ok).toBe(false);
  });

  it('rejects a parent from another case', async () => {
    const pb = makePb([folder('f1', 'Other', '', 'case2')]);
    const res = await createVaultFolder(ctxFor(pb), { name: 'X', parentFolderId: 'f1' });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/case/i);
  });
});

describe('moveVaultItems', () => {
  it('moves files into a folder', async () => {
    const pb = makePb([folder('f1', 'Discovery'), file('d1', 'a.pdf'), file('d2', 'b.pdf')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['d1', 'd2'], destinationFolderId: 'f1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results.every((r) => r.ok)).toBe(true);
    expect(pb.rows.get('d1').parent).toBe('f1');
    expect(pb.rows.get('d2').parent).toBe('f1');
  });

  it('moves an item back to the case root', async () => {
    const pb = makePb([folder('f1', 'Discovery'), file('d1', 'a.pdf', 'f1')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['d1'], destinationFolderId: null });
    expect(res.ok).toBe(true);
    expect(pb.rows.get('d1').parent).toBe('');
  });

  it('refuses an item belonging to another case', async () => {
    const pb = makePb([folder('f1', 'Discovery'), file('d1', 'a.pdf', '', 'case2')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['d1'], destinationFolderId: 'f1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results[0].ok).toBe(false);
    expect(res.results[0].error).toMatch(/case/i);
    expect(pb.rows.get('d1').parent).toBe('');
  });

  it('refuses a destination that is not a folder', async () => {
    const pb = makePb([file('d1', 'a.pdf'), file('d2', 'b.pdf')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['d1'], destinationFolderId: 'd2' });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/folder/i);
  });

  it('refuses moving a folder into itself', async () => {
    const pb = makePb([folder('f1', 'Discovery')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['f1'], destinationFolderId: 'f1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results[0].ok).toBe(false);
    expect(res.results[0].error).toMatch(/itself|descendant/i);
  });

  it('refuses moving a folder into its own descendant', async () => {
    const pb = makePb([folder('f1', 'Top'), folder('f2', 'Middle', 'f1'), folder('f3', 'Leaf', 'f2')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['f1'], destinationFolderId: 'f3' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results[0].ok).toBe(false);
    expect(pb.rows.get('f1').parent).toBe('');
  });

  it('reports per-item results when one id is bad', async () => {
    const pb = makePb([folder('f1', 'Discovery'), file('d1', 'a.pdf')]);
    const res = await moveVaultItems(ctxFor(pb), { itemIds: ['d1', 'nope'], destinationFolderId: 'f1' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results.find((r) => r.id === 'd1')!.ok).toBe(true);
    expect(res.results.find((r) => r.id === 'nope')!.ok).toBe(false);
  });
});

describe('renameVaultItem', () => {
  it('renames a file', async () => {
    const pb = makePb([file('d1', 'old.pdf')]);
    const res = await renameVaultItem(ctxFor(pb), { itemId: 'd1', newName: 'new.pdf' });
    expect(res.ok).toBe(true);
    expect(pb.rows.get('d1').name).toBe('new.pdf');
  });

  it('re-appends a dropped extension', async () => {
    const pb = makePb([file('d1', 'deposition-summary.docx')]);
    const res = await renameVaultItem(ctxFor(pb), { itemId: 'd1', newName: 'Deposition Summary' });
    expect(res.ok).toBe(true);
    expect(pb.rows.get('d1').name).toBe('Deposition Summary.docx');
  });

  it('leaves an intentionally changed extension alone', async () => {
    const pb = makePb([file('d1', 'notes.txt')]);
    await renameVaultItem(ctxFor(pb), { itemId: 'd1', newName: 'notes.md' });
    expect(pb.rows.get('d1').name).toBe('notes.md');
  });

  it('does not add an extension to a folder', async () => {
    const pb = makePb([folder('f1', 'Discovery')]);
    await renameVaultItem(ctxFor(pb), { itemId: 'f1', newName: 'Discovery Materials' });
    expect(pb.rows.get('f1').name).toBe('Discovery Materials');
  });

  it('refuses an item from another case', async () => {
    const pb = makePb([file('d1', 'a.pdf', '', 'case2')]);
    const res = await renameVaultItem(ctxFor(pb), { itemId: 'd1', newName: 'b.pdf' });
    expect(res.ok).toBe(false);
  });

  it('refuses a blank name', async () => {
    const pb = makePb([file('d1', 'a.pdf')]);
    const res = await renameVaultItem(ctxFor(pb), { itemId: 'd1', newName: '  ' });
    expect(res.ok).toBe(false);
  });
});

describe('trashVaultItems', () => {
  it('creates the trash folder on first use and moves items into it', async () => {
    const pb = makePb([file('d1', 'dup.pdf')]);
    const res = await trashVaultItems(ctxFor(pb), { itemIds: ['d1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const trash = pb.rows.get(res.trashFolderId);
    expect(trash.name).toBe(TRASH_FOLDER_NAME);
    expect(trash.fileType).toBe('folder');
    expect(trash.parent).toBe('');
    expect(pb.rows.get('d1').parent).toBe(res.trashFolderId);
  });

  it('reuses the existing trash folder', async () => {
    const pb = makePb([folder('t1', TRASH_FOLDER_NAME), file('d1', 'dup.pdf')]);
    const res = await trashVaultItems(ctxFor(pb), { itemIds: ['d1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.trashFolderId).toBe('t1');
    expect(pb.rows.size).toBe(2);
  });

  it('never deletes the record', async () => {
    const pb = makePb([file('d1', 'dup.pdf')]);
    await trashVaultItems(ctxFor(pb), { itemIds: ['d1'] });
    expect(pb.rows.has('d1')).toBe(true);
  });

  it('refuses to trash the trash folder itself', async () => {
    const pb = makePb([folder('t1', TRASH_FOLDER_NAME)]);
    const res = await trashVaultItems(ctxFor(pb), { itemIds: ['t1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results[0].ok).toBe(false);
  });
});

describe('case guard', () => {
  it('refuses every operation when no case is selected', async () => {
    const pb = makePb();
    const ctx = { pb } as any;
    expect((await createVaultFolder(ctx, { name: 'X' })).ok).toBe(false);
    expect((await moveVaultItems(ctx, { itemIds: ['d1'] })).ok).toBe(false);
    expect((await renameVaultItem(ctx, { itemId: 'd1', newName: 'x' })).ok).toBe(false);
    expect((await trashVaultItems(ctx, { itemIds: ['d1'] })).ok).toBe(false);
  });
});

describe('materializeDocuments', () => {
  let cwd: string;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'materialize-'));
    originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(new TextEncoder().encode('PDFBYTES'), { status: 200 })) as any;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await rm(cwd, { recursive: true, force: true });
  });

  it('writes original bytes into case/files and returns the path', async () => {
    const pb = makePb([{ ...file('d1', 'Demand Letter.pdf'), file: 'demand_abc.pdf' }]);
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['d1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files[0].path).toBe('case/files/Demand-Letter.pdf');
    expect(await readFile(join(cwd, 'case/files/Demand-Letter.pdf'), 'utf-8')).toBe('PDFBYTES');
  });

  it('rejects a document from another case', async () => {
    const pb = makePb([{ ...file('d1', 'a.pdf', '', 'case2'), file: 'a.pdf' }]);
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['d1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files[0].error).toMatch(/case/i);
    expect(res.files[0].path).toBeUndefined();
  });

  it('rejects a folder id with a pointer to list_vault', async () => {
    const pb = makePb([folder('f1', 'Discovery')]);
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['f1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files[0].error).toMatch(/folder/i);
  });

  it('deduplicates identical names instead of overwriting', async () => {
    const pb = makePb([
      { ...file('d1', 'report.pdf'), file: 'r1.pdf' },
      { ...file('d2', 'report.pdf'), file: 'r2.pdf' },
    ]);
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['d1', 'd2'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.map((f) => f.path)).toEqual(['case/files/report.pdf', 'case/files/report-2.pdf']);
  });

  it('requires a workspace', async () => {
    const pb = makePb([{ ...file('d1', 'a.pdf'), file: 'a.pdf' }]);
    const res = await materializeDocuments({ pb, caseId: 'case1' } as any, { documentIds: ['d1'] });
    expect(res.ok).toBe(false);
  });
});
