# Vault Organization, Live Files, and Sandbox-Ready Attachments — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the assistant actually reorganize a case vault (folders, moves, renames, reversible trash), show every vault change live in both the files drawer and the vault page, and put attached files on disk in the agent's sandbox.

**Architecture:** Vault mutation logic lives in plain async functions in `agent-worker/src/lib/vault-organize.ts` that take a PocketBase client — the Agent SDK `tool()` wrappers in `agent-worker/src/tools/vault-organize-tools.ts` are thin adapters over them, so the logic is unit-testable without the SDK. Byte-streaming download and filename sanitization live in `agent-worker/src/lib/vault-files.ts`, shared by the `materialize_document` tool and by attachment pre-staging. On the web side a single `hooks/use-vault-realtime.ts` subscribes to the `documents` collection and drives each consumer's *existing* refetch path with a debounce, rather than patching rows in place.

**Tech Stack:** TypeScript, Node 20+ (ESM, `.js` import specifiers), `@anthropic-ai/claude-agent-sdk`, `zod`, `pocketbase` JS SDK 0.26, vitest, Next.js 15 App Router, React 19, Tailwind, shadcn/ui.

## Global Constraints

- **Never hard-delete a vault record.** `trash_vault_items` moves items into a case-root `_Trash` folder. No new code calls `pb.collection('documents').delete()`.
- **All vault writes go through the user-scoped PocketBase client** already supplied as `ctx.pb` (`agent-worker/src/server.ts:307`). Never use the admin client for vault mutations.
- **Every item touched must belong to `ctx.caseId`.** Cross-case reads and writes are refused with an explicit error string.
- **Stream file downloads to disk.** Never `await res.arrayBuffer()` on an original vault file in the new code. The worker runs at 1GiB with `/tmp` backed by RAM on Cloud Run; buffering is the documented OOM cause at `agent-worker/src/lib/message-attachments.ts:145-150`.
- **agent-worker is ESM.** Every relative import ends in `.js` even though the source is `.ts`.
- **Test command:** `cd agent-worker && npx vitest run <file>`. Full suite: `cd agent-worker && npm test`.
- **Folder record shape** (schema reference: `app/api/mobile/vault/folder/route.ts:31-38`): `fileType: "folder"`, `fileSize: "0"`, `category: "Folder"`, plus `name`, `caseId`, `uploadedBy`, `parent`.
- **Trash folder name:** exactly `_Trash`, at case root (`parent: ""`).
- **Workspace subdirectory for original bytes:** `case/files/`.
- **Commit style:** conventional commits, scoped (`feat(vault):`, `fix(agent):`, `test(vault):`).

---

## File Structure

**agent-worker — created**

| File | Responsibility |
|---|---|
| `src/tools/tool-result.ts` | The `ToolsContext` interface and the `textResult()` helper, extracted so two tool files can share them without a circular import. |
| `src/lib/vault-files.ts` | Filename sanitization, signed-URL construction, and streamed download of a vault document's original bytes into a workspace directory under a byte budget. |
| `src/lib/vault-organize.ts` | Pure vault-mutation logic: create folder, move, rename, trash, materialize. Takes `pb` + context, returns plain result objects. No SDK dependency. |
| `src/tools/vault-organize-tools.ts` | Agent SDK `tool()` definitions wrapping `vault-organize.ts`, plus the tool-name exports. |

**agent-worker — modified**

| File | Change |
|---|---|
| `src/config.ts` | Two new byte budgets. |
| `src/tools/pocketbase-tools.ts` | Import `ToolsContext`/`textResult` from `tool-result.ts` (re-exporting `ToolsContext` for existing importers); register the five new tools; extend the name exports. |
| `src/agent.ts` | Add the four mutating tools to `PLANNING_WITHHELD`; add a prompt paragraph about vault reorganization. |
| `src/lib/message-attachments.ts` | Expand folder refs; pre-stage every attachment's bytes into `case/files/`; list workspace paths in the prompt section. |
| `src/lib/case-workspace.ts` | `describeCaseCorpus()` documents `case/files/`. |

**web — created**

| File | Responsibility |
|---|---|
| `hooks/use-vault-realtime.ts` | Subscribe to `documents` for a case; debounce a caller-supplied refetch; expose the set of recently-changed record ids for highlighting. |

**web — modified**

| File | Change |
|---|---|
| `components/files-drawer.tsx` | Lazy tree, checkbox multi-select, folder+multi drag, realtime. |
| `app/dashboard/[caseId]/vault/page.tsx` | Realtime refetch; pass `changedIds` to the table. |
| `components/vault-table.tsx` | Optional `changedIds` prop → row highlight. |
| `components/assistant-chat.tsx` | Accept an array `application/x-lisa-doc` payload; exempt folder chips from `MAX_ATTACHED_DOCS`. |

**tests — created**

- `agent-worker/__tests__/vault-files.test.ts`
- `agent-worker/__tests__/vault-organize.test.ts`
- `agent-worker/__tests__/message-attachments.test.ts`

---

## Task 1: Extract shared tool primitives and add byte budgets

Pure refactor plus two config values. No behavior change — it exists so Tasks 2-5 have somewhere to import from without a circular dependency on `pocketbase-tools.ts`.

**Files:**
- Create: `agent-worker/src/tools/tool-result.ts`
- Modify: `agent-worker/src/tools/pocketbase-tools.ts:22-42`
- Modify: `agent-worker/src/config.ts:92` (insert after `nativeDocMaxPages`)

**Interfaces:**
- Consumes: nothing.
- Produces: `interface ToolsContext { pb: PocketBase; caseId?: string; userId?: string; token?: string; cwd?: string }`, `function textResult(text: string, isError?: boolean): { content: [{ type: 'text'; text: string }]; isError: boolean }`, `config.materializeMaxBytes: number`, `config.attachmentStageMaxBytes: number`.

- [ ] **Step 1: Create the shared primitives file**

```typescript
// agent-worker/src/tools/tool-result.ts
/**
 * Primitives shared by every in-process tool module.
 *
 * Extracted from pocketbase-tools.ts so vault-organize-tools.ts can use the same
 * context type and result shape without importing the file it is registered
 * alongside (which would be circular).
 */
import type PocketBase from 'pocketbase';

export interface ToolsContext {
  pb: PocketBase;
  caseId?: string;
  userId?: string;
  token?: string;
  cwd?: string; // run workspace — file paths resolve against it
}

/** The MCP text-content result shape every tool returns. */
export function textResult(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], isError };
}

/** JSON-encoded variant, for tools whose result the chat UI parses into a card. */
export function jsonResult(value: unknown, isError = false) {
  return textResult(JSON.stringify(value), isError);
}
```

- [ ] **Step 2: Point `pocketbase-tools.ts` at it**

Delete the local `ToolsContext` interface (lines 22-28) and the local `textResult` function (lines 40-42). Add to the import block at the top:

```typescript
import { textResult, type ToolsContext } from './tool-result.js';
```

Immediately after the imports, re-export the type so existing importers (`agent.ts:17` does `import { ..., type ToolsContext } from './tools/pocketbase-tools.js'`) keep compiling unchanged:

```typescript
export type { ToolsContext } from './tool-result.js';
```

- [ ] **Step 3: Add the byte budgets to config**

Insert into the `config` object in `agent-worker/src/config.ts`, directly after the `nativeDocMaxPages` line:

```typescript
  // Max bytes materialize_document will write into the run workspace in one
  // call. The original file bytes land on disk in case/files/ so the agent can
  // run real tools over them (pdftotext, unzip, python). /tmp is RAM on Cloud
  // Run and the worker has 1GiB, so this is a memory budget, not just a disk one.
  materializeMaxBytes: Number(process.env.MATERIALIZE_MAX_BYTES ?? 256 * 1024 * 1024),
  // Max bytes of EXPLICITLY-ATTACHED files pre-staged into case/files/ before a
  // run starts. Past this the remaining attachments are listed by name and id
  // with an instruction to call materialize_document, so nothing a user attached
  // ever becomes invisible — it just isn't paid for up front.
  attachmentStageMaxBytes: Number(process.env.ATTACHMENT_STAGE_MAX_BYTES ?? 128 * 1024 * 1024),
```

- [ ] **Step 4: Verify nothing broke**

Run: `cd agent-worker && npx tsc --noEmit && npm test`
Expected: typecheck clean, all existing tests pass.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/tools/tool-result.ts agent-worker/src/tools/pocketbase-tools.ts agent-worker/src/config.ts
git commit -m "refactor(agent-worker): extract shared tool result primitives and add vault byte budgets"
```

---

## Task 2: Workspace file staging (`vault-files.ts`)

**Files:**
- Create: `agent-worker/src/lib/vault-files.ts`
- Test: `agent-worker/__tests__/vault-files.test.ts`

**Interfaces:**
- Consumes: `config.materializeMaxBytes` (Task 1).
- Produces:
  - `function safeFileName(name: string, fallback?: string): string`
  - `function uniqueFileName(name: string, taken: Set<string>): string`
  - `async function signedFileUrl(pb: PocketBase, doc: any): Promise<string | null>`
  - `async function stageDocument(pb, doc, opts: { dir: string; taken: Set<string>; remainingBytes: number }): Promise<{ ok: true; path: string; bytes: number } | { ok: false; reason: string }>` — `path` is relative to the workspace root, e.g. `case/files/demand-letter.pdf`.

- [ ] **Step 1: Write the failing tests**

```typescript
// agent-worker/__tests__/vault-files.test.ts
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
    const taken = new Set(['a.pdf']);
    expect(uniqueFileName('a.pdf', taken)).toBe('a-2.pdf');
  });

  it('keeps counting past the first collision', () => {
    const taken = new Set(['a.pdf', 'a-2.pdf']);
    expect(uniqueFileName('a.pdf', taken)).toBe('a-3.pdf');
  });
});

