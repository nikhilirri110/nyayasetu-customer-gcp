import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDocusignEnvelopePayload, docusignTabsChanged, executeDocusignAction, type ResolvedDocusignTab } from '../src/connectors/docusign-api.js';
import { normalizeConnectorAction } from '../src/connectors/types.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const sendProposal = normalizeConnectorAction({
  provider: 'docusign',
  operation: 'docusign_create_draft',
  input: {
    documentId: 'doc123456789',
    subject: 'Please sign',
    message: 'Review and sign.',
    signers: [
      { name: 'Client', email: 'client@example.com', dateAnchorString: '\\d1\\' },
      { name: 'Vendor', email: 'vendor@example.com' },
    ],
  },
});

describe('buildDocusignEnvelopePayload', () => {
  it('builds a payload with document bytes and signer-index anchors', () => {
    const payload = buildDocusignEnvelopePayload({
      ...sendProposal.input,
      _documentBytesBase64: 'abc123',
      _documentFilename: 'Sample-NDA.pdf',
    }) as any;

    expect(payload.emailSubject).toBe('Please sign');
    expect(payload.emailBlurb).toBe('Review and sign.');
    expect(payload.status).toBe('created');
    expect(payload.documents[0]).toMatchObject({
      documentBase64: 'abc123',
      name: 'Sample-NDA.pdf',
      fileExtension: 'pdf',
      documentId: '1',
    });
    expect(payload.recipients.signers[0].recipientId).toBe('1');
    expect(payload.recipients.signers[0].routingOrder).toBe('1');
    expect(payload.recipients.signers[0].tabs.signHereTabs[0].anchorString).toBe('\\s1\\');
    expect(payload.recipients.signers[0].tabs.signHereTabs[0].anchorUnits).toBe('mms');
    expect(payload.recipients.signers[0].tabs.signHereTabs[0].anchorYOffset).toBe('0');
    expect(payload.recipients.signers[0].tabs.signHereTabs[0].anchorIgnoreIfNotPresent).toBe('false');
    expect(payload.recipients.signers[0].tabs.dateSignedTabs[0].anchorString).toBe('\\d1\\');
    expect(payload.recipients.signers[1].recipientId).toBe('2');
    expect(payload.recipients.signers[1].routingOrder).toBe('1');
    expect(payload.recipients.signers[1].tabs.signHereTabs[0].anchorString).toBe('\\s2\\');
  });

  it('builds non-signature tabs from declared DocuSign anchors', () => {
    const richProposal = normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      input: {
        documentId: 'doc123456789',
        subject: 'Please complete',
        signers: [{
          name: 'Client',
          email: 'client@example.com',
          initialAnchorString: '\\i1\\',
          emailAnchorString: '\\email1\\',
          nameAnchorString: '\\name1\\',
          companyAnchorString: '\\company1\\',
          titleAnchorString: '\\title1\\',
          textTabs: [{ label: 'client_address', anchorString: '\\text1_1\\', value: '123 Main St' }],
          checkboxTabs: [{ label: 'accepted', anchorString: '\\cb1_1\\', required: true, selected: true }],
        }],
      },
    });
    const payload = buildDocusignEnvelopePayload({
      ...richProposal.input,
      _documentBytesBase64: 'abc123',
      _documentFilename: 'Intake.pdf',
    }) as any;

    const tabs = payload.recipients.signers[0].tabs;
    expect(tabs.initialHereTabs[0]).toMatchObject({ anchorString: '\\i1\\', anchorIgnoreIfNotPresent: 'false' });
    expect(tabs.emailTabs[0]).toMatchObject({ anchorString: '\\email1\\', anchorIgnoreIfNotPresent: 'false' });
    expect(tabs.fullNameTabs[0].anchorString).toBe('\\name1\\');
    expect(tabs.companyTabs[0].anchorString).toBe('\\company1\\');
    expect(tabs.titleTabs[0].anchorString).toBe('\\title1\\');
    expect(tabs.textTabs[0]).toMatchObject({ anchorString: '\\text1_1\\', tabLabel: 'client_address', required: 'true', value: '123 Main St' });
    expect(tabs.checkboxTabs[0]).toMatchObject({ anchorString: '\\cb1_1\\', tabLabel: 'accepted', required: 'true', selected: 'true' });
  });

  it('uses the PDF document extension in the envelope payload', () => {
    const payload = buildDocusignEnvelopePayload({
      ...sendProposal.input,
      _documentBytesBase64: 'abc123',
      _documentFilename: 'Sample-NDA.pdf',
    }) as any;

    expect(payload.documents[0]).toMatchObject({
      documentBase64: 'abc123',
      name: 'Sample-NDA.pdf',
      fileExtension: 'pdf',
      documentId: '1',
    });
  });

  it('rejects missing document bytes before any provider call', () => {
    expect(() => buildDocusignEnvelopePayload({ ...sendProposal.input, _documentFilename: 'Sample.pdf' })).toThrow('Missing document bytes');
  });
});

