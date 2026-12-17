import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { createConnectorActionRequest, executeApprovedConnectorAction } from '../src/connectors/execute-action.js';
import { CONNECTOR_OPERATIONS, normalizeConnectorAction } from '../src/connectors/types.js';

const ACTION_ID = 'action123456789';

function escapePdfText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function pdfWithText(items: Array<{ text: string; x: number; y: number; size?: number }>): Buffer {
  const content = items
    .map((item) => `BT /F1 ${item.size ?? 10} Tf ${item.x} ${item.y} Td (${escapePdfText(item.text)}) Tj ET`)
    .join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream\nendobj\n`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
}

function goodDocusignPdf(extra: Array<{ text: string; x: number; y: number; size?: number }> = []): Buffer {
  return pdfWithText([
    { text: 'MUTUAL NON-DISCLOSURE AGREEMENT', x: 120, y: 720, size: 16 },
    { text: 'SIGNATURE PAGE', x: 240, y: 640, size: 14 },
    { text: 'IN WITNESS WHEREOF, the parties sign below.', x: 72, y: 600 },
    { text: 'Party 1', x: 72, y: 540, size: 12 },
    { text: 'Signature:', x: 72, y: 500 },
    { text: '\\s1\\', x: 140, y: 500, size: 2 },
    ...extra,
  ]);
}

const PDF_WITH_ANCHORS = goodDocusignPdf();

async function docxWithText(text: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '</Types>',
  ].join(''));
  zip.folder('_rels')?.file('.rels', [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '</Relationships>',
  ].join(''));
  zip.folder('word')?.file('document.xml', [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    ...text.split('\n').map((line) => `<w:p><w:r><w:t>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`),
    '</w:body></w:document>',
  ].join(''));
  return zip.generateAsync({ type: 'nodebuffer' });
}

function fakeAdmin(initial?: Record<string, any>, extraRequests?: Record<string, any>) {
  const requests = new Map<string, any>();
  if (initial) requests.set(initial.id, { ...initial });
  if (extraRequests) for (const [id, record] of Object.entries(extraRequests)) requests.set(id, { id, ...record });
  const executionLocks = new Set<string>();
  let seq = 0;
  const admin = {
    collection(name: string) {
      if (name === 'connector_action_requests') {
        return {
          async create(data: any) {
            const record = { id: ACTION_ID, ...data };
            requests.set(record.id, record);
            return record;
          },
          async getOne(id: string) {
            const record = requests.get(id);
            if (!record) throw new Error('not found');
            return { ...record };
          },
          async update(id: string, data: any) {
            const record = requests.get(id);
            if (!record) throw new Error('not found');
            const updated = { ...record, ...data };
            requests.set(id, updated);
            return updated;
          },
        };
      }
      if (name === 'connector_action_executions') {
        return {
          async create(data: any) {
            if (executionLocks.has(data.action)) throw new Error('unique constraint');
            executionLocks.add(data.action);
            seq += 1;
            return { id: `lock${seq}`, ...data };
          },
        };
      }
      throw new Error(`unexpected collection ${name}`);
    },
  };
  return { admin: admin as any, requests, executionLocks };
}

const proposal = {
  provider: 'google',
  operation: 'email_search',
  input: { query: 'from:client@example.com', maxResults: 5 },
} as const;

afterEach(() => {
  vi.restoreAllMocks();
});

function fakePb(docs: Record<string, { id: string; name: string; fileType?: string; file?: string; approved?: boolean; approvedBy?: string; approvedAt?: string }>) {
  return {
    files: { async getToken() { return 'tok'; } },
    collection(name: string) {
      if (name !== 'documents') throw new Error(`unexpected collection ${name}`);
      return {
        async getOne(id: string) {
          const doc = docs[id];
          if (!doc) throw new Error('not found');
          return doc;
        },
      };
    },
  } as any;
}

function pdfDoc(id = 'doc123456789', name = 'Sample-NDA.pdf') {
  return { id, name, fileType: 'application/pdf', file: name, approved: true, approvedBy: 'user123', approvedAt: new Date().toISOString() };
}

function docxDoc(id = 'doc123456789', name = 'Sample-NDA.docx') {
  return {
    id,
    name,
    fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    file: name,
    approved: true,
    approvedBy: 'user123',
    approvedAt: new Date().toISOString(),
  };
}

function approvedRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: ACTION_ID,
    user: 'user123',
    chat_id: 'chat123',
    run_id: 'requestRun123',
    provider: 'google',
    operation: 'email_search',
    action_input: proposal,
    preview: {},
    status: 'approved',
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  };
}

describe('connector operation safety contract', () => {
  it('contains no destructive operation', () => {
    const forbidden = /(delete|trash|remove|destroy|purge)/i;
    expect(CONNECTOR_OPERATIONS.some((operation) => forbidden.test(operation))).toBe(false);
    expect(CONNECTOR_OPERATIONS).not.toContain('docusign_void_envelope' as any);
    expect(CONNECTOR_OPERATIONS).not.toContain('docusign_send_envelope' as any);
  });

  it('rejects unknown and provider-incompatible operations', () => {
    expect(() => normalizeConnectorAction({ provider: 'google', operation: 'email_delete', input: {} })).toThrow();
    expect(() => normalizeConnectorAction({ provider: 'google', operation: 'teams_read', input: {} })).toThrow();
    expect(() => normalizeConnectorAction({ provider: 'google', operation: 'docusign_send_envelope', input: {} })).toThrow();
    expect(() => normalizeConnectorAction({ provider: 'microsoft', operation: 'docusign_get_envelope_status', input: {} })).toThrow();
    expect(() => normalizeConnectorAction({ provider: 'docusign', operation: 'email_send', input: {} })).toThrow();
  });

  it('normalizes docusign signer anchors by signer index, defaults to parallel routing, and rejects duplicates', () => {
    const normalized = normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      input: {
        documentId: 'doc123456789',
        subject: 'Please sign',
        signers: [
          { name: 'Client', email: 'client@example.com' },
          { name: 'Vendor', email: 'vendor@example.com' },
        ],
      },
    });
    expect((normalized.input.signers as any[]).map((s) => s.anchorString)).toEqual(['\\s1\\', '\\s2\\']);
    expect((normalized.input.signers as any[]).map((s) => s.routingOrder)).toEqual([1, 1]);
    const withOtherTabs = normalizeConnectorAction({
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
          textTabs: [{ label: 'client_address', anchorString: '\\text1_1\\' }],
          checkboxTabs: [{ label: 'accepted', anchorString: '\\cb1_1\\', selected: true }],
        }],
      },
    });
    expect((withOtherTabs.input.signers as any[])[0]).toMatchObject({
      anchorString: '\\s1\\',
      initialAnchorString: '\\i1\\',
      emailAnchorString: '\\email1\\',
      nameAnchorString: '\\name1\\',
      companyAnchorString: '\\company1\\',
      titleAnchorString: '\\title1\\',
      textTabs: [{ label: 'client_address', anchorString: '\\text1_1\\', required: true }],
      checkboxTabs: [{ label: 'accepted', anchorString: '\\cb1_1\\', required: false, selected: true }],
    });
    expect(() => normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      input: {
        documentId: 'doc123456789',
        subject: 'Please sign',
        signers: [
          { name: 'Client', email: 'client@example.com', anchorString: '\\same\\' },
          { name: 'Vendor', email: 'vendor@example.com', anchorString: '\\same\\' },
        ],
      },
    })).toThrow('anchors must be unique');
    expect(() => normalizeConnectorAction({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      input: {
        documentId: 'doc123456789',
        subject: 'Please complete',
        signers: [
          {
            name: 'Client',
            email: 'client@example.com',
            anchorString: '\\same\\',
            emailAnchorString: '\\same\\',
          },
        ],
      },
    })).toThrow('anchors must be unique');
  });
});

describe('connector confirmation lifecycle', () => {
  it('creates a pending request without any provider HTTP request', async () => {
    const { admin } = fakeAdmin();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const action = await createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal,
      admin,
    });
    expect(action.status).toBe('pending');
    expect(action.operation).toBe('email_search');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('rejects an unapproved action before token lookup', async () => {
    const { admin } = fakeAdmin(approvedRecord({ status: 'pending' }));
    const getAccessToken = vi.fn();
    await expect(executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      getAccessToken,
    })).rejects.toThrow('not approved');
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('rejects cross-user execution before token lookup', async () => {
    const { admin } = fakeAdmin(approvedRecord());
    const getAccessToken = vi.fn();
    await expect(executeApprovedConnectorAction({
      userId: 'anotherUser',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      getAccessToken,
    })).rejects.toThrow('different user');
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('executes the exact stored payload and permits only one concurrent execution', async () => {
    const { admin, executionLocks } = fakeAdmin(approvedRecord());
    const getAccessToken = vi.fn().mockResolvedValue('internal-token');
    const execute = vi.fn().mockImplementation(async (stored, token) => {
      await Promise.resolve();
      return { query: stored.input.query, tokenWasInternal: token === 'internal-token' };
    });

    const attempts = await Promise.allSettled([
      executeApprovedConnectorAction({ userId: 'user123', runId: 'runA', actionId: ACTION_ID, admin, getAccessToken, execute }),
      executeApprovedConnectorAction({ userId: 'user123', runId: 'runB', actionId: ACTION_ID, admin, getAccessToken, execute }),
    ]);

    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((a) => a.status === 'rejected')).toHaveLength(1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0]).toEqual(normalizeConnectorAction(proposal));
    expect(executionLocks.has(ACTION_ID)).toBe(true);
  });

  it('rejects expired approvals before token lookup', async () => {
    const { admin } = fakeAdmin(approvedRecord({ expires_at: new Date(Date.now() - 1_000).toISOString() }));
    const getAccessToken = vi.fn();
    await expect(executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      getAccessToken,
    })).rejects.toThrow('expired');
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('rejects a user-rejected action before token lookup', async () => {
    const { admin } = fakeAdmin(approvedRecord({ status: 'rejected' }));
    const getAccessToken = vi.fn();
    await expect(executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      getAccessToken,
    })).rejects.toThrow('not approved');
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('binds an email send to the exact stored recipients and body', async () => {
    const sendProposal = {
      provider: 'microsoft',
      operation: 'email_send',
      input: {
        to: ['approved@example.com'],
        cc: [],
        subject: 'Approved subject',
        body: 'Approved body',
      },
    } as const;
    const { admin } = fakeAdmin(approvedRecord({
      provider: 'microsoft',
      operation: 'email_send',
      action_input: sendProposal,
    }));
    const execute = vi.fn().mockResolvedValue({ status: 'sent' });
    await executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      getAccessToken: vi.fn().mockResolvedValue('internal-token'),
      execute,
    });
    expect(execute.mock.calls[0][0]).toEqual(normalizeConnectorAction(sendProposal));
    expect(execute.mock.calls[0][0].input).toEqual({
      to: ['approved@example.com'],
      cc: [],
      subject: 'Approved subject',
      body: 'Approved body',
      attachments: [],
    });
  });
});

describe('connector action request document verification', () => {
  const docusignProposal = {
    provider: 'docusign',
    operation: 'docusign_create_draft',
    input: {
      documentId: 'doc123456789',
      subject: 'Please sign',
      signers: [{ name: 'Jane Client', email: 'jane@example.com' }],
    },
  } as const;

  it('rejects a docusign request when no user session is available to verify the document', async () => {
    const { admin } = fakeAdmin();
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
    })).rejects.toThrow("session is unavailable");
  });

  it('rejects a docusign request whose documentId is not a real vault document', async () => {
    const { admin } = fakeAdmin();
    const pb = fakePb({});
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: { ...docusignProposal, input: { ...docusignProposal.input, documentId: 'Sample_NDA.docx' } },
      admin,
      pb,
    })).rejects.toThrow('was not found in the case vault');
  });

  it('accepts a docusign request with a preflighted PDF vault document and shows its name on the card', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(PDF_WITH_ANCHORS, { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    const action = await createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    });
    expect(action.status).toBe('pending');
    const docDetail = action.preview.details.find((d) => d.label === 'Document ID');
    expect(docDetail?.value).toBe('Sample-NDA.pdf (vault id: doc123456789)');
  });

  it('rejects a docusign request whose PDF has not been approved for DocuSign review', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(PDF_WITH_ANCHORS, { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: { id: 'doc123456789', name: 'Sample-NDA.pdf', fileType: 'application/pdf', file: 'Sample-NDA.pdf', approved: false } });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('has not been approved yet');
  });

  it('surfaces an anchor defect (not the approval gate) on a not-yet-approved document, so an agent can self-test before asking for approval', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(pdfWithText([
      { text: 'SIGNATURE PAGE', x: 240, y: 640, size: 14 },
      { text: 'Signature:', x: 72, y: 500 },
      // \s1\ is missing entirely — an anchor defect that should surface even
      // though the document also has not been approved yet.
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: { id: 'doc123456789', name: 'Sample-NDA.pdf', fileType: 'application/pdf', file: 'Sample-NDA.pdf', approved: false } });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('missing required DocuSign anchor');
  });

  it('rejects a docusign request with a vault record that has no file', async () => {
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: { id: 'doc123456789', name: 'NoFile.pdf', fileType: 'application/pdf' } });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('no file attached');
  });

  it('accepts a docusign request with a preflighted DOCX vault document and shows its name on the card', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(await docxWithText([
      'MUTUAL NON-DISCLOSURE AGREEMENT',
      'SIGNATURE PAGE',
      'Party 1',
      'Signature: \\s1\\ __________________',
    ].join('\n')), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: docxDoc() });
    const action = await createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    });
    expect(action.status).toBe('pending');
    const docDetail = action.preview.details.find((d) => d.label === 'Document ID');
    expect(docDetail?.value).toBe('Sample-NDA.docx (vault id: doc123456789)');
  });

  it('rejects a DOCX docusign request whose signature anchor is on the field label', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(await docxWithText([
      'MUTUAL NON-DISCLOSURE AGREEMENT',
      'SIGNATURE PAGE',
      'Party 1',
      '\\s1\\Signature: __________________',
    ].join('\n')), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: docxDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('on or before the visible field label');
  });

  it('rejects a DOCX docusign request whose signature anchor has no writable line', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(await docxWithText([
      'MUTUAL NON-DISCLOSURE AGREEMENT',
      'SIGNATURE PAGE',
      'Party 1',
      'Signature: \\s1\\',
    ].join('\n')), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: docxDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('without a visible blank line');
  });

  it('rejects a docusign request with an unsupported vault document before approval', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(Buffer.from('plain text'), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: { id: 'doc123456789', name: 'Sample_NDA.txt', fileType: 'text/plain', file: 'sample.txt', approved: true } });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('DOCX or searchable PDF');
  });

  it('rejects a docusign request whose PDF is missing required anchors before approval', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(pdfWithText([
      { text: 'SIGNATURE PAGE', x: 240, y: 640, size: 14 },
      { text: 'Signature:', x: 72, y: 500 },
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('missing required DocuSign anchor');
  });

  it('rejects a docusign request whose PDF is missing declared non-signature anchors before approval', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(PDF_WITH_ANCHORS, { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: {
        ...docusignProposal,
        input: {
          ...docusignProposal.input,
          signers: [{ name: 'Jane Client', email: 'jane@example.com', emailAnchorString: '\\email1\\' }],
        },
      },
      admin,
      pb,
    })).rejects.toThrow('missing required DocuSign anchor(s): \\email1\\');
  });

  it('rejects a docusign request whose PDF contains undeclared DocuSign-looking anchors before approval', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(goodDocusignPdf([
      { text: '\\name1\\', x: 140, y: 470, size: 2 },
      { text: '\\email1\\', x: 140, y: 450, size: 2 },
      { text: '\\d1\\', x: 140, y: 430, size: 2 },
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('not declared in the envelope payload');
  });

  it('tells the agent to declare date tabs instead of removing undeclared date anchors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(goodDocusignPdf([
      { text: 'Date Signed:', x: 72, y: 470 },
      { text: '\\d1\\', x: 140, y: 470, size: 2 },
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('declare matching dateAnchorString');
  });

  it('rejects a docusign request whose PDF repeats a declared anchor before approval', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(goodDocusignPdf([
      { text: '\\s1\\', x: 140, y: 470, size: 2 },
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: docusignProposal,
      admin,
      pb,
    })).rejects.toThrow('repeats declared DocuSign anchor');
  });

  it('rejects a docusign request whose anchors are hidden inside contract clauses instead of a signature block', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(pdfWithText([
      { text: 'MUTUAL NON-DISCLOSURE AGREEMENT', x: 120, y: 720, size: 16 },
      { text: '4. Term', x: 72, y: 284, size: 11 },
      { text: 'This Agreement remains in effect for three years.', x: 72, y: 265 },
      { text: '\\s1\\', x: 56, y: 237.6, size: 2 },
      { text: '5. Return of Information', x: 72, y: 228, size: 11 },
      { text: '\\name1\\', x: 56, y: 205.2, size: 2 },
      { text: '\\email1\\', x: 56, y: 192.96, size: 2 },
      { text: '\\title1\\', x: 56, y: 180.72, size: 2 },
      { text: '\\d1\\', x: 56, y: 169.2, size: 2 },
      { text: '6. General Provisions', x: 72, y: 159, size: 11 },
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: {
        ...docusignProposal,
        input: {
          ...docusignProposal.input,
          signers: [{
            name: 'Jane Client',
            email: 'jane@example.com',
            dateAnchorString: '\\d1\\',
            emailAnchorString: '\\email1\\',
            nameAnchorString: '\\name1\\',
            titleAnchorString: '\\title1\\',
          }],
        },
      },
      admin,
      pb,
    })).rejects.toThrow('no visible signature block');
  });

  it('accepts declared name, email, title, and date anchors when they are beside matching visible labels', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(goodDocusignPdf([
      { text: 'Name:', x: 72, y: 470 },
      { text: '\\name1\\', x: 140, y: 470, size: 2 },
      { text: 'Email:', x: 72, y: 450 },
      { text: '\\email1\\', x: 140, y: 450, size: 2 },
      { text: 'Title:', x: 72, y: 430 },
      { text: '\\title1\\', x: 140, y: 430, size: 2 },
      { text: 'Date Signed:', x: 72, y: 410 },
      { text: '\\d1\\', x: 140, y: 410, size: 2 },
    ]), { status: 200 }));
    const { admin } = fakeAdmin();
    const pb = fakePb({ doc123456789: pdfDoc() });
    const action = await createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: {
        ...docusignProposal,
        input: {
          ...docusignProposal.input,
          signers: [{
            name: 'Jane Client',
            email: 'jane@example.com',
            dateAnchorString: '\\d1\\',
            emailAnchorString: '\\email1\\',
            nameAnchorString: '\\name1\\',
            titleAnchorString: '\\title1\\',
          }],
        },
      },
      admin,
      pb,
    });
    expect(action.status).toBe('pending');
  });

  it('resolves a docusign document before token lookup and execution', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(PDF_WITH_ANCHORS, { status: 200 }));
    const docusignRecord = approvedRecord({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      action_input: normalizeConnectorAction(docusignProposal),
    });
    const { admin, executionLocks } = fakeAdmin(docusignRecord);
    const getAccessToken = vi.fn().mockResolvedValue('internal-token');
    const execute = vi.fn().mockResolvedValue({ status: 'sent' });
    await executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      pb: fakePb({ doc123456789: pdfDoc() }),
      getAccessToken,
      execute,
    });
    expect(getAccessToken).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0].input._documentFilename).toBe('Sample-NDA.pdf');
    expect(execute.mock.calls[0][0].input._documentBytesBase64).toBe(PDF_WITH_ANCHORS.toString('base64'));
    expect(executionLocks.has(ACTION_ID)).toBe(true);
  });

  it('resolves an approved DOCX docusign document before token lookup and execution', async () => {
    const DOCX_WITH_ANCHORS = await docxWithText([
      'MUTUAL NON-DISCLOSURE AGREEMENT',
      'SIGNATURE PAGE',
      'Party 1',
      'Signature: \\s1\\ __________________',
    ].join('\n'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(DOCX_WITH_ANCHORS, { status: 200 }));
    const docusignRecord = approvedRecord({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      action_input: normalizeConnectorAction(docusignProposal),
    });
    const { admin, executionLocks } = fakeAdmin(docusignRecord);
    const getAccessToken = vi.fn().mockResolvedValue('internal-token');
    const execute = vi.fn().mockResolvedValue({ status: 'sent' });
    await executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      pb: fakePb({ doc123456789: docxDoc() }),
      getAccessToken,
      execute,
    });
    expect(getAccessToken).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0].input._documentFilename).toBe('Sample-NDA.docx');
    expect(execute.mock.calls[0][0].input._documentBytesBase64).toBe(DOCX_WITH_ANCHORS.toString('base64'));
    expect(executionLocks.has(ACTION_ID)).toBe(true);
  });

  it('does not burn the execution lock or fetch a token when docusign local preflight fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(pdfWithText([
      { text: 'SIGNATURE PAGE', x: 240, y: 640, size: 14 },
      { text: 'Signature:', x: 72, y: 500 },
    ]), { status: 200 }));
    const docusignRecord = approvedRecord({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      action_input: normalizeConnectorAction(docusignProposal),
    });
    const { admin, executionLocks } = fakeAdmin(docusignRecord);
    const getAccessToken = vi.fn();
    const execute = vi.fn();
    await expect(executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      pb: fakePb({ doc123456789: pdfDoc() }),
      getAccessToken,
      execute,
    })).rejects.toThrow('missing required DocuSign anchor');
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(executionLocks.has(ACTION_ID)).toBe(false);
  });

  it('rejects an email attachment whose documentId is not a real vault document', async () => {
    const { admin } = fakeAdmin();
    const pb = fakePb({});
    const emailProposal = {
      provider: 'microsoft',
      operation: 'email_send',
      input: {
        to: ['client@example.com'],
        cc: [],
        subject: 'Contract',
        body: 'See attached.',
        attachments: [{ documentId: 'fakeDocId' }],
      },
    } as const;
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: emailProposal,
      admin,
      pb,
    })).rejects.toThrow('was not found in the case vault');
  });

  it('leaves non-document operations unaffected by the absence of pb', async () => {
    const { admin } = fakeAdmin();
    const action = await createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal,
      admin,
    });
    expect(action.status).toBe('pending');
  });

  it('docusign_create_draft runs the DocuSign anchor preflight before approval', async () => {
    const { admin } = fakeAdmin();
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: { ...docusignProposal, operation: 'docusign_create_draft' },
      admin,
      pb: fakePb({}),
    })).rejects.toThrow('was not found in the case vault');
  });

  it('docusign_create_draft stores the draft state on the same request row and echoes its own id as draftRequestId', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(PDF_WITH_ANCHORS, { status: 200 }));
    const draftRecord = approvedRecord({
      provider: 'docusign',
      operation: 'docusign_create_draft',
      chat_id: 'chat-abc',
      action_input: normalizeConnectorAction({ ...docusignProposal, operation: 'docusign_create_draft' }),
    });
    const { admin, requests } = fakeAdmin(draftRecord);
    const execute = vi.fn().mockResolvedValue({
      envelopeId: 'env-1',
      status: 'created',
      signerRecipientIds: ['1'],
      tabSnapshot: [{ recipientId: '1', tabId: 't1', kind: 'signHereTabs', pageNumber: '1', xPosition: '10', yPosition: '20' }],
      senderViewUrl: 'https://demo.docusign.net/sender-view',
    });
    const result = await executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      caseId: 'case-xyz',
      admin,
      pb: fakePb({ doc123456789: pdfDoc() }),
      getAccessToken: vi.fn().mockResolvedValue('internal-token'),
      execute,
    }) as any;

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          _caseId: 'case-xyz',
          _chatId: 'chat-abc',
          _draftRequestId: ACTION_ID,
        }),
      }),
      'internal-token',
    );
    expect(result.draftRequestId).toBe(ACTION_ID);
    expect(result.senderViewUrl).toBe('https://demo.docusign.net/sender-view');
    const stored = requests.get(ACTION_ID);
    expect(stored.action_input.docusignDraftState).toMatchObject({ envelopeId: 'env-1', senderViewUrl: 'https://demo.docusign.net/sender-view' });
  });

  it('docusign_send_approved_draft rejects a draftRequestId that does not belong to this user', async () => {
    const { admin } = fakeAdmin(undefined, {
      'other-user-draft': { user: 'someone-else', operation: 'docusign_create_draft', status: 'completed', action_input: { docusignDraftState: { envelopeId: 'env-x' } } },
    });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: { provider: 'docusign', operation: 'docusign_send_approved_draft', input: { draftRequestId: 'other-user-draft' } },
      admin,
    })).rejects.toThrow('not accessible to you');
  });

  it('docusign_send_approved_draft rejects a draft that was already sent', async () => {
    const { admin } = fakeAdmin(undefined, {
      'already-sent-draft': { user: 'user123', operation: 'docusign_create_draft', status: 'completed', action_input: { docusignDraftState: { envelopeId: 'env-x', sent: true } } },
    });
    await expect(createConnectorActionRequest({
      userId: 'user123',
      chatId: 'chat123',
      runId: 'run123',
      proposal: { provider: 'docusign', operation: 'docusign_send_approved_draft', input: { draftRequestId: 'already-sent-draft' } },
      admin,
    })).rejects.toThrow('already been sent');
  });

  it('docusign_send_approved_draft resolves the stored envelope/snapshot and marks the draft sent', async () => {
    const readyDraft = {
      id: 'ready-draft',
      user: 'user123',
      operation: 'docusign_create_draft',
      status: 'completed',
      action_input: {
        docusignDraftState: {
          envelopeId: 'env-1',
          signerRecipientIds: ['1'],
          tabSnapshot: [{ recipientId: '1', tabId: 't1', kind: 'signHereTabs', pageNumber: '1', xPosition: '10', yPosition: '20' }],
        },
      },
    };
    const sendRecord = approvedRecord({
      provider: 'docusign',
      operation: 'docusign_send_approved_draft',
      action_input: normalizeConnectorAction({ provider: 'docusign', operation: 'docusign_send_approved_draft', input: { draftRequestId: 'ready-draft' } }),
    });
    const { admin, requests } = fakeAdmin(sendRecord, { 'ready-draft': readyDraft });
    const execute = vi.fn().mockResolvedValue({ envelopeId: 'env-1', status: 'sent', changed: false });
    await executeApprovedConnectorAction({
      userId: 'user123',
      runId: 'run123',
      actionId: ACTION_ID,
      admin,
      getAccessToken: vi.fn().mockResolvedValue('internal-token'),
      execute,
    });

    expect(execute.mock.calls[0][0].input).toMatchObject({
      draftRequestId: 'ready-draft',
      _envelopeId: 'env-1',
      _signerRecipientIds: ['1'],
    });
    expect(requests.get('ready-draft').action_input.docusignDraftState.sent).toBe(true);
  });
});
