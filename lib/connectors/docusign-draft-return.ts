type ConnectorActionRecord = {
  id: string;
  user?: string;
  chat_id?: string;
  operation?: string;
  status?: string;
  action_input?: {
    docusignDraftState?: {
      envelopeId?: string;
      senderViewUrl?: string;
      sent?: boolean;
    };
  };
};

type AdminLike = {
  collection(name: 'connector_action_requests'): {
    getOne(id: string): Promise<ConnectorActionRecord>;
  };
};

export class DocusignDraftReturnError extends Error {
  code: 'not_found' | 'not_ready' | 'sent';

  constructor(code: DocusignDraftReturnError['code'], message: string) {
    super(message);
    this.name = 'DocusignDraftReturnError';
    this.code = code;
  }
}

export type DocusignDraftReturn = {
  draftRequestId: string;
  envelopeId: string;
  senderViewUrl?: string;
  chatId?: string;
};

export async function readDocusignDraftReturn(
  admin: AdminLike,
  userId: string,
  draftRequestId: string,
): Promise<DocusignDraftReturn> {
  if (!draftRequestId || typeof draftRequestId !== 'string') {
    throw new DocusignDraftReturnError('not_found', 'DocuSign draft not found.');
  }

  let record: ConnectorActionRecord;
  try {
    record = await admin.collection('connector_action_requests').getOne(draftRequestId);
  } catch {
    throw new DocusignDraftReturnError('not_found', 'DocuSign draft not found.');
  }

  if (record.user !== userId || record.operation !== 'docusign_create_draft') {
    throw new DocusignDraftReturnError('not_found', 'DocuSign draft not found.');
  }
  if (record.status !== 'completed') {
    throw new DocusignDraftReturnError(
      'not_ready',
      `This DocuSign draft is ${record.status || 'not completed'} and is not ready to send yet.`,
    );
  }

  const draftState = record.action_input?.docusignDraftState;
  if (!draftState?.envelopeId) {
    throw new DocusignDraftReturnError('not_ready', 'This DocuSign draft is missing its stored envelope state.');
  }
  if (draftState.sent) {
    throw new DocusignDraftReturnError('sent', 'This DocuSign draft has already been sent.');
  }

  return {
    draftRequestId: record.id,
    envelopeId: draftState.envelopeId,
    senderViewUrl: draftState.senderViewUrl,
    chatId: record.chat_id,
  };
}
