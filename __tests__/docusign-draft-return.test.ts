import { describe, expect, it } from 'vitest';
import { DocusignDraftReturnError, readDocusignDraftReturn } from '@/lib/connectors/docusign-draft-return';

function adminWith(records: Record<string, any>) {
  return {
    collection(name: string) {
      if (name !== 'connector_action_requests') throw new Error(`unexpected collection ${name}`);
      return {
        async getOne(id: string) {
          const record = records[id];
          if (!record) throw new Error('not found');
          return { id, ...record };
        },
      };
    },
  } as any;
}

describe('readDocusignDraftReturn', () => {
  it('returns only a completed unsent DocuSign draft owned by the current user', async () => {
    await expect(readDocusignDraftReturn(adminWith({
      draft123: {
        user: 'user123',
        chat_id: 'chat-abc',
        operation: 'docusign_create_draft',
        status: 'completed',
        action_input: { docusignDraftState: { envelopeId: 'env-1', senderViewUrl: 'https://demo.docusign.net/sender' } },
      },
    }), 'user123', 'draft123')).resolves.toEqual({
      draftRequestId: 'draft123',
      envelopeId: 'env-1',
      senderViewUrl: 'https://demo.docusign.net/sender',
      chatId: 'chat-abc',
    });
  });

  it('hides drafts owned by another user', async () => {
    await expect(readDocusignDraftReturn(adminWith({
      draft123: {
        user: 'someone-else',
        operation: 'docusign_create_draft',
        status: 'completed',
        action_input: { docusignDraftState: { envelopeId: 'env-1' } },
      },
    }), 'user123', 'draft123')).rejects.toMatchObject({
      code: 'not_found',
    } satisfies Partial<DocusignDraftReturnError>);
  });

  it('rejects incomplete or already-sent drafts', async () => {
    await expect(readDocusignDraftReturn(adminWith({
      draft123: {
        user: 'user123',
        operation: 'docusign_create_draft',
        status: 'executing',
      },
    }), 'user123', 'draft123')).rejects.toMatchObject({ code: 'not_ready' });

    await expect(readDocusignDraftReturn(adminWith({
      draft123: {
        user: 'user123',
        operation: 'docusign_create_draft',
        status: 'completed',
        action_input: { docusignDraftState: { envelopeId: 'env-1', sent: true } },
      },
    }), 'user123', 'draft123')).rejects.toMatchObject({ code: 'sent' });
  });
});
