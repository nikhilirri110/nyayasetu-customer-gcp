// (server-only) Running matter tools for spoken surfaces (Nyaya Setu voice in the
// browser, the phone line): the same MCP tool code, in process, as the caller,
// so the matter boundary, ethical walls and audit all apply.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { HttpError } from '@/lib/os/server';
import { buildServer } from '@/app/api/mcp/_lib/tools';
import { callerMatters, matterFor, type Caller } from '@/app/api/mcp/_lib/access';
import { matchMatterByName } from '@/lib/os/matter-archive';
import type { MatterRecord } from '@/lib/os/types';

/**
 * Id, matter number, or a spoken name matched against the lawyer's own matters.
 * Names prefer live matters; an archived one is reached by saying "archived"
 * or when no live matter matches (an explicit id or number always resolves).
 */
export async function resolveMatter(c: Caller, ref: string): Promise<MatterRecord> {
  try { return await matterFor(c, ref); } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 404) throw err;
  }
  // Blocked matters still match by name, so matterFor explains the AI policy instead of "not found".
  const hit = matchMatterByName(await callerMatters(c, { includeArchived: true, includeBlocked: true }), ref);
  if (!hit) throw new HttpError(404, `No matter of yours matches "${ref}".`);
  if ('ambiguous' in hit) {
    throw new HttpError(409, `More than one matter matches "${ref}": ${hit.ambiguous.slice(0, 4).map((m) => `${m.name} (${m.number})`).join('; ')}. Ask which one.`);
  }
  return matterFor(c, hit.match.id);
}

/** Call one MCP tool as the caller; returns spoken-friendly text (no links or record ids). */
export async function callMcpTool(c: Caller, origin: string, name: string, args: Record<string, unknown>, timeoutMs = 60_000): Promise<{ text: string; isError: boolean }> {
  const server = buildServer(c, origin);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'lisa-voice', version: '1.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const out: any = await client.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs });
    const text = (out.content || []).filter((x: any) => x.type === 'text').map((x: any) => x.text).join('\n');
    // Voice speaks plain text: drop links and ids the model would read aloud.
    return { text: text.replace(/https?:\/\/\S+/g, '').replace(/\bid [a-z0-9]{15}\b ?·? ?/g, ''), isError: !!out.isError };
  } finally {
    void client.close().catch(() => {});
    void server.close().catch(() => {});
  }
}
