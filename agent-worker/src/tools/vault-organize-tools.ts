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
  type ItemResult,
} from '../lib/vault-organize.js';

/** Render a per-item result list the way the agent reads best: one line each. */
function itemLines(results: ItemResult[]): string {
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
