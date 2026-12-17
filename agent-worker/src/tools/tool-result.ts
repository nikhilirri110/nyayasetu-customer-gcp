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
  chatId?: string;
  runId?: string;
  /** Set only on a run the user approved a connected-service action for — binds
   * the connected-services execute tool to that one server-side action. */
  approvedConnectorActionId?: string;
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
