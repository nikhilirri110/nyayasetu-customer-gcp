import { describe, it, expect } from 'vitest';
import {
  ChatAccessError,
  classifyChatError,
  resolveChatRecordId,
  loadChatMetadata,
} from '@/lib/assistant-utils';

/**
 * A chat id in the URL can fail for two very different reasons, and the UI has
 * to tell them apart:
 *
 *   not-found   → the record is gone (deleted chat, stale bookmark, id from a
 *                 different environment) or this user may not see it. Retrying
 *                 will never help; say so and offer a way back.
 *   unavailable → PocketBase is down, unreachable, or erroring. The chat may be
 *                 perfectly fine; do NOT tell the user it was deleted.
 *
 * Before this, both collapsed into an empty chat that looked brand new and
 * rejected the first message with a 404 from POST /api/assistant.
 */

/** Shaped like a PocketBase ClientResponseError. */
function pbError(status: number, message = 'boom') {
  return Object.assign(new Error(message), { status, isAbort: false });
}

/**
 * Minimal PocketBase stand-in: only the calls these helpers make.
 * `authenticated` mirrors pb.authStore.isValid — PocketBase answers 404 (not
 * 403) for a record its view rule rejects, so without a token we cannot tell
 * "deleted" from "not yours to see".
 */
function fakePb(
  handlers: {
    chats?: { getOne?: (id: string) => Promise<any> };
    chat_messages?: { getList?: (page: number, perPage: number, opts: any) => Promise<any> };
  },
  authenticated = true,
) {
  return {
    authStore: { isValid: authenticated, token: authenticated ? 'tok' : '' },
    collection(name: string) {
      const c = (handlers as any)[name];
      if (!c) throw new Error(`unexpected collection: ${name}`);
      return c;
    },
  } as any;
}

describe('classifyChatError', () => {
  it('treats 404 as not-found — the record is gone', () => {
    expect(classifyChatError(pbError(404))).toBe('not-found');
  });

  it('treats 403 as not-found — the caller cannot see it, so retrying is pointless', () => {
    expect(classifyChatError(pbError(403))).toBe('not-found');
  });

  it('treats a network failure (PocketBase status 0) as unavailable, NOT deleted', () => {
    expect(classifyChatError(pbError(0, 'Failed to fetch'))).toBe('unavailable');
  });

  it('treats 5xx as unavailable, NOT deleted', () => {
    expect(classifyChatError(pbError(500))).toBe('unavailable');
    expect(classifyChatError(pbError(502))).toBe('unavailable');
  });

  it('treats 401 as unavailable — an expired token is not a missing chat', () => {
    expect(classifyChatError(pbError(401))).toBe('unavailable');
  });

  it('defaults to unavailable for errors carrying no status', () => {
    expect(classifyChatError(new Error('kaboom'))).toBe('unavailable');
    expect(classifyChatError(undefined)).toBe('unavailable');
  });

  // PocketBase answers 404 for a record its view rule rejects, so an
  // unauthenticated caller cannot distinguish "deleted" from "not yours".
  // Claiming deletion there would be a confident lie about an intact chat.
  it('reports no-access, not not-found, when the caller had no auth token', () => {
    expect(classifyChatError(pbError(404), false)).toBe('no-access');
    expect(classifyChatError(pbError(403), false)).toBe('no-access');
  });

  it('still reports unavailable for transient errors when unauthenticated', () => {
    expect(classifyChatError(pbError(0), false)).toBe('unavailable');
    expect(classifyChatError(pbError(503), false)).toBe('unavailable');
  });
});

describe('resolveChatRecordId', () => {
  it('returns the record id when the chat exists', async () => {
    const pb = fakePb({ chats: { getOne: async (id) => ({ id }) } });
    await expect(resolveChatRecordId(pb, 'abc123')).resolves.toBe('abc123');
  });

  it('throws ChatAccessError{kind:not-found} on a 404, carrying the chat id', async () => {
    const pb = fakePb({ chats: { getOne: async () => { throw pbError(404); } } });
    await expect(resolveChatRecordId(pb, 'yqpz66nkiz082o2')).rejects.toBeInstanceOf(ChatAccessError);
    const err = await resolveChatRecordId(pb, 'yqpz66nkiz082o2').catch((e) => e);
    expect(err.kind).toBe('not-found');
    expect(err.chatId).toBe('yqpz66nkiz082o2');
  });

  it('throws ChatAccessError{kind:unavailable} when PocketBase is unreachable', async () => {
    const pb = fakePb({ chats: { getOne: async () => { throw pbError(0, 'Failed to fetch'); } } });
    const err = await resolveChatRecordId(pb, 'abc123').catch((e) => e);
    expect(err).toBeInstanceOf(ChatAccessError);
    expect(err.kind).toBe('unavailable');
  });
});

describe('loadChatMetadata', () => {
  const chatRecord = {
    id: 'abc123',
    created: '2026-01-09 20:35:39.031Z',
    caseId: 'case_1',
    metadata: { title: 'Contract review', files: 2 },
  };

  it('returns status ok with the chat title, case and source count', async () => {
    const pb = fakePb({
      chats: { getOne: async () => chatRecord },
      chat_messages: {
        getList: async () => ({
          items: [
            { content_json: JSON.stringify({ parts: [{ type: 'text', text: 'hi' }, { type: 'source-url', url: 'a' }] }) },
            { content_json: { parts: [{ type: 'source-url', url: 'b' }, { type: 'source-url', url: 'c' }] } },
          ],
        }),
      },
    });

    const result = await loadChatMetadata(pb, 'abc123');
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.title).toBe('Contract review');
    expect(result.metadata.caseId).toBe('case_1');
    expect(result.metadata.files).toBe(2);
    expect(result.metadata.sourceCount).toBe(3);
    expect(result.metadata.created).toBe(chatRecord.created);
  });

  it('reports not-found for a deleted or stale chat id instead of a blank chat', async () => {
    const pb = fakePb({ chats: { getOne: async () => { throw pbError(404); } } });
    expect((await loadChatMetadata(pb, 'yqpz66nkiz082o2')).status).toBe('not-found');
  });

  it('reports unavailable when PocketBase is down, so we never claim the chat was deleted', async () => {
    const pb = fakePb({ chats: { getOne: async () => { throw pbError(0, 'Failed to fetch'); } } });
    expect((await loadChatMetadata(pb, 'abc123')).status).toBe('unavailable');
  });

  // Guards the live failure mode: server components read PocketBase with no
  // token, and collections whose rules require auth answer 404 for every chat.
  it('reports no-access when the server had no token — an intact chat is not "deleted"', async () => {
    const pb = fakePb({ chats: { getOne: async () => { throw pbError(404); } } }, false);
    expect((await loadChatMetadata(pb, 'abc123')).status).toBe('no-access');
  });

  it('still returns ok when only the source count fails — history matters more than a badge', async () => {
    const pb = fakePb({
      chats: { getOne: async () => chatRecord },
      chat_messages: { getList: async () => { throw pbError(500); } },
    });
    const result = await loadChatMetadata(pb, 'abc123');
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.metadata.sourceCount).toBe(0);
  });

  it('tolerates a chat record with no metadata object', async () => {
    const pb = fakePb({
      chats: { getOne: async () => ({ id: 'abc123', created: '2026-01-09 20:35:39.031Z' }) },
      chat_messages: { getList: async () => ({ items: [] }) },
    });
    const result = await loadChatMetadata(pb, 'abc123');
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.title).toBeNull();
    expect(result.metadata.caseId).toBeNull();
    expect(result.metadata.files).toBe(0);
  });
});
