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
import { config } from '../config.js';
import type { ToolsContext } from '../tools/tool-result.js';
import { filesDirFor, stageDocument } from './vault-files.js';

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

  const trashId = trash.id;
  const results: ItemResult[] = ids
    .filter((id) => id === trashId)
    .map((id) => ({ id, name: TRASH_FOLDER_NAME, ok: false, error: 'the trash folder cannot be trashed' }));

  const targets = ids.filter((id) => id !== trashId);
  if (targets.length) {
    const moved = await moveVaultItems(ctx, { itemIds: targets, destinationFolderId: trashId });
    if (!moved.ok) return moved;
    results.push(...moved.results);
  }

  return { ok: true, trashFolderId: trashId, results };
}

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
