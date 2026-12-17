import { describe, expect, it, vi, afterEach } from 'vitest';
import { executeGoogleAction } from '../src/connectors/google-api.js';
import { executeMicrosoftAction } from '../src/connectors/microsoft-graph.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const attachment = {
  filename: 'Motion.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  contentBase64: Buffer.from('the document body').toString('base64'),
};

describe('Google email_send attachments', () => {
  it('encodes the attachment into the multipart raw MIME message', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'msg1', threadId: 'thread1' }), { status: 200 }),
    );

    const result = await executeGoogleAction(
      {
        provider: 'google',
        operation: 'email_send',
        input: {
          to: ['client@example.com'],
          cc: [],
          subject: 'Your motion',
          body: 'Please see the attached.',
          attachments: [attachment],
        },
      },
      'token123',
    );

    expect(result).toEqual({ status: 'sent', messageId: 'msg1', threadId: 'thread1' });
    const call = fetchSpy.mock.calls[0];
    expect(String(call[0])).toContain('/messages/send');
    const sentBody = JSON.parse(String((call[1] as RequestInit).body));
    const raw = Buffer.from(sentBody.raw, 'base64url').toString('utf8');
    expect(raw).toContain('Content-Type: multipart/mixed');
    expect(raw).toContain('filename="Motion.docx"');
    expect(raw).toContain(Buffer.from('the document body').toString('base64').slice(0, 20));
  });

  it('sends a plain text message when there are no attachments', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'msg1', threadId: 'thread1' }), { status: 200 }),
    );
    await executeGoogleAction(
      {
        provider: 'google',
        operation: 'email_send',
        input: { to: ['client@example.com'], cc: [], subject: 'Hi', body: 'No attachment here.', attachments: [] },
      },
      'token123',
    );
    const call = fetchSpy.mock.calls[0];
    const sentBody = JSON.parse(String((call[1] as RequestInit).body));
    const raw = Buffer.from(sentBody.raw, 'base64url').toString('utf8');
    expect(raw).toContain('Content-Type: text/plain; charset=UTF-8');
    expect(raw).not.toContain('multipart/mixed');
  });
});

describe('Microsoft email_send / email_create_draft attachments', () => {
  it('sends the attachment as a Graph fileAttachment', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 202 }));

    await executeMicrosoftAction(
      {
        provider: 'microsoft',
        operation: 'email_send',
        input: {
          to: ['client@example.com'],
          cc: [],
          subject: 'Your motion',
          body: 'Please see the attached.',
          attachments: [attachment],
        },
      },
      'token123',
    );

    const call = fetchSpy.mock.calls[0];
    expect(String(call[0])).toContain('/sendMail');
    const sentBody = JSON.parse(String((call[1] as RequestInit).body));
    expect(sentBody.message.attachments).toEqual([
      {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: 'Motion.docx',
        contentType: attachment.mimeType,
        contentBytes: attachment.contentBase64,
      },
    ]);
  });

  it('attaches files to a created draft too', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'draft1', webLink: 'https://outlook.example/draft1' }), { status: 201 }),
    );

    const result = await executeMicrosoftAction(
      {
        provider: 'microsoft',
        operation: 'email_create_draft',
        input: {
          to: ['client@example.com'],
          cc: [],
          subject: 'Draft with doc',
          body: 'See attached.',
          attachments: [attachment],
        },
      },
      'token123',
    );

    expect(result).toEqual({ status: 'draft_created', messageId: 'draft1', webLink: 'https://outlook.example/draft1' });
    const call = fetchSpy.mock.calls[0];
    const sentBody = JSON.parse(String((call[1] as RequestInit).body));
    expect(sentBody.attachments[0].name).toBe('Motion.docx');
  });

  it('omits the attachments field entirely when none are given', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 202 }));
    await executeMicrosoftAction(
      {
        provider: 'microsoft',
        operation: 'email_send',
        input: { to: ['client@example.com'], cc: [], subject: 'Hi', body: 'No attachment.', attachments: [] },
      },
      'token123',
    );
    const call = fetchSpy.mock.calls[0];
    const sentBody = JSON.parse(String((call[1] as RequestInit).body));
    expect(sentBody.message.attachments).toBeUndefined();
  });
});
