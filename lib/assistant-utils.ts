import PocketBase from 'pocketbase';
import type { UIMessage } from 'ai';

export const pocketbaseUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com';

export function safeParseJSON(input: unknown): unknown | null {
  if (typeof input === 'string') {
    try {
      return JSON.parse(input);
    } catch {
      return null;
    }
  }
  return input || null;
}

/**
 * Why a chat id failed to resolve. The two cases need opposite handling:
 *
 * - `not-found`: an authenticated read came back 404/403 — the record is gone
 *   (deleted chat, stale bookmark, an id from a different environment).
 *   Retrying never helps.
 * - `no-access`: the same answer, but the caller carried no token. PocketBase
 *   returns 404 for a record its view rule rejects, so an anonymous read cannot
 *   tell "deleted" from "not yours" — and server components here read
 *   anonymously whenever the `pb_auth` cookie is absent. Saying "deleted" would
 *   be a confident lie about an intact chat.
 * - `unavailable`: PocketBase is down, unreachable, or the token expired. The
 *   chat may be perfectly intact, so we must never tell the user it was deleted.
 */
export type ChatAccessFailure = 'not-found' | 'no-access' | 'unavailable';

export class ChatAccessError extends Error {
  readonly kind: ChatAccessFailure;
  readonly chatId: string;
  constructor(chatId: string, kind: ChatAccessFailure, cause?: unknown) {
    super(
      kind === 'not-found'
        ? `Chat not found for identifier: ${chatId}`
        : `Chat ${chatId} is temporarily unavailable: ${(cause as any)?.message || cause}`,
    );
    this.name = 'ChatAccessError';
    this.kind = kind;
    this.chatId = chatId;
    (this as any).cause = cause;
  }
}

export function classifyChatError(err: unknown, authenticated = true): ChatAccessFailure {
  const status = (err as any)?.status ?? (err as any)?.originalError?.status;
  // 404 covers both "deleted" and "view rule says no"; 403 is an outright deny.
  // Everything else — 0 (network), 401 (stale token), 5xx — is transient.
  if (status !== 404 && status !== 403) return 'unavailable';
  return authenticated ? 'not-found' : 'no-access';
}

export async function resolveChatRecordId(pb: PocketBase, chatIdOrRecordId: string): Promise<string> {
  try {
    const rec = await pb.collection('chats').getOne(chatIdOrRecordId);
    if (rec?.id) return rec.id;
    throw new ChatAccessError(chatIdOrRecordId, 'not-found');
  } catch (e) {
    if (e instanceof ChatAccessError) throw e;
    throw new ChatAccessError(chatIdOrRecordId, classifyChatError(e, Boolean(pb?.authStore?.isValid)), e);
  }
}

export type ChatPageMetadata = {
  assist: true;
  files: number;
  sourceCount: number;
  created: string | null;
  caseId: string | null;
  caseSearchEnabled: boolean;
  /** v3 per-chat assistant mode (chats.assistant_mode). */
  assistantMode: 'quick' | 'standard' | 'deep';
};

export type ChatMetadataResult =
  | { status: 'ok'; title: string | null; metadata: ChatPageMetadata }
  | { status: ChatAccessFailure };

/**
 * Load the header/context data for a chat page, reporting *why* it failed so
 * the page can show a real "this chat is gone" state instead of rendering an
 * empty chat that silently rejects the first message with a 404.
 */