function makePb(body: string) {
  return {
    files: { getToken: async () => 'tok' },
  } as any;
}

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
    const res = await stageDocument(makePb('hello bytes'), { id: 'd1', name: 'Notes.txt', file: 'notes_abc.txt' }, {
      dir,
      taken,
      remainingBytes: 1000,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.path).toBe('case/files/Notes.txt');
    expect(await readFile(join(dir, 'Notes.txt'), 'utf-8')).toBe('hello bytes');
    expect(taken.has('Notes.txt')).toBe(true);
  });

  it('refuses a document with no file blob', async () => {
    const res = await stageDocument(makePb(''), { id: 'd1', name: 'Folder', file: '' }, {
      dir,
      taken: new Set(),
      remainingBytes: 1000,
    });
    expect(res.ok).toBe(false);
  });

  it('refuses when the byte budget is exhausted', async () => {
    const res = await stageDocument(makePb('x'), { id: 'd1', name: 'a.txt', file: 'a.txt' }, {
      dir,
      taken: new Set(),
      remainingBytes: 0,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toMatch(/budget/i);
  });

  it('aborts and removes a partial file that exceeds the remaining budget', async () => {
    globalThis.fetch = (async () =>
      new Response(new TextEncoder().encode('x'.repeat(100)), { status: 200 })) as any;

    const res = await stageDocument(makePb(''), { id: 'd1', name: 'big.txt', file: 'big.txt' }, {
      dir,
      taken: new Set(),
      remainingBytes: 10,
    });

    expect(res.ok).toBe(false);
    await expect(readFile(join(dir, 'big.txt'), 'utf-8')).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd agent-worker && npx vitest run __tests__/vault-files.test.ts`
Expected: FAIL — cannot resolve `../src/lib/vault-files.js`.

- [ ] **Step 3: Implement `vault-files.ts`**

```typescript
// agent-worker/src/lib/vault-files.ts
/**
 * Put a vault document's ORIGINAL bytes on disk in the run workspace.
 *
 * `case/` (see case-workspace.ts) holds extracted TEXT, which is right for
 * grepping a whole case but useless when the agent needs the real file — running
 * pdftotext over a page range, unzipping a .docx, reading a spreadsheet with
 * python. This module is the other half: `case/files/<name>` holds the actual
 * bytes.
 *
 * Everything here streams. The worker runs at 1GiB with /tmp backed by RAM on
 * Cloud Run, so buffering a large original into memory is what produced the
 * "worker instance terminated before completion" failures documented in
 * message-attachments.ts — a whole class of bug this module must not reintroduce.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type PocketBase from 'pocketbase';
import { config } from '../config.js';

/** Workspace-relative directory holding original document bytes. */
export const FILES_DIR = 'case/files';

const MAX_NAME_LENGTH = 100;

/**
 * A filesystem-safe version of a document name that cannot escape its directory.
 * Path separators, `..`, and anything non-alphanumeric collapse to `-`; the
 * extension is preserved so file-type detection and downstream tools still work.
 */
export function safeFileName(name: string, fallback = 'document'): string {
  const raw = String(name ?? '');
  const extMatch = raw.match(/\.([a-z0-9]{1,8})$/i);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
  const stem = ext ? raw.slice(0, -ext.length) : raw;

  const cleaned = stem
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_NAME_LENGTH - ext.length);

  return `${cleaned || fallback}${ext}`;
}

/** `a.pdf` → `a-2.pdf` when `a.pdf` is already taken. Does not mutate `taken`. */
export function uniqueFileName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const extMatch = name.match(/\.([a-z0-9]{1,8})$/i);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${stem}-${n}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${stem}-${Date.now()}${ext}`;
}

/**
 * Download URL for a document's blob, signed with a short-lived file token so
 * protected vault files can be fetched. Returns null when the record has no blob.
 */
export async function signedFileUrl(pb: PocketBase, doc: any): Promise<string | null> {
  const filename = typeof doc?.file === 'string' ? doc.file : doc?.file?.filename || doc?.file?.name;
  if (!filename) return null;
  const base = `${config.pocketbaseUrl}/api/files/documents/${doc.id}/${filename}`;
  try {
    const token = await pb.files.getToken();
    return token ? `${base}?token=${token}` : base;
  } catch {
    return base;
  }
}

export type StageResult =
  | { ok: true; path: string; bytes: number; fileName: string }
  | { ok: false; reason: string };

/**
 * Stream one document's original bytes into `dir`, which must be the absolute
 * path of the workspace's `case/files` directory.
 *
 * `taken` is the set of filenames already written to `dir`; a successful call
 * adds to it. `remainingBytes` is the caller's budget — the download is aborted
 * mid-stream and the partial file removed if it would exceed it, so a single
 * mis-sized document cannot fill the container's RAM-backed disk.
 */
export async function stageDocument(
  pb: PocketBase,
  doc: any,
  opts: { dir: string; taken: Set<string>; remainingBytes: number },
): Promise<StageResult> {
  const { dir, taken, remainingBytes } = opts;

  if (remainingBytes <= 0) return { ok: false, reason: 'workspace byte budget exhausted' };

  const url = await signedFileUrl(pb, doc);
  if (!url) return { ok: false, reason: 'this record has no file attached' };

  const fileName = uniqueFileName(safeFileName(doc.name || `document-${doc.id}`), taken);
  const absolute = join(dir, fileName);

  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    return { ok: false, reason: `download failed: ${(err as Error).message}` };
  }
  if (!res.ok || !res.body) return { ok: false, reason: `download failed: HTTP ${res.status}` };

  await mkdir(dir, { recursive: true });

  let written = 0;
  let overBudget = false;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      written += chunk.byteLength;
      if (written > remainingBytes) {
        overBudget = true;
        controller.error(new Error('over budget'));
        return;
      }
      controller.enqueue(chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(res.body.pipeThrough(counter) as any),
      createWriteStream(absolute),
    );
  } catch (err) {
    await rm(absolute, { force: true });
    return {
      ok: false,
      reason: overBudget
        ? `file exceeds the remaining workspace byte budget (${remainingBytes} bytes left)`
        : `could not write file: ${(err as Error).message}`,
    };
  }

  taken.add(fileName);
  return { ok: true, path: `${FILES_DIR}/${fileName}`, bytes: written, fileName };
}

/** Absolute path of the workspace's original-bytes directory. */
export function filesDirFor(cwd: string): string {
  return join(cwd, FILES_DIR);
}

/** Default per-call budget for materialize_document. */
export const MATERIALIZE_BUDGET = () => config.materializeMaxBytes;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd agent-worker && npx vitest run __tests__/vault-files.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/lib/vault-files.ts agent-worker/__tests__/vault-files.test.ts
git commit -m "feat(vault): stream vault documents into the run workspace"
```

---

## Task 3: Vault mutation logic (create / move / rename / trash)

**Files:**
- Create: `agent-worker/src/lib/vault-organize.ts`
- Test: `agent-worker/__tests__/vault-organize.test.ts`

**Interfaces:**
- Consumes: `ToolsContext` from `../tools/tool-result.js` (Task 1).
- Produces:
  - `const TRASH_FOLDER_NAME = '_Trash'`
  - `async function createVaultFolder(ctx, args: { name: string; parentFolderId?: string | null }): Promise<{ ok: true; id: string; name: string; created: boolean } | { ok: false; error: string }>`
  - `async function moveVaultItems(ctx, args: { itemIds: string[]; destinationFolderId?: string | null }): Promise<{ ok: true; destination: string; results: ItemResult[] } | { ok: false; error: string }>`
  - `async function renameVaultItem(ctx, args: { itemId: string; newName: string }): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }>`
  - `async function trashVaultItems(ctx, args: { itemIds: string[]; reason?: string }): Promise<{ ok: true; trashFolderId: string; results: ItemResult[] } | { ok: false; error: string }>`
  - `interface ItemResult { id: string; name?: string; ok: boolean; error?: string }`

- [ ] **Step 1: Write the failing tests**

```typescript
// agent-worker/__tests__/vault-organize.test.ts
import { describe, it, expect } from 'vitest';
import {
  createVaultFolder,
  moveVaultItems,
  renameVaultItem,
  trashVaultItems,
  TRASH_FOLDER_NAME,
} from '../src/lib/vault-organize.js';

/**
 * In-memory PocketBase stand-in over a `documents` table. Supports the exact
 * subset vault-organize.ts uses: getOne, getFullList with a caseId/parent/name
 * filter, create, update.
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
          const plain: any = typeof data?.get === 'function'
            ? Object.fromEntries([...(data as FormData).entries()])
            : { ...data };
          const id = plain.id || `new${++n}`;
          const row = { ...plain, id };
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
  id, name, parent, caseId, fileType: 'folder', fileSize: '0', category: 'Folder',
});
const file = (id: string, name: string, parent = '', caseId = 'case1') => ({
  id, name, parent, caseId, fileType: 'application/pdf', fileSize: '100',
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd agent-worker && npx vitest run __tests__/vault-organize.test.ts`
Expected: FAIL — cannot resolve `../src/lib/vault-organize.js`.

- [ ] **Step 3: Implement `vault-organize.ts`**

```typescript
// agent-worker/src/lib/vault-organize.ts
/**
 * Vault reorganization: the write half of the case vault.
 *
 * Until now every councilgpt tool was read-only or additive, so when a user asked
 * the assistant to "clean up the files and organize them into folders" the honest
 * answer was that it could not. These functions close that gap.
 *
 * Deliberately plain: each takes a ToolsContext and returns a result object. The
 * Agent SDK `tool()` wrappers in ../tools/vault-organize-tools.ts are thin
 * adapters over them, which is what lets this logic be unit-tested without the
 * SDK in the loop.
 *
 * Two invariants hold throughout:
 *   1. Nothing here ever calls delete(). "Removing" a file moves it into a
 *      case-root `_Trash` folder, so an agent acting autonomously in the
 *      background can never destroy a client's document.
 *   2. Every record read or written is checked to belong to ctx.caseId. The
 *      PocketBase client is already user-scoped, so this is defence in depth
 *      against the agent passing an id it read from somewhere else.
 */
import type { ToolsContext } from '../tools/tool-result.js';

export const TRASH_FOLDER_NAME = '_Trash';

/** Depth bound for ancestor walks — guards a cyclic `parent` chain in bad data. */
const MAX_DEPTH = 64;

export interface ItemResult {
  id: string;
  name?: string;
  ok: boolean;
  error?: string;
}

type Fail = { ok: false; error: string };

const fail = (error: string): Fail => ({ ok: false, error });

/** PocketBase treats `parent: ""` as "at the case root". */
const parentValue = (id?: string | null) => (id ? String(id) : '');

/** Fetch a record and assert it belongs to this case. */
async function getInCase(ctx: ToolsContext, id: string): Promise<{ ok: true; doc: any } | Fail> {
  let doc: any;
  try {
    doc = await ctx.pb.collection('documents').getOne(id);
  } catch (err) {
    return fail(`no vault item with id "${id}" (${(err as Error).message})`);
  }
  if (String(doc.caseId ?? '') !== ctx.caseId) {
    return fail(`"${doc.name ?? id}" belongs to a different case — refusing to touch it`);
  }
  return { ok: true, doc };
}

/**
 * True when `folderId` is `ancestorId` or sits anywhere beneath it. Used to stop a
 * folder being moved inside itself, which would detach that whole subtree from
 * the vault tree and make it unreachable in the UI.
 */
async function isSelfOrDescendant(ctx: ToolsContext, ancestorId: string, folderId: string): Promise<boolean> {
  let current: string | null = folderId;
  for (let depth = 0; current && depth < MAX_DEPTH; depth++) {
    if (current === ancestorId) return true;
    try {
      const row: any = await ctx.pb.collection('documents').getOne(current);
      current = row.parent ? String(row.parent) : null;
    } catch {
      return false;
    }
  }
  return false;
}

/** The one folder in this case with `name` directly under `parent`, if any. */
async function findFolder(ctx: ToolsContext, name: string, parent: string): Promise<any | null> {
  const escaped = name.replace(/"/g, '\\"');
  try {
    const rows: any[] = await ctx.pb.collection('documents').getFullList({
      filter: `caseId = "${ctx.caseId}" && fileType = "folder" && name = "${escaped}" && parent = "${parent}"`,
      $autoCancel: false,
    });
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Create a folder, or return the existing one with that name under that parent.
 *
 * Idempotence matters here: an agent organizing a vault in several passes must not
 * end up with three folders called "Discovery".
 */
export async function createVaultFolder(
  ctx: ToolsContext,
  args: { name: string; parentFolderId?: string | null },
): Promise<{ ok: true; id: string; name: string; created: boolean } | Fail> {
  if (!ctx.caseId) return fail('no case selected — the vault is unavailable');

  const name = String(args.name ?? '').trim();
  if (!name) return fail('a folder name is required');

  const parent = parentValue(args.parentFolderId);
  if (parent) {
    const found = await getInCase(ctx, parent);
    if (!found.ok) return found;
    if (found.doc.fileType !== 'folder') {
      return fail(`"${found.doc.name}" is a file, not a folder — it cannot contain another folder`);
    }
  }

  const existing = await findFolder(ctx, name, parent);
  if (existing) return { ok: true, id: existing.id, name: existing.name, created: false };

  try {
    const created: any = await ctx.pb.collection('documents').create({
      name,
      caseId: ctx.caseId,
      ...(ctx.userId ? { uploadedBy: ctx.userId } : {}),
      fileType: 'folder',
      fileSize: '0',
      category: 'Folder',
      parent,
    });
    return { ok: true, id: created.id, name: created.name ?? name, created: true };
  } catch (err) {
    return fail(`could not create the folder: ${(err as Error).message}`);
  }
}

/**
 * Move items into a folder (or to the case root when `destinationFolderId` is
 * null/omitted).
 *
 * Writes are SEQUENTIAL on purpose. The UI subscribes to this collection, so one
 * write at a time is what makes a reorganization visible as it happens rather
 * than as a single snap — and it keeps a 40-file move from opening 40 concurrent
 * PocketBase writes.
 */
export async function moveVaultItems(
  ctx: ToolsContext,
  args: { itemIds: string[]; destinationFolderId?: string | null },
): Promise<{ ok: true; destination: string; results: ItemResult[] } | Fail> {
  if (!ctx.caseId) return fail('no case selected — the vault is unavailable');

  const ids = (args.itemIds ?? []).map(String).filter(Boolean);
  if (!ids.length) return fail('no items to move');

  const destination = parentValue(args.destinationFolderId);
  let destinationName = 'the case root';
  if (destination) {
    const found = await getInCase(ctx, destination);
    if (!found.ok) return found;
    if (found.doc.fileType !== 'folder') {
      return fail(`"${found.doc.name}" is a file, not a folder — items cannot be moved into it`);
    }
    destinationName = found.doc.name;
  }

  const results: ItemResult[] = [];
  for (const id of ids) {
    const found = await getInCase(ctx, id);
    if (!found.ok) {
      results.push({ id, ok: false, error: found.error });
      continue;
    }
    const doc = found.doc;

    if (doc.fileType === 'folder' && destination && (await isSelfOrDescendant(ctx, id, destination))) {
      results.push({
        id,
        name: doc.name,
        ok: false,
        error: `cannot move "${doc.name}" into itself or one of its own descendants`,
      });
      continue;
    }

    if (String(doc.parent ?? '') === destination) {
      results.push({ id, name: doc.name, ok: true });
      continue;
    }

    try {
      await ctx.pb.collection('documents').update(id, { parent: destination });
      results.push({ id, name: doc.name, ok: true });
    } catch (err) {
      results.push({ id, name: doc.name, ok: false, error: (err as Error).message });
    }
  }

  return { ok: true, destination: destinationName, results };
}

/**
 * Rename a vault item.
 *
 * If the old name carried an extension and the new one does not, the extension is
 * re-appended. isDocxMime() and getTypeLabel() on the web side both key off the
 * filename, so renaming "deposition-summary.docx" to "Deposition Summary" would
 * otherwise silently break type detection and the edit-as-doc path.
 */
export async function renameVaultItem(
  ctx: ToolsContext,
  args: { itemId: string; newName: string },
): Promise<{ ok: true; id: string; name: string } | Fail> {
  if (!ctx.caseId) return fail('no case selected — the vault is unavailable');

  const requested = String(args.newName ?? '').trim();
  if (!requested) return fail('a new name is required');

  const found = await getInCase(ctx, args.itemId);
  if (!found.ok) return found;
  const doc = found.doc;

  let name = requested;
  if (doc.fileType !== 'folder') {
    const oldExt = String(doc.name ?? '').match(/\.[a-z0-9]{1,8}$/i)?.[0];
    const hasExt = /\.[a-z0-9]{1,8}$/i.test(requested);
    if (oldExt && !hasExt) name = `${requested}${oldExt}`;
  }

  try {
    await ctx.pb.collection('documents').update(args.itemId, { name });
    return { ok: true, id: args.itemId, name };
  } catch (err) {
    return fail(`could not rename: ${(err as Error).message}`);
  }
}

/**
 * Move items into the case's `_Trash` folder, creating it if needed.
 *
 * This is the ONLY removal path available to the agent, and it is reversible: the
 * records are untouched apart from their parent, so a wrong call is undone by
 * dragging them back out. The user empties the folder from the vault UI, where a
 * real recursive delete already exists.
 */
export async function trashVaultItems(
  ctx: ToolsContext,
  args: { itemIds: string[]; reason?: string },
): Promise<{ ok: true; trashFolderId: string; results: ItemResult[] } | Fail> {
  if (!ctx.caseId) return fail('no case selected — the vault is unavailable');

  const ids = (args.itemIds ?? []).map(String).filter(Boolean);
  if (!ids.length) return fail('no items to trash');

  const trash = await createVaultFolder(ctx, { name: TRASH_FOLDER_NAME });
  if (!trash.ok) return trash;

  const targets = ids.filter((id) => id !== trash.id);
  const results: ItemResult[] = ids
    .filter((id) => id === trash.id)
    .map((id) => ({ id, name: TRASH_FOLDER_NAME, ok: false, error: 'the trash folder cannot be trashed' }));

  if (targets.length) {
    const moved = await moveVaultItems(ctx, { itemIds: targets, destinationFolderId: trash.id });
    if (!moved.ok) return moved;
    results.push(...moved.results);
  }

  return { ok: true, trashFolderId: trash.id, results };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd agent-worker && npx vitest run __tests__/vault-organize.test.ts`
Expected: PASS, 22 tests.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/lib/vault-organize.ts agent-worker/__tests__/vault-organize.test.ts
git commit -m "feat(vault): folder create, move, rename and reversible trash logic"
```

---

## Task 4: `materializeDocuments` logic

**Files:**
- Modify: `agent-worker/src/lib/vault-organize.ts` (append)
- Modify: `agent-worker/__tests__/vault-organize.test.ts` (append a describe block)

**Interfaces:**
- Consumes: `stageDocument`, `filesDirFor` (Task 2); `getInCase` (Task 3, module-private).
- Produces: `async function materializeDocuments(ctx, args: { documentIds: string[] }): Promise<{ ok: true; files: Array<{ id: string; name: string; path?: string; bytes?: number; error?: string }> } | Fail>`

- [ ] **Step 1: Write the failing tests (append to `vault-organize.test.ts`)**

Add these imports to the top of the file:

```typescript
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { materializeDocuments } from '../src/lib/vault-organize.js';
```

Append:

```typescript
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

  const withFiles = (pb: any) => {
    pb.files = { getToken: async () => 'tok' };
    return pb;
  };

  it('writes original bytes into case/files and returns the path', async () => {
    const pb = withFiles(makePb([{ ...file('d1', 'Demand Letter.pdf'), file: 'demand_abc.pdf' }]));
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['d1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files[0].path).toBe('case/files/Demand-Letter.pdf');
    expect(await readFile(join(cwd, 'case/files/Demand-Letter.pdf'), 'utf-8')).toBe('PDFBYTES');
  });

  it('rejects a document from another case', async () => {
    const pb = withFiles(makePb([{ ...file('d1', 'a.pdf', '', 'case2'), file: 'a.pdf' }]));
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['d1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files[0].error).toMatch(/case/i);
    expect(res.files[0].path).toBeUndefined();
  });

  it('rejects a folder id with a pointer to list_vault', async () => {
    const pb = withFiles(makePb([folder('f1', 'Discovery')]));
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['f1'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files[0].error).toMatch(/folder/i);
  });

  it('deduplicates identical names instead of overwriting', async () => {
    const pb = withFiles(makePb([
      { ...file('d1', 'report.pdf'), file: 'r1.pdf' },
      { ...file('d2', 'report.pdf'), file: 'r2.pdf' },
    ]));
    const res = await materializeDocuments({ pb, caseId: 'case1', cwd } as any, { documentIds: ['d1', 'd2'] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.map((f) => f.path)).toEqual(['case/files/report.pdf', 'case/files/report-2.pdf']);
  });

  it('requires a workspace', async () => {
    const pb = withFiles(makePb([{ ...file('d1', 'a.pdf'), file: 'a.pdf' }]));
    const res = await materializeDocuments({ pb, caseId: 'case1' } as any, { documentIds: ['d1'] });
    expect(res.ok).toBe(false);
  });
});
```

Also add `beforeEach, afterEach` to the existing `vitest` import at the top of the file.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd agent-worker && npx vitest run __tests__/vault-organize.test.ts -t materializeDocuments`
Expected: FAIL — `materializeDocuments is not a function`.

- [ ] **Step 3: Implement (append to `vault-organize.ts`)**

Add to the import block at the top of the file:

```typescript
import { config } from '../config.js';
import { filesDirFor, stageDocument } from './vault-files.js';
```

Append to the end of the file:

```typescript
/**
 * Put the ORIGINAL bytes of one or more vault documents on disk in the run
 * workspace and return their paths.
 *
 * The workspace's `case/` directory holds extracted text, which is right for
 * grepping a whole case but useless when the agent needs the real file. This is
 * the tool three separate notes in message-attachments.ts have been telling the
 * agent to call — it did not exist until now.
 */
export async function materializeDocuments(
  ctx: ToolsContext,
  args: { documentIds: string[] },
): Promise<
  | { ok: true; files: Array<{ id: string; name: string; path?: string; bytes?: number; error?: string }> }
  | Fail
> {
  if (!ctx.caseId) return fail('no case selected — the vault is unavailable');
  if (!ctx.cwd) return fail('no run workspace available — cannot write files to disk');

  const ids = (args.documentIds ?? []).map(String).filter(Boolean);
  if (!ids.length) return fail('no document ids given');

  const dir = filesDirFor(ctx.cwd);
  const taken = new Set<string>();
  let remaining = config.materializeMaxBytes;
  const files: Array<{ id: string; name: string; path?: string; bytes?: number; error?: string }> = [];

  for (const id of ids) {
    const found = await getInCase(ctx, id);
    if (!found.ok) {
      files.push({ id, name: id, error: found.error });
      continue;
    }
    const doc = found.doc;
    if (doc.fileType === 'folder') {
      files.push({
        id,
        name: doc.name,
        error: `"${doc.name}" is a folder — use list_vault to get the ids of the files inside it`,
      });
      continue;
    }

    const staged = await stageDocument(ctx.pb, doc, { dir, taken, remainingBytes: remaining });
    if (!staged.ok) {
      files.push({ id, name: doc.name, error: staged.reason });
      continue;
    }
    remaining -= staged.bytes;
    files.push({ id, name: doc.name, path: staged.path, bytes: staged.bytes });
  }

  return { ok: true, files };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd agent-worker && npx vitest run __tests__/vault-organize.test.ts`
Expected: PASS, 27 tests.

- [ ] **Step 5: Commit**

```bash
git add agent-worker/src/lib/vault-organize.ts agent-worker/__tests__/vault-organize.test.ts
git commit -m "feat(vault): materialize original document bytes into the run workspace"
```

---

## Task 5: Register the tools and wire the agent

**Files:**
- Create: `agent-worker/src/tools/vault-organize-tools.ts`
- Modify: `agent-worker/src/tools/pocketbase-tools.ts:592-607` (server registration + name exports)
- Modify: `agent-worker/src/agent.ts:119-132` (prompt) and `:395` (`PLANNING_WITHHELD`)

**Interfaces:**
- Consumes: everything from Tasks 3-4; `tool` and `z` as used in `pocketbase-tools.ts`.
- Produces: `function buildVaultOrganizeTools(ctx: ToolsContext): ReturnType<typeof tool>[]`, `const VAULT_READ_TOOL_NAMES: string[]`, `const VAULT_WRITE_TOOL_NAMES: string[]`.

- [ ] **Step 1: Create the tool adapters**

```typescript
// agent-worker/src/tools/vault-organize-tools.ts
/**
 * Agent SDK surface for vault reorganization.
 *
 * Thin adapters only: every one of these calls straight into ../lib/vault-organize.ts
 * and formats the result. Keeping the logic out of here is what lets it be tested
 * without standing up the SDK.
 */
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { textResult, type ToolsContext } from './tool-result.js';
import {
  createVaultFolder,
  materializeDocuments,
  moveVaultItems,
  renameVaultItem,
  trashVaultItems,
  TRASH_FOLDER_NAME,
} from '../lib/vault-organize.js';

/** Render a per-item result list the way the agent reads best: one line each. */
function itemLines(results: Array<{ id: string; name?: string; ok: boolean; error?: string }>): string {
  return results
    .map((r) => (r.ok ? `  ✓ ${r.name ?? r.id}` : `  ✗ ${r.name ?? r.id} — ${r.error ?? 'failed'}`))
    .join('\n');
}

export function buildVaultOrganizeTools(ctx: ToolsContext) {
  const createFolder = tool(
    'create_vault_folder',
    'Create a folder in the case vault. Use this to organize files (e.g. "Pleadings", ' +
      '"Discovery", "Correspondence"), then move files into it with move_vault_items. ' +
      'Safe to call more than once: if a folder with that name already exists under the ' +
      'same parent, its id is returned instead of a duplicate being created.',
    {
      name: z.string().describe('Folder name, e.g. "Discovery".'),
      parentFolderId: z
        .string()
        .optional()
        .describe('Id of the folder to create it inside. Omit to create at the case root.'),
    },
    async (args) => {
      const res = await createVaultFolder(ctx, args);
      if (!res.ok) return textResult(res.error, true);
      return textResult(
        res.created
          ? `Created folder "${res.name}" (folder id: ${res.id}).`
          : `Folder "${res.name}" already exists (folder id: ${res.id}) — reusing it.`,
      );
    },
  );

  const moveItems = tool(
    'move_vault_items',
    'Move one or more files or folders in the case vault into a folder, or back to the ' +
      'case root. Get ids from list_vault. Moving a folder moves everything inside it. ' +
      'Each item is reported individually, so a partial failure is visible.',
    {
      itemIds: z
        .array(z.string())
        .min(1)
        .max(200)
        .describe('Ids of the files and/or folders to move (from list_vault).'),
      destinationFolderId: z
        .string()
        .nullable()
        .optional()
        .describe('Id of the destination folder. Pass null or omit to move to the case root.'),
    },
    async (args) => {
      const res = await moveVaultItems(ctx, args);
      if (!res.ok) return textResult(res.error, true);
      const moved = res.results.filter((r) => r.ok).length;
      return textResult(
        `Moved ${moved} of ${res.results.length} item(s) into ${res.destination}.\n${itemLines(res.results)}`,
        moved === 0,
      );
    },
  );

  const renameItem = tool(
    'rename_vault_item',
    'Rename a file or folder in the case vault. If you leave the file extension off a ' +
      "file's new name it is kept automatically — do not try to strip it.",
    {
      itemId: z.string().describe('Id of the file or folder (from list_vault).'),
      newName: z.string().describe('The new name.'),
    },
    async (args) => {
      const res = await renameVaultItem(ctx, args);
      if (!res.ok) return textResult(res.error, true);
      return textResult(`Renamed to "${res.name}".`);
    },
  );

  const trashItems = tool(
    'trash_vault_items',
    `Remove files or folders from the working vault by moving them into the case's ` +
      `"${TRASH_FOLDER_NAME}" folder. Use this for duplicates, empty placeholders, and ` +
      'anything that does not belong in the case. This is REVERSIBLE and never destroys ' +
      'anything — the user empties or restores from the vault UI. There is no permanent ' +
      'delete available to you, and you should not ask for one.',
    {
      itemIds: z.array(z.string()).min(1).max(200).describe('Ids of the items to move to trash.'),
      reason: z
        .string()
        .optional()
        .describe('Short note on why, e.g. "duplicate of Aman_Ganta_Base_Resume.pdf".'),
    },
    async (args) => {
      const res = await trashVaultItems(ctx, args);
      if (!res.ok) return textResult(res.error, true);
      const moved = res.results.filter((r) => r.ok).length;
      return textResult(
        `Moved ${moved} of ${res.results.length} item(s) to "${TRASH_FOLDER_NAME}" ` +
          `(folder id: ${res.trashFolderId}). Nothing was deleted.\n${itemLines(res.results)}`,
        moved === 0,
      );
    },
  );

  const materialize = tool(
    'materialize_document',
    'Download the ORIGINAL file(s) of one or more vault documents into your workspace at ' +
      'case/files/ and return their paths, so you can work on the real file with Bash, ' +
      'python, or the Read tool — not just its extracted text. Use this when you need the ' +
      'actual bytes: page ranges from a PDF, a spreadsheet, a zip, an image. For plain ' +
      'reading, case/*.txt and fetch_file_content are cheaper.',
    {
      documentIds: z
        .array(z.string())
        .min(1)
        .max(50)
        .describe('Ids of the documents to download (from list_vault).'),
    },
    async (args) => {
      const res = await materializeDocuments(ctx, args);
      if (!res.ok) return textResult(res.error, true);
      const lines = res.files.map((f) =>
        f.path ? `  ✓ ${f.name} → ${f.path}` : `  ✗ ${f.name} — ${f.error ?? 'failed'}`,
      );
      const ok = res.files.filter((f) => f.path).length;
      return textResult(`Materialized ${ok} of ${res.files.length} file(s).\n${lines.join('\n')}`, ok === 0);
    },
    { annotations: { readOnlyHint: true } },
  );

  return [createFolder, moveItems, renameItem, trashItems, materialize];
}

/** Mutating tools — withheld during a plan-first (read-only) turn. */
export const VAULT_WRITE_TOOL_NAMES = [
  'mcp__councilgpt__create_vault_folder',
  'mcp__councilgpt__move_vault_items',
  'mcp__councilgpt__rename_vault_item',
  'mcp__councilgpt__trash_vault_items',
];

/** Read-only tools from this module — always available. */
export const VAULT_READ_TOOL_NAMES = ['mcp__councilgpt__materialize_document'];
```

- [ ] **Step 2: Register them in the MCP server**

In `agent-worker/src/tools/pocketbase-tools.ts`, add to the imports:

```typescript
import {
  buildVaultOrganizeTools,
  VAULT_READ_TOOL_NAMES,
  VAULT_WRITE_TOOL_NAMES,
} from './vault-organize-tools.js';
```

Replace the `createSdkMcpServer` call (currently lines 592-597) with:

```typescript
  return createSdkMcpServer({
    name: 'councilgpt',
    version: '0.1.0',
    tools: [
      listVault,
      searchCaseFiles,
      fetchFileContent,
      saveToVault,
      openDocumentForEditing,
      saveDocumentEdits,
      presentPlan,
      ...buildVaultOrganizeTools(ctx),
    ],
  });
```

Replace the `POCKETBASE_TOOL_NAMES` export (currently lines 600-607) with:

```typescript
/** Fully-qualified tool names for the allowlist (mcp__<server>__<tool>). */
export const POCKETBASE_TOOL_NAMES = [
  'mcp__councilgpt__list_vault',
  'mcp__councilgpt__search_case_files',
  'mcp__councilgpt__fetch_file_content',
  'mcp__councilgpt__save_to_vault',
  'mcp__councilgpt__open_document_for_editing',
  'mcp__councilgpt__save_document_edits',
  ...VAULT_READ_TOOL_NAMES,
  ...VAULT_WRITE_TOOL_NAMES,
];

export { VAULT_READ_TOOL_NAMES, VAULT_WRITE_TOOL_NAMES };
```

- [ ] **Step 3: Withhold the mutating tools during a planning turn**

In `agent-worker/src/agent.ts`, extend the import on line 17:

```typescript
import {
  buildPocketBaseMcpServer,
  POCKETBASE_TOOL_NAMES,
  PLAN_TOOL_NAME,
  VAULT_WRITE_TOOL_NAMES,
  type ToolsContext,
} from './tools/pocketbase-tools.js';
```

Replace line 395:

```typescript
  const PLANNING_WITHHELD = new Set([
    'Write',
    'Edit',
    'Bash',
    'mcp__councilgpt__save_to_vault',
    // A plan-first turn is research only. Reorganizing the vault before the user
    // has approved the plan is exactly the surprise this mode exists to prevent.
    ...VAULT_WRITE_TOOL_NAMES,
  ]);
```

- [ ] **Step 4: Tell the agent the vault is writable**

In `agent-worker/src/agent.ts`, in the `# TOOLS & WORKING STYLE` block, insert after the bullet ending "never assume it is empty." (line 127):

```
- You CAN reorganize the vault, not just read it. create_vault_folder makes a folder,
  move_vault_items moves files or whole folders into one, rename_vault_item renames,
  and trash_vault_items removes clutter — duplicates, empty placeholders, files that
  do not belong — by moving it into the case's "_Trash" folder. Trashing is reversible
  and there is no permanent delete; never tell the user you cannot restructure the
  vault, and never ask them to do it by hand in the UI.
- materialize_document downloads a document's ORIGINAL file into case/files/ so you
  can run real tools over it (python, pdftotext, unzip). Use it when extracted text
  is not enough.
```

- [ ] **Step 5: Verify**

Run: `cd agent-worker && npx tsc --noEmit && npm test`
Expected: typecheck clean, all tests pass.

- [ ] **Step 6: Commit**

```bash
git add agent-worker/src/tools/vault-organize-tools.ts agent-worker/src/tools/pocketbase-tools.ts agent-worker/src/agent.ts
git commit -m "feat(agent): expose vault organization tools and withhold them while planning"
```

---

## Task 6: Expand folder attachments and pre-stage bytes

**Files:**
- Modify: `agent-worker/src/lib/message-attachments.ts` (the `prepareAttachments` loop, lines 136-231)
- Modify: `agent-worker/src/lib/case-workspace.ts:179-205` (`describeCaseCorpus`)
- Test: `agent-worker/__tests__/message-attachments.test.ts`

**Interfaces:**
- Consumes: `stageDocument`, `filesDirFor` (Task 2); `config.attachmentStageMaxBytes` (Task 1).
- Produces: `prepareAttachments(pb, inputMessage, opts?: { cwd?: string })` — the existing `PreparedAttachments` gains `stagedPaths: Array<{ name: string; path: string }>`; `export async function expandAttachmentRefs(pb, caseId, refs): Promise<Array<{ id: string; name?: string }>>`.

- [ ] **Step 1: Write the failing tests**

```typescript
// agent-worker/__tests__/message-attachments.test.ts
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
  id, name, parent, caseId: 'case1', fileType: 'folder',
});
const file = (id: string, name: string, parent = '') => ({
  id, name, parent, caseId: 'case1', fileType: 'application/pdf',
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
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd agent-worker && npx vitest run __tests__/message-attachments.test.ts`
Expected: FAIL — `expandAttachmentRefs is not a function`.

- [ ] **Step 3: Implement folder expansion**

In `agent-worker/src/lib/message-attachments.ts`, add to the import block:

```typescript
import { filesDirFor, stageDocument } from './vault-files.js';
```

Add before `prepareAttachments`:

```typescript
/**
 * Resolve attachment references into a flat list of FILE references.
 *
 * A folder reference — which the drawer now lets the user drag as one item —
 * expands to every file beneath it, recursively. Before this, a dropped folder
 * was discarded silently, so a user who dragged "Discovery" onto the chat got
 * nothing and no explanation.
 *
 * Order is preserved and ids are deduplicated, so attaching a folder and one of
 * the files inside it does not send that file twice.
 */
export async function expandAttachmentRefs(
  pb: PocketBase,
  caseId: string | undefined,
  refs: Array<{ id: string; name?: string }>,
): Promise<Array<{ id: string; name?: string }>> {
  const out: Array<{ id: string; name?: string }> = [];
  const seen = new Set<string>();
  let all: any[] | null = null;

  const childrenOf = async (parentId: string): Promise<any[]> => {
    if (!all) {
      try {
        all = await pb.collection('documents').getFullList({
          filter: caseId ? `caseId = "${caseId}"` : '',
          fields: 'id,name,fileType,parent',
          $autoCancel: false,
        });
      } catch {
        all = [];
      }
    }
    return all.filter((d) => String(d.parent ?? '') === parentId);
  };

  const walk = async (id: string, depth: number): Promise<void> => {
    if (depth > 16) return;
    for (const child of await childrenOf(id)) {
      if (child.fileType === 'folder') {
        await walk(child.id, depth + 1);
      } else if (!seen.has(child.id)) {
        seen.add(child.id);
        out.push({ id: child.id, name: child.name });
      }
    }
  };

  for (const ref of refs) {
    if (!ref?.id) continue;
    let doc: any;
    try {
      doc = await pb.collection('documents').getOne(ref.id);
    } catch {
      if (!seen.has(ref.id)) {
        seen.add(ref.id);
        out.push(ref);
      }
      continue;
    }
    if (doc.fileType === 'folder') {
      await walk(ref.id, 0);
    } else if (!seen.has(ref.id)) {
      seen.add(ref.id);
      out.push({ id: ref.id, name: doc.name ?? ref.name });
    }
  }

  // A file reached through an attached folder may also have been attached
  // directly; `seen` already collapsed those, but a direct ref added BEFORE its
  // folder was walked would appear twice in `out` only if ids differed — they
  // cannot, so `out` is already unique by construction.
  return out;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd agent-worker && npx vitest run __tests__/message-attachments.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Pre-stage bytes and report workspace paths**

Change the `PreparedAttachments` interface to add:

```typescript
  /** Files whose ORIGINAL bytes were written into the run workspace. */
  stagedPaths: Array<{ name: string; path: string }>;
```

Change the signature to accept the workspace:

```typescript
export async function prepareAttachments(
  pb: PocketBase,
  inputMessage: any,
  opts: { cwd?: string; caseId?: string } = {},
): Promise<PreparedAttachments> {
  const rawRefs: any[] = Array.isArray(inputMessage?._attachedDocs) ? inputMessage._attachedDocs : [];
  const refs = await expandAttachmentRefs(pb, opts.caseId, rawRefs);

  const stagedPaths: Array<{ name: string; path: string }> = [];
  const stageDir = opts.cwd ? filesDirFor(opts.cwd) : null;
  const stageTaken = new Set<string>();
  let stageBudget = config.attachmentStageMaxBytes;
```

Inside the loop, immediately after the `Candidate` is built and confirmed non-empty (after the `if (c.buffer.byteLength === 0)` guard), insert:

```typescript
    // Put the ORIGINAL file on disk regardless of whether it wins a native/text
    // slot below. What the user dragged in should already be in the agent's
    // sandbox — greppable, unzippable, runnable — not something it has to go and
    // fetch. Failures here are non-fatal: the file is still reachable with
    // materialize_document.
    if (stageDir && stageBudget > 0 && stagedDoc) {
      const staged = await stageDocument(pb, stagedDoc, {
        dir: stageDir,
        taken: stageTaken,
        remainingBytes: stageBudget,
      });
      if (staged.ok) {
        stageBudget -= staged.bytes;
        stagedPaths.push({ name: c.name, path: staged.path });
      }
    }
```

To make `stagedDoc` available, capture the fetched record in the `try` block that currently builds the candidate — change

```typescript
      const doc: any = await pb.collection('documents').getOne(ref.id);
      if (doc.fileType === 'folder') continue;
```

to

```typescript
      const doc: any = await pb.collection('documents').getOne(ref.id);
      // Folders were expanded away by expandAttachmentRefs; anything still
      // marked as one is bad data.
      if (doc.fileType === 'folder') continue;
      stagedDoc = doc;
```

declaring `let stagedDoc: any = null;` immediately before the `try`.

Finally, extend the returned `textSection` so the agent is told where the files are, and return `stagedPaths`:

```typescript
  const pathSection = stagedPaths.length
    ? `The original file(s) are on disk in your workspace — read, grep, or run tools over them directly:\n` +
      stagedPaths.map((p) => `  ${p.path}   (${p.name})`).join('\n')
    : '';

  const textSection = [
    textBlocks.length
      ? `The user attached the following file(s) to their message. Here is the extracted content of each — treat it as the actual document:\n\n${textBlocks.join('\n\n')}`
      : '',
    pathSection,
  ]
    .filter(Boolean)
    .join('\n\n');

  if (stageDir && stageBudget <= 0) {
    notes.push(
      'Some attachments were not written to the workspace (byte budget reached) — call materialize_document with their ids if you need the original files.',
    );
  }

  return { blocks, textSection, notes, stagedPaths };
```

- [ ] **Step 6: Pass the workspace through at the call site**

Find the `prepareAttachments(` call (in `agent-worker/src/server.ts` or `agent.ts` — locate with `grep -rn "prepareAttachments(" agent-worker/src`) and pass the run's workspace and case id:

```typescript
const prepared = await prepareAttachments(userPb, inputMessage, {
  cwd: workspace.cwd,
  caseId: run.case_id,
});
```

Use whatever local variable names already hold the workspace and run at that call site.

- [ ] **Step 7: Document `case/files/` in the workspace description**

In `agent-worker/src/lib/case-workspace.ts`, in `describeCaseCorpus`, change the `lines` array to include a `case/files/` row directly after the `case/*.txt` row:

```typescript
    `  case/*.txt          extracted text, one file per document (${result.withText} available)`,
    `  case/files/         ORIGINAL files (only those attached to this message, plus any you materialize)`,
```

and append, before the `return`:

```typescript
  lines.push(
    ``,
    `Need the real file rather than its text — page ranges from a PDF, a spreadsheet,`,
    `a zip? Call materialize_document with the document id; it lands in case/files/.`,
  );
```

- [ ] **Step 8: Verify**

Run: `cd agent-worker && npx tsc --noEmit && npm test`
Expected: typecheck clean, all tests pass.

- [ ] **Step 9: Commit**

```bash
git add agent-worker/src/lib/message-attachments.ts agent-worker/src/lib/case-workspace.ts agent-worker/__tests__/message-attachments.test.ts agent-worker/src/server.ts
git commit -m "feat(agent): expand dropped folders and pre-stage attachments into the sandbox"
```

---

## Task 7: `useVaultRealtime` hook

**Files:**
- Create: `hooks/use-vault-realtime.ts`

**Interfaces:**
- Consumes: `pb` from `@/lib/pocketbase`.
- Produces: `function useVaultRealtime(caseId: string | undefined, onChange: () => void, opts?: { enabled?: boolean }): Set<string>`

- [ ] **Step 1: Write the hook**

```typescript
// hooks/use-vault-realtime.ts
"use client"

/**
 * Keep a vault view honest while someone else is changing it.
 *
 * Both the files drawer and the vault page used to fetch once and then go stale:
 * a folder the assistant created, or a file a collaborator uploaded, stayed
 * invisible until the view was closed and reopened. This subscribes to the
 * `documents` collection for one case and drives the caller's OWN refetch.
 *
 * Refetching through the caller's existing load path — rather than patching rows
 * in place — is deliberate. The vault table carries selection, sorting and
 * optimistic-delete state that surgical row patching would fight with, and the
 * debounce means an agent moving five files costs about one refetch, not five.
 */

import { useEffect, useRef, useState } from "react"
import pb from "@/lib/pocketbase"

/** How long a changed row stays highlighted. */
const HIGHLIGHT_MS = 1600

/** Coalescing window for bursts of writes (an agent moving a batch of files). */
const DEBOUNCE_MS = 250

export function useVaultRealtime(
  caseId: string | undefined,
  onChange: () => void,
  opts: { enabled?: boolean } = {}
): Set<string> {
  const enabled = opts.enabled ?? true
  const [changedIds, setChangedIds] = useState<Set<string>>(() => new Set())

  // Held in a ref so callers don't have to memoize their refetch to avoid
  // tearing down and re-establishing the subscription on every render.
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (!enabled || !caseId) return

    let cancelled = false
    let unsubscribe: (() => void) | null = null
    let debounce: ReturnType<typeof setTimeout> | null = null
    const expiries: Array<ReturnType<typeof setTimeout>> = []

    pb.collection("documents")
      .subscribe(
        "*",
        (event: { action: string; record?: { id?: string } }) => {
          if (cancelled) return
          const id = event.record?.id
          if (!id) return

          setChangedIds((prev) => {
            const next = new Set(prev)
            next.add(id)
            return next
          })
          expiries.push(
            setTimeout(() => {
              if (cancelled) return
              setChangedIds((prev) => {
                if (!prev.has(id)) return prev
                const next = new Set(prev)
                next.delete(id)
                return next
              })
            }, HIGHLIGHT_MS)
          )

          if (debounce) clearTimeout(debounce)
          debounce = setTimeout(() => {
            if (!cancelled) onChangeRef.current()
          }, DEBOUNCE_MS)
        },
        { filter: `caseId="${caseId}"` }
      )
      .then((unsub) => {
        // subscribe() resolves asynchronously — if the effect was already torn
        // down we'd otherwise leak a live subscription for a case nobody is
        // looking at.
        if (cancelled) unsub()
        else unsubscribe = unsub
      })
      .catch((error) => console.error("Failed to subscribe to vault changes:", error))

    return () => {
      cancelled = true
      if (debounce) clearTimeout(debounce)
      expiries.forEach(clearTimeout)
      unsubscribe?.()
    }
  }, [caseId, enabled])

  return changedIds
}
```

- [ ] **Step 2: Verify it typechecks**

Run: `npx tsc --noEmit`
Expected: no errors referencing `hooks/use-vault-realtime.ts`.

- [ ] **Step 3: Commit**

```bash
git add hooks/use-vault-realtime.ts
git commit -m "feat(vault): add useVaultRealtime for live document updates"
```

---

## Task 8: Files drawer — tree, multi-select, folder drag, realtime

The largest task. `components/files-drawer.tsx` goes from a flat breadcrumb list to a lazy tree with selection.

**Files:**
- Modify: `components/files-drawer.tsx` (substantial rewrite of the body; helpers at the top of the file are kept)

**Interfaces:**
- Consumes: `useVaultRealtime` (Task 7).
- Produces: the `application/x-lisa-doc` drag payload is now `Array<{ id: string; name: string; fileType: string }>` — Task 10 consumes this.

- [ ] **Step 1: Extend the row type and add tree state**

Replace the `DrawerDoc` interface with:

```typescript
interface DrawerDoc {
  id: string
  name: string
  file: string
  fileType: string
  docKind?: string
  parent?: string
  created: string
}

/** One row of the flattened tree, with the depth needed to indent it. */
interface TreeRow {
  doc: DrawerDoc
  depth: number
}
```

Replace the `folderId` / `path` / `items` state with:

```typescript
  const [query, setQuery] = useState("")
  const [childrenByParent, setChildrenByParent] = useState<Record<string, DrawerDoc[]>>({})
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [loadingParents, setLoadingParents] = useState<Set<string>>(() => new Set())
  const [searchResults, setSearchResults] = useState<DrawerDoc[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [loading, setLoading] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const lastClickedRef = useRef<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
```

Update the case-change reset effect to clear all of it:

```typescript
  useEffect(() => {
    setChildrenByParent({})
    setExpanded(new Set())
    setSelectedIds(new Set())
    setQuery("")
  }, [selectedCase?.id])
```

- [ ] **Step 2: Replace `loadItems` with a per-parent loader**

```typescript
  const ROOT = ""

  /** Fetch one level of the tree. Folders sort before files, then by name. */
  const loadChildren = useCallback(
    async (parentId: string) => {
      if (!selectedCase) return
      setLoadingParents((prev) => new Set(prev).add(parentId))
      try {
        const filter =
          parentId === ROOT
            ? `caseId="${selectedCase.id}" && (parent="" || parent=null)`
            : `caseId="${selectedCase.id}" && parent="${parentId}"`
        const res = await pb.collection("documents").getList<DrawerDoc>(1, 200, { filter, sort: "name" })
        const sorted = [...res.items].sort((a, b) => {
          if ((a.fileType === "folder") !== (b.fileType === "folder")) {
            return a.fileType === "folder" ? -1 : 1
          }
          return a.name.localeCompare(b.name)
        })
        setChildrenByParent((prev) => ({ ...prev, [parentId]: sorted }))
      } catch (error) {
        console.error("Failed to load vault level:", error)
        setChildrenByParent((prev) => ({ ...prev, [parentId]: [] }))
      } finally {
        setLoadingParents((prev) => {
          const next = new Set(prev)
          next.delete(parentId)
          return next
        })
      }
    },
    [selectedCase]
  )

  /** Reload every level currently on screen — the realtime refetch path. */
  const reloadTree = useCallback(async () => {
    const parents = new Set<string>([ROOT, ...expanded])
    await Promise.all([...parents].map((p) => loadChildren(p)))
  }, [expanded, loadChildren])

  const runSearch = useCallback(async () => {
    if (!selectedCase) return
    const q = query.trim()
    if (q.length < 2) return
    setLoading(true)
    try {
      const safe = q.replace(/"/g, "")
      const res = await pb.collection("documents").getList<DrawerDoc>(1, 50, {
        filter: `caseId="${selectedCase.id}" && name~"${safe}" && fileType!="folder"`,
        sort: "-updated",
      })
      setSearchResults(res.items)
    } catch (error) {
      console.error("Failed to search vault:", error)
      setSearchResults([])
    } finally {
      setLoading(false)
    }
  }, [selectedCase, query])
```

Replace the load effect:

```typescript
  useEffect(() => {
    if (!open) return
    if (isSearching) {
      const t = setTimeout(runSearch, 250)
      return () => clearTimeout(t)
    }
    void loadChildren(ROOT)
  }, [open, isSearching, runSearch, loadChildren])
```

- [ ] **Step 3: Flatten the tree for rendering**

```typescript
  const rows: TreeRow[] = React.useMemo(() => {
    if (isSearching) return searchResults.map((doc) => ({ doc, depth: 0 }))
    const out: TreeRow[] = []
    const walk = (parentId: string, depth: number) => {
      for (const doc of childrenByParent[parentId] ?? []) {
        out.push({ doc, depth })
        if (doc.fileType === "folder" && expanded.has(doc.id)) walk(doc.id, depth + 1)
      }
    }
    walk(ROOT, 0)
    return out
  }, [isSearching, searchResults, childrenByParent, expanded])
```

- [ ] **Step 4: Expand/collapse and selection**

```typescript
  const toggleExpanded = useCallback(
    (doc: DrawerDoc) => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(doc.id)) {
          next.delete(doc.id)
        } else {
          next.add(doc.id)
          if (!childrenByParent[doc.id]) void loadChildren(doc.id)
        }
        return next
      })
    },
    [childrenByParent, loadChildren]
  )

  /** Checkbox click. Shift extends from the last clicked row over what's visible. */
  const toggleSelected = useCallback(
    (id: string, shiftKey: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        const anchor = lastClickedRef.current
        if (shiftKey && anchor) {
          const ids = rows.map((r) => r.doc.id)
          const from = ids.indexOf(anchor)
          const to = ids.indexOf(id)
          if (from !== -1 && to !== -1) {
            const [lo, hi] = from < to ? [from, to] : [to, from]
            for (let i = lo; i <= hi; i++) next.add(ids[i])
            return next
          }
        }
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      lastClickedRef.current = id
    },
    [rows]
  )