describe('executeDocusignAction', () => {
  it('fetches account info and posts the draft envelope to the selected DocuSign account', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      accounts: [
        { account_id: 'acct1', base_uri: 'https://demo.docusign.net', is_default: true },
      ],
    }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ envelopeId: 'env1', status: 'created' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://demo.docusign.net/sender-view-url' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        signHereTabs: [{ tabId: 'tab-s1', pageNumber: '1', xPosition: '100', yPosition: '200' }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        signHereTabs: [{ tabId: 'tab-s2', pageNumber: '1', xPosition: '300', yPosition: '200' }],
      }), { status: 200 }));

    const result = await executeDocusignAction({
      ...sendProposal,
      input: { ...sendProposal.input, _documentBytesBase64: 'abc123', _documentFilename: 'Sample-NDA.pdf' },
    }, 'token123') as any;

    expect(result.envelopeId).toBe('env1');
    expect(result.status).toBe('created');
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/oauth/userinfo');
    expect(String(fetchSpy.mock.calls[1][0])).toBe('https://demo.docusign.net/restapi/v2.1/accounts/acct1/envelopes');
    const body = JSON.parse(String((fetchSpy.mock.calls[1][1] as RequestInit).body));
    expect(body.documents[0].name).toBe('Sample-NDA.pdf');
    expect(body.status).toBe('created');
    expect(body.recipients.signers[1].tabs.signHereTabs[0].anchorString).toBe('\\s2\\');
  });

  it('falls back to the first account when no default account is marked', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      accounts: [{ account_id: 'acct-first', base_uri: 'https://first.example', is_default: false }],
    }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ envelopeId: 'env1' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://first.example/sender-view-url' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ signHereTabs: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ signHereTabs: [] }), { status: 200 }));

    await executeDocusignAction({
      ...sendProposal,
      input: { ...sendProposal.input, _documentBytesBase64: 'abc123', _documentFilename: 'Sample.pdf' },
    }, 'token123');

    expect(String(fetchSpy.mock.calls[1][0])).toBe('https://first.example/restapi/v2.1/accounts/acct-first/envelopes');
  });

  it('throws when userinfo fails or no account exists', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(executeDocusignAction(sendProposal, 'bad')).rejects.toThrow('Failed to fetch DocuSign account');

    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ accounts: [] }), { status: 200 }));
    await expect(executeDocusignAction(sendProposal, 'token123')).rejects.toThrow('No DocuSign accounts');
  });

  it('surfaces envelope provider errors with status and body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      accounts: [{ account_id: 'acct1', base_uri: 'https://demo.docusign.net', is_default: true }],
    }), { status: 200 })).mockResolvedValueOnce(new Response('bad anchors', { status: 400 }));

    await expect(executeDocusignAction({
      ...sendProposal,
      input: { ...sendProposal.input, _documentBytesBase64: 'abc123', _documentFilename: 'Sample.pdf' },
    }, 'token123')).rejects.toThrow('400 bad anchors');
  });

  it('reads envelope status without sending', async () => {
    const statusProposal = normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_get_envelope_status',
      input: { envelopeId: 'env123' },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({
      accounts: [{ account_id: 'acct1', base_uri: 'https://demo.docusign.net', is_default: true }],
    }), { status: 200 })).mockResolvedValueOnce(new Response(JSON.stringify({ envelopeId: 'env123', status: 'sent' }), { status: 200 }));

    await expect(executeDocusignAction(statusProposal, 'token123')).resolves.toEqual({ envelopeId: 'env123', status: 'sent' });
    expect((fetchSpy.mock.calls[1][1] as RequestInit).method).toBe('GET');
    expect(String(fetchSpy.mock.calls[1][0])).toContain('/envelopes/env123');
  });

  it('docusign_create_draft creates a DRAFT (never sent), requests Sender View with the redirect settings, and snapshots resolved tabs', async () => {
    const draftProposal = normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      input: sendProposal.input,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        accounts: [{ account_id: 'acct1', base_uri: 'https://demo.docusign.net', is_default: true }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ envelopeId: 'env-draft-1', status: 'created' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://demo.docusign.net/sender-view-url' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        signHereTabs: [{ tabId: 'tab-s1', pageNumber: '1', xPosition: '100', yPosition: '200' }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        signHereTabs: [{ tabId: 'tab-s2', pageNumber: '1', xPosition: '300', yPosition: '200' }],
      }), { status: 200 }));

    const result = await executeDocusignAction({
      ...draftProposal,
      input: {
        ...draftProposal.input,
        _documentBytesBase64: 'abc123',
        _documentFilename: 'Sample-NDA.pdf',
        _caseId: 'case-xyz',
        _chatId: 'chat-abc',
        _draftRequestId: 'action-123',
      },
    }, 'token123') as any;

    // Envelope create must be a draft, not sent.
    const envelopeBody = JSON.parse(String((fetchSpy.mock.calls[1][1] as RequestInit).body));
    expect(envelopeBody.status).toBe('created');

    // Sender View request has the exact fields empirically required — a
    // missing viewAccess or a JSON boolean instead of the string "false"
    // silently drops the redirect behavior (confirmed against the real API).
    expect(String(fetchSpy.mock.calls[2][0])).toContain('/envelopes/env-draft-1/views/sender');
    const senderViewBody = JSON.parse(String((fetchSpy.mock.calls[2][1] as RequestInit).body));
    expect(senderViewBody.returnUrl).toBe('http://localhost:3000/dashboard/case-xyz/assistant/chat-abc?docusignReturn=1&docusignDraftRequestId=action-123');
    expect(senderViewBody.viewAccess).toBe('envelope');
    expect(senderViewBody.settings).toEqual({
      startingScreen: 'Tagger',
      sendButtonAction: 'redirect',
      showBackButton: 'false',
      backButtonAction: 'redirect',
    });

    expect(result.envelopeId).toBe('env-draft-1');
    expect(result.status).toBe('created');
    expect(result.senderViewUrl).toBe('https://demo.docusign.net/sender-view-url');
    expect(result.signerRecipientIds).toEqual(['1', '2']);
    expect(result.tabSnapshot).toEqual([
      { recipientId: '1', tabId: 'tab-s1', kind: 'signHereTabs', pageNumber: '1', xPosition: '100', yPosition: '200' },
      { recipientId: '2', tabId: 'tab-s2', kind: 'signHereTabs', pageNumber: '1', xPosition: '300', yPosition: '200' },
    ]);
  });

  it('docusign_send_approved_draft diffs tab positions and sends the envelope', async () => {
    const sendDraftProposal = normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_send_approved_draft',
      input: { draftRequestId: 'draft123456789' },
    });

    const priorSnapshot: ResolvedDocusignTab[] = [
      { recipientId: '1', tabId: 'tab-s1', kind: 'signHereTabs', pageNumber: '1', xPosition: '100', yPosition: '200' },
    ];

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        accounts: [{ account_id: 'acct1', base_uri: 'https://demo.docusign.net', is_default: true }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        signHereTabs: [{ tabId: 'tab-s1', pageNumber: '1', xPosition: '155', yPosition: '200' }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ envelopeId: 'env-draft-1', status: 'sent' }), { status: 200 }));

    const result = await executeDocusignAction({
      ...sendDraftProposal,
      input: {
        ...sendDraftProposal.input,
        _envelopeId: 'env-draft-1',
        _signerRecipientIds: ['1'],
        _tabSnapshot: priorSnapshot,
      },
    }, 'token123') as any;

    expect(result).toEqual({ envelopeId: 'env-draft-1', status: 'sent', changed: true });
    const sendCall = fetchSpy.mock.calls[2];
    expect(String(sendCall[0])).toBe('https://demo.docusign.net/restapi/v2.1/accounts/acct1/envelopes/env-draft-1');
    expect((sendCall[1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((sendCall[1] as RequestInit).body))).toEqual({ status: 'sent' });
  });

  it('docusign_send_approved_draft reports changed:false when tab positions match within tolerance', async () => {
    const sendDraftProposal = normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_send_approved_draft',
      input: { draftRequestId: 'draft123456789' },
    });
    const priorSnapshot: ResolvedDocusignTab[] = [
      { recipientId: '1', tabId: 'tab-s1', kind: 'signHereTabs', pageNumber: '1', xPosition: '100', yPosition: '200' },
    ];

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        accounts: [{ account_id: 'acct1', base_uri: 'https://demo.docusign.net', is_default: true }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        signHereTabs: [{ tabId: 'tab-s1', pageNumber: '1', xPosition: '101', yPosition: '200' }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ envelopeId: 'env-draft-1', status: 'sent' }), { status: 200 }));

    const result = await executeDocusignAction({
      ...sendDraftProposal,
      input: { ...sendDraftProposal.input, _envelopeId: 'env-draft-1', _signerRecipientIds: ['1'], _tabSnapshot: priorSnapshot },
    }, 'token123') as any;

    expect(result.changed).toBe(false);
  });
});

describe('docusignTabsChanged', () => {
  const base: ResolvedDocusignTab = { recipientId: '1', tabId: 'tab-1', kind: 'signHereTabs', pageNumber: '1', xPosition: '100', yPosition: '200' };

  it('is false for identical positions', () => {
    expect(docusignTabsChanged([base], [{ ...base }])).toBe(false);
  });

  it('is false within tolerance', () => {
    expect(docusignTabsChanged([base], [{ ...base, xPosition: '101' }])).toBe(false);
  });

  it('is true beyond tolerance', () => {
    expect(docusignTabsChanged([base], [{ ...base, xPosition: '110' }])).toBe(true);
  });

  it('is true when the page number changes', () => {
    expect(docusignTabsChanged([base], [{ ...base, pageNumber: '2' }])).toBe(true);
  });

  it('is true when a tab is added or removed', () => {
    expect(docusignTabsChanged([base], [])).toBe(true);
    expect(docusignTabsChanged([], [base])).toBe(true);
  });
});