export async function loadChatMetadata(pb: PocketBase, chatId: string): Promise<ChatMetadataResult> {
  let chatRecord: any;
  try {
    // The chat id IS the PocketBase record id (see /api/assistant/create), so
    // fetch it directly rather than resolving and then re-fetching the record.
    chatRecord = await pb.collection('chats').getOne(chatId);
  } catch (err) {
    const kind = classifyChatError(err, Boolean(pb?.authStore?.isValid));
    // A missing chat is an ordinary outcome, not a server fault — don't page
    // anyone over a stale bookmark. The other two are worth a log line.
    if (kind !== 'not-found') {
      console.warn(`loadChatMetadata: chat ${chatId} ${kind}:`, (err as any)?.message || err);
    }
    return { status: kind };
  }
  const chatRecordId = chatRecord.id;

  // A failed source count degrades a badge, not the conversation — never let it
  // turn a readable chat into an error page.
  let sourceCount = 0;
  try {
    const messages = await pb.collection('chat_messages').getList(1, 100, {
      filter: `chat_id = "${chatRecordId}"`,
    });
    for (const msg of messages.items) {
      const contentJson = safeParseJSON(msg.content_json);
      if (contentJson && typeof contentJson === 'object' && Array.isArray((contentJson as any).parts)) {
        sourceCount += (contentJson as any).parts.filter((p: any) => p?.type === 'source-url').length;
      }
    }
  } catch {
    // Ignore errors in counting sources
  }

  return {
    status: 'ok',
    title: chatRecord.metadata?.title || null,
    metadata: {
      assist: true,
      files: chatRecord.metadata?.files || 0,
      sourceCount,
      created: chatRecord.created ?? null,
      caseId: chatRecord.caseId || null,
      caseSearchEnabled: chatRecord.case_search_enabled === true,
      // v3: per-chat assistant mode (quick | standard | deep); worker default is standard.
      assistantMode: (['quick', 'standard', 'deep'] as const).includes(chatRecord.assistant_mode)
        ? (chatRecord.assistant_mode as 'quick' | 'standard' | 'deep')
        : 'standard',
    },
  };
}

/**
 * Reconstruct parts from their persisted JSON form back into the shapes
 * that the AI SDK UI and assistant-chat.tsx expect.
 *
 * - Tool parts stored as `{ type: 'tool-persist', toolType, ... }` are
 *   restored to `{ type: 'tool-<name>', state, input, output, ... }`.
 * - All other part types (text, reasoning, file, image, source-url) pass through.
 */
function hydratePersistedParts(rawParts: any[]): any[] {
  return rawParts.map((p: any) => {
    if (p.type === 'tool-persist') {
      // Reconstruct to the ToolUIPart / DynamicToolUIPart shape
      const restored: any = {
        type: p.toolType || 'dynamic-tool', // e.g. "tool-web_search" or "tool-litigation_agent"
        toolName: p.toolName,
        toolCallId: p.toolCallId || `persisted-${Date.now()}`,
        state: p.state || 'output-available',
        input: p.input,
      };
      if (p.state === 'output-error') {
        restored.errorText = p.errorText || 'An error occurred';
      } else {
        restored.output = p.output;
      }
      return restored;
    }
    return p;
  });
}

export async function loadChatMessages(pb: PocketBase, chatId: string): Promise<UIMessage[]> {
  try {
    const chatRecordId = await resolveChatRecordId(pb, chatId);
    const messages: UIMessage[] = [];
    let page = 1;

    while (true) {
      const list = await pb.collection('chat_messages').getList(page, 100, {
        filter: `chat_id = "${chatRecordId}"`,
        sort: 'created',
      });

      if (!list.items.length) break;

      for (const r of list.items) {
        const contentJson = safeParseJSON(r.content_json);

        let parts =
          contentJson && typeof contentJson === 'object' && Array.isArray((contentJson as any).parts)
            ? (contentJson as any).parts
            : [{ type: 'text', text: r.content }];

        // Hydrate persisted tool parts back to their UI format
        parts = hydratePersistedParts(parts);

        // Carry the persisted token usage (raw Anthropic shape: input_tokens,
        // output_tokens, cache_read_input_tokens, cache_creation_input_tokens,
        // plus model/cost) into message metadata so the context meter can show an
        // accurate measurement instead of estimating from text length.
        const usage =
          r.usage && typeof r.usage === 'string' ? safeParseJSON(r.usage) : r.usage;

        messages.push({
          id: r.id,
          role: r.role,
          parts,
          createdAt: r.created,
          ...(usage && typeof usage === 'object' ? { metadata: { usage } } : {}),
        } as unknown as UIMessage);
      }

      if (list.items.length < 100) break;
      page += 1;
    }

    return messages;
  } catch (err: any) {
    console.warn(`loadChatMessages: Could not load messages for ${chatId}:`, err?.message || err);
    return [];
  }
}

/**
 * Save only NEW messages to PocketBase (messages not already in previousMessageIds).
 */