```

- [ ] **Step 5: Drag payload — selection-aware, folders included**

```typescript
  /**
   * Dragging a row that is part of the selection drags the whole selection;
   * dragging one that isn't drags only it and replaces the selection, matching
   * Finder and Explorer. Folders travel as a single reference — the worker
   * expands them (expandAttachmentRefs), so dropping a 40-file folder does not
   * fire 40 client queries.
   */
  const handleRowDragStart = useCallback(
    (e: React.DragEvent, doc: DrawerDoc) => {
      let payload: Array<{ id: string; name: string; fileType: string }>
      if (selectedIds.has(doc.id) && selectedIds.size > 1) {
        const byId = new Map(rows.map((r) => [r.doc.id, r.doc]))
        payload = [...selectedIds]
          .map((id) => byId.get(id))
          .filter((d): d is DrawerDoc => Boolean(d))
          .map((d) => ({ id: d.id, name: d.name, fileType: d.fileType }))
      } else {
        setSelectedIds(new Set([doc.id]))
        payload = [{ id: doc.id, name: doc.name, fileType: doc.fileType }]
      }
      e.dataTransfer.setData("application/x-lisa-doc", JSON.stringify(payload))
      e.dataTransfer.setData("text/plain", payload.map((p) => p.name).join(", "))
      e.dataTransfer.effectAllowed = "copy"
    },
    [rows, selectedIds]
  )