export async function saveChatMessages(
  pb: PocketBase,
  chatId: string,
  messages: UIMessage[],
  previousMessageIds: Set<string>,
  usage?: any,
  modelName?: string,
  cost?: number,
): Promise<void> {
  try {
    const chatRecordId = await resolveChatRecordId(pb, chatId);

    // Only save messages that weren't already in the conversation
    const newMessages = messages.filter((m) => {
      const mid = (m as any).id;
      if (!mid) return true;
      if (typeof mid === 'string' && (mid.startsWith('msg_') || mid.startsWith('rs_'))) return true;
      return !previousMessageIds.has(mid);
    });

    for (const m of newMessages) {
      const role = (m as any).role as string || 'user';
      let rawParts = (m as any).parts ?? [{ type: 'text', text: (m as any).content ?? '' }];

      // Serialize all part types for persistence
      const parts = rawParts
        .filter((p: any) => p && p.type)
        .map((p: any) => {
          const partType = p.type as string;

          // Tool parts (type starts with "tool-"): flatten to a serialisable shape
          if (partType.startsWith('tool-')) {
            return {
              type: 'tool-persist',           // sentinel so we can reconstruct on load
              toolType: partType,              // e.g. "tool-web_search", "tool-litigation_agent"
              toolName: p.toolName,
              toolCallId: p.toolCallId,
              state: p.state,
              input: p.input,
              output: p.state === 'output-available' ? p.output : undefined,
              errorText: p.state === 'output-error' ? p.errorText : undefined,
            };
          }

          // Reasoning parts: keep text, drop providerMetadata
          if (partType === 'reasoning') {
            return { type: 'reasoning', text: p.text || '' };
          }

          // step-start parts: keep metadata
          if (partType === 'step-start') {
            return { type: 'step-start' };
          }

          // Standard parts (text, file, image, source-url): strip provider metadata
          const { providerMetadata: _, id: __, ...rest } = p;
          return rest;
        })
        .filter((p: any) => {
          // Drop empty text parts but keep all other types
          if (p.type === 'text' && !p.text) return false;
          return true;
        });

      if (parts.length === 0) parts.push({ type: 'text', text: '' });
      const contentText = parts
        .filter((p: any) => p.type === 'text')
        .map((p: any) => p.text || '')
        .join('');
      const contentJson = { parts };

      try {
        const createData: any = {
          chat_id: chatRecordId,
          role,
          content: contentText,
          content_json: contentJson,
        };
        if (role === 'assistant' && usage) {
          createData.usage = { ...usage, model: modelName, cost: cost ?? 0 };
        }
        await pb.collection('chat_messages').create(createData);
      } catch (err: any) {
        console.error('saveChatMessages: failed to create message', err?.message || err);
      }
    }
  } catch (err: any) {
    console.error('saveChatMessages: failed to resolve chat or save messages', err?.message || err);
    throw err;
  }
}

/**
 * Set up PocketBase authentication from an Authorization header.
 */
export function setupPocketBaseAuth(pb: PocketBase, authHeader: string | null): void {
  if (!authHeader?.startsWith('Bearer ')) return;

  const token = authHeader.substring(7);
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
      const userId = payload?.id || payload?.sub;
      if (userId) {
        pb.authStore.save(token, { id: userId } as any);
      } else {
        pb.authStore.save(token, null);
      }
    } else {
      pb.authStore.save(token, null);
    }
  } catch (e) {
    pb.authStore.save(token, null);
  }
}

/**
 * Normalize messages so we only send content-carrying parts (text, file, image) to the model.
 * Strips providerMetadata and provider item refs (msg_*, rs_*).
 */
export function normalizeMessagesForModel(messages: UIMessage[]): UIMessage[] {
  return messages.map((m) => {
    const parts = (m as any).parts ?? [{ type: 'text', text: (m as any).content ?? '' }];
    const safeParts = parts
      .filter((p: any) => p && (p.type === 'text' || p.type === 'file' || p.type === 'image'))
      .map((p: any) => {
        const { providerMetadata: _, id: __, ...rest } = p;
        return rest;
      });
    const finalParts = safeParts.length ? safeParts : [{ type: 'text' as const, text: '' }];
    const out = { ...m, parts: finalParts } as UIMessage;
    const mid = (out as any).id;
    if (typeof mid === 'string' && (mid.startsWith('msg_') || mid.startsWith('rs_'))) {
      (out as any).id = undefined;
    }
    return out;
  });
}