```

- [ ] **Step 6: Wire realtime**

Immediately after `reloadTree` is defined:

```typescript
  const changedIds = useVaultRealtime(selectedCase?.id, reloadTree, { enabled: open })
```

with the import:

```typescript
import { useVaultRealtime } from "@/hooks/use-vault-realtime"
```

- [ ] **Step 7: Render the tree rows**

Replace the breadcrumb bar with a selection bar, shown only when something is selected:

```tsx
          {selectedIds.size > 0 && (
            <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-sm">
              <span className="text-muted-foreground">{selectedIds.size} selected</span>
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
                Clear
              </Button>
            </div>
          )}
```

Replace the `<ul>` body with tree rows. The changes from the current row markup: an indent spacer, a chevron toggle for folders, a checkbox, `draggable` unconditionally, and the highlight class.

```tsx
              <ul className="divide-y">
                {rows.map(({ doc: item, depth }) => {
                  const editable = item.fileType !== "folder" && isEditableDoc(item)
                  const isFolder = item.fileType === "folder"
                  return (
                    <li key={item.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        draggable
                        onDragStart={(e) => handleRowDragStart(e, item)}
                        onClick={() => (isFolder ? toggleExpanded(item) : handleFileOpen(item))}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" && e.key !== " ") return
                          e.preventDefault()
                          isFolder ? toggleExpanded(item) : handleFileOpen(item)
                        }}
                        style={{ paddingLeft: `${16 + depth * 16}px` }}
                        className={cn(
                          "group flex w-full cursor-grab items-center gap-2 py-2.5 pr-4 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent active:cursor-grabbing",
                          selectedIds.has(item.id) && "bg-accent/60",
                          changedIds.has(item.id) && "bg-primary/10"
                        )}
                      >
                        <input
                          type="checkbox"
                          draggable={false}
                          checked={selectedIds.has(item.id)}
                          aria-label={`Select ${item.name}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleSelected(item.id, e.shiftKey)
                          }}
                          onChange={() => {}}
                          className="size-4 shrink-0 accent-primary"
                        />
                        {isFolder && !isSearching ? (
                          <ChevronRightIcon
                            className={cn(
                              "size-3.5 shrink-0 text-muted-foreground transition-transform",
                              expanded.has(item.id) && "rotate-90"
                            )}
                          />
                        ) : (
                          <span className="size-3.5 shrink-0" />
                        )}
                        <FileTypeIcon fileType={item.fileType} name={item.name} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{item.name}</div>
                          {!isFolder && (
                            <div className="truncate text-xs text-muted-foreground">
                              {getTypeLabel(item.fileType, item.name)} ·{" "}
                              {formatDistanceToNow(new Date(item.created), { addSuffix: true })}
                            </div>
                          )}
                        </div>
                        {loadingParents.has(item.id) && (
                          <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                        )}
                        {editable && (
                          <button
                            type="button"
                            aria-label={`Edit ${item.name}`}
                            disabled={editingId === item.id}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleEditFile(item)
                            }}
                            className="hidden shrink-0 rounded p-1.5 text-muted-foreground hover:bg-background hover:text-foreground group-hover:flex group-focus-visible:flex"
                          >
                            {editingId === item.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <PenLine className="size-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
```

The empty state becomes `rows.length === 0`, and the loading spinner condition becomes `loading || (!isSearching && loadingParents.has(ROOT) && rows.length === 0)`.

- [ ] **Step 8: Upload target**

`runUpload` previously used `folderId` as the destination. With no breadcrumb there is no "current folder", so uploads go to the case root and the user moves them afterwards — or into the single selected folder when exactly one is selected:

```typescript
  const uploadTargetId = React.useMemo(() => {
    if (selectedIds.size !== 1) return null
    const only = rows.find((r) => r.doc.id === [...selectedIds][0])
    return only?.doc.fileType === "folder" ? only.doc.id : null
  }, [rows, selectedIds])
```

Use `uploadTargetId` where `folderId` was passed to `uploadWithFolders`, and replace `loadItems()` in the `finally` block with `void reloadTree()`.

- [ ] **Step 9: Verify**

Run: `npx tsc --noEmit && npx eslint components/files-drawer.tsx`
Expected: clean.

- [ ] **Step 10: Commit**

```bash
git add components/files-drawer.tsx
git commit -m "feat(files): tree view, multi-select and live updates in the files drawer"
```

---

## Task 9: Vault page and table go live

**Files:**
- Modify: `app/dashboard/[caseId]/vault/page.tsx`
- Modify: `components/vault-table.tsx`

**Interfaces:**
- Consumes: `useVaultRealtime` (Task 7).
- Produces: `VaultTable` accepts an optional `changedIds?: Set<string>` prop.

- [ ] **Step 1: Subscribe on the vault page**

Add the import:

```typescript
import { useVaultRealtime } from "@/hooks/use-vault-realtime"
```

After `getDocuments` is defined (it is a `useCallback`, so this is safe anywhere below it):

```typescript
  // Live vault: the assistant reorganizing files, or a collaborator uploading,
  // must show up without a manual refresh. Refetch through getDocuments — the
  // same path the refresh button uses — so the table's selection and sort state
  // is preserved rather than bypassed.
  const changedIds = useVaultRealtime(selectedCase?.id, () =>
    getDocuments(0, searchParams.get("folder"))
  )
```

- [ ] **Step 2: Pass it to the table**

At the `<VaultTable ... />` usage (near `onRefresh={() => getDocuments(0, searchParams.get('folder'))}`, `page.tsx:1134`), add:

```tsx
                  changedIds={changedIds}
```

- [ ] **Step 3: Accept and apply the prop in the table**

In `components/vault-table.tsx`, add `changedIds?: Set<string>` to the component's props interface and destructure it with a default:

```typescript
  changedIds = EMPTY_CHANGED,
```

with a module-level constant so the default is referentially stable:

```typescript
const EMPTY_CHANGED: Set<string> = new Set()
```

On the `<TableRow>` element, add the highlight to its existing `className` via `cn(...)`:

```tsx
                className={cn(
                  /* existing classes stay exactly as they are */
                  changedIds.has(row.original.id) && "bg-primary/10 transition-colors"
                )}
```

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit && npx eslint "app/dashboard/[caseId]/vault/page.tsx" components/vault-table.tsx`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add "app/dashboard/[caseId]/vault/page.tsx" components/vault-table.tsx
git commit -m "feat(vault): live document updates on the vault page"
```

---

## Task 10: Assistant chat accepts multi-item and folder drops

**Files:**
- Modify: `components/assistant-chat.tsx:1302-1340` (drop handler), `:817` (cap), and the `attachedDocs` state type at `:1280`

**Interfaces:**
- Consumes: the array `application/x-lisa-doc` payload (Task 8).
- Produces: `attachedDocs: { id: string; name: string; fileType?: string }[]` sent to `/api/assistant`.

- [ ] **Step 1: Widen the attached-doc type**

Change the state and ref declarations:

```typescript
  type AttachedDoc = { id: string; name: string; fileType?: string }
  const [attachedDocs, setAttachedDocs] = useState<AttachedDoc[]>([]);
  const attachedDocsRef = useRef<AttachedDoc[]>([]);
```

- [ ] **Step 2: Parse both payload shapes and apply the folder exemption**

Replace the body of the drop handler that reads `application/x-lisa-doc` (currently around line 1317) with:

```typescript
    const raw = e.dataTransfer.getData('application/x-lisa-doc');
    if (!raw) return;

    // The files drawer now sends an ARRAY (multi-select and folders). Older
    // surfaces may still send a single object — accept both.
    let dropped: AttachedDoc[];
    try {
      const parsed = JSON.parse(raw);
      dropped = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return;
    }
    dropped = dropped.filter((d) => d && typeof d.id === 'string');
    if (!dropped.length) return;

    const existing = attachedDocsRef.current;
    const seen = new Set(existing.map((d) => d.id));
    const fresh = dropped.filter((d) => !seen.has(d.id));
    if (!fresh.length) {
      toast.info('Already attached');
      return;
    }

    // The cap bounds LOOSE FILES only. A folder is one chip however many files it
    // holds — the worker expands it (expandAttachmentRefs) and the native/text
    // budgets bound the cost there, so chip count is the wrong place to limit it.
    const looseCount = (docs: AttachedDoc[]) => docs.filter((d) => d.fileType !== 'folder').length;
    const accepted: AttachedDoc[] = [];
    let loose = looseCount(existing);
    let dropCount = 0;
    for (const doc of fresh) {
      if (doc.fileType === 'folder') {
        accepted.push(doc);
        continue;
      }
      if (loose >= MAX_ATTACHED_DOCS) {
        dropCount++;
        continue;
      }
      accepted.push(doc);
      loose++;
    }

    if (dropCount > 0) {
      toast.warning(
        `Attached ${accepted.length} — ${dropCount} skipped (max ${MAX_ATTACHED_DOCS} loose files; drag a folder instead to attach more at once)`,
      );
    }
    if (!accepted.length) return;

    const next = [...existing, ...accepted];
    attachedDocsRef.current = next;
    setAttachedDocs(next);
```

- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit && npx eslint components/assistant-chat.tsx`
Expected: clean.

- [ ] **Step 4: Manual check**

Start the app, open the files drawer beside the assistant, select three files and a folder, and drag them onto the chat. Expected: four chips, the folder shown as one.

- [ ] **Step 5: Commit**

```bash
git add components/assistant-chat.tsx
git commit -m "feat(chat): accept multi-item and folder drops from the files drawer"
```

---

## Task 11: Full verification

- [ ] **Step 1: Run the agent-worker suite**

Run: `cd agent-worker && npm test`
Expected: all pass, including the three new files.

- [ ] **Step 2: Typecheck the web app**

Run: `npx tsc --noEmit`
Expected: clean. (`npm run build` is known to fail under bun on prosemirror types — a pre-existing lockfile divergence unrelated to this work. Do not treat it as a regression, and do not try to fix it here.)

- [ ] **Step 3: Lint the touched web files**

Run: `npx eslint components/files-drawer.tsx components/vault-table.tsx components/assistant-chat.tsx hooks/use-vault-realtime.ts "app/dashboard/[caseId]/vault/page.tsx"`
Expected: clean.

- [ ] **Step 4: Manual end-to-end**

1. Open a case with a messy vault, open the Files drawer beside the assistant.
2. Ask: "clean up the files and organize them into folders."
3. Expected: folders appear in the drawer as they are created and rows move between them without a refresh, each flashing briefly.
4. Confirm duplicates land in `_Trash` and that nothing was destroyed.
5. Expand a folder in the drawer, select several files plus a folder, drag them onto the chat, and send.
6. Expected: the agent reports reading them and can `ls case/files/`.

- [ ] **Step 5: Commit any fixes and push the branch**

```bash
git status
git push -u origin HEAD
```
