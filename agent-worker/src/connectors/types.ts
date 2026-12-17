import { z } from 'zod';

export const CONNECTED_SERVICE_PROVIDERS = ['google', 'microsoft', 'docusign'] as const;
export type ConnectedServiceProvider = (typeof CONNECTED_SERVICE_PROVIDERS)[number];

// Deliberately contains no destructive operation. Keep the PocketBase select
// values and the enforcement test in sync with this list.
export const CONNECTOR_OPERATIONS = [
  'email_search',
  'email_read',
  'email_create_draft',
  'email_send',
  'calendar_list',
  'calendar_create',
  'file_search',
  'file_read',
  'spreadsheet_read',
  'spreadsheet_update',
  'meeting_create',
  'teams_list',
  'teams_read',
  'docusign_get_envelope_status',
  'docusign_create_draft',
  'docusign_send_approved_draft',
] as const;
export type ConnectorOperation = (typeof CONNECTOR_OPERATIONS)[number];

const emailAddress = z.string().email().max(320);
const emailRecipients = z.array(emailAddress).min(1).max(50);
const dateTime = z.string().datetime({ offset: true });
const shortId = z.string().trim().min(1).max(1000);
const docusignAnchor = z.string().trim().min(1).max(100).regex(
  /^\\[A-Za-z0-9_.:-]+\\$/,
  'DocuSign anchors must be exact backslash-wrapped tokens such as \\s1\\ or \\email1\\.',
);
// Attachments reference a document already in the case vault by id — the
// worker resolves the actual file bytes at execution time (see
// connectors/attachments.ts). The model gets the id from list_vault /
// search_case_files / save_to_vault's result, never from raw file content.
const emailAttachments = z.array(
  z.object({
    documentId: shortId,
    filename: z.string().trim().min(1).max(255).optional(),
  }).strict(),
).max(5).default([]);

const docusignTextTabs = z.array(z.object({
  label: z.string().trim().min(1).max(80),
  anchorString: docusignAnchor,
  required: z.boolean().default(true),
  value: z.string().max(4000).optional(),
}).strict()).max(20).default([]);

const docusignCheckboxTabs = z.array(z.object({
  label: z.string().trim().min(1).max(80).optional(),
  anchorString: docusignAnchor,
  required: z.boolean().default(false),
  selected: z.boolean().default(false),
}).strict()).max(20).default([]);

// Shared by docusign_create_draft (current pipeline: draft first, human can fix
// placement in DocuSign's own Sender View, then docusign_send_approved_draft
// sends the same envelope).
const docusignSigner = z.object({
  name: z.string().trim().min(1).max(255),
  email: emailAddress,
  routingOrder: z.number().int().min(1).max(99).optional(),
  anchorString: docusignAnchor.optional(),
  dateAnchorString: docusignAnchor.optional(),
  initialAnchorString: docusignAnchor.optional(),
  emailAnchorString: docusignAnchor.optional(),
  nameAnchorString: docusignAnchor.optional(),
  companyAnchorString: docusignAnchor.optional(),
  titleAnchorString: docusignAnchor.optional(),
  textTabs: docusignTextTabs,
  checkboxTabs: docusignCheckboxTabs,
}).strict();

const docusignEnvelopeFields = {
  documentId: shortId,
  subject: z.string().trim().min(1).max(255),
  message: z.string().max(2000).optional(),
  signers: z.array(docusignSigner).min(1).max(10),
};

const inputSchemas: Record<ConnectorOperation, z.ZodTypeAny> = {
  email_search: z.object({
    query: z.string().trim().min(1).max(500),
    maxResults: z.number().int().min(1).max(20).default(10),
  }).strict(),
  email_read: z.object({ messageId: shortId }).strict(),
  email_create_draft: z.object({
    to: emailRecipients,
    cc: z.array(emailAddress).max(50).default([]),
    subject: z.string().max(998),
    body: z.string().max(100_000),
    attachments: emailAttachments,
  }).strict(),
  email_send: z.object({
    to: emailRecipients,
    cc: z.array(emailAddress).max(50).default([]),
    subject: z.string().max(998),
    body: z.string().max(100_000),
    attachments: emailAttachments,
  }).strict(),
  calendar_list: z.object({
    startDateTime: dateTime,
    endDateTime: dateTime,
    maxResults: z.number().int().min(1).max(50).default(20),
  }).strict(),
  calendar_create: z.object({
    title: z.string().trim().min(1).max(500),
    startDateTime: dateTime,
    endDateTime: dateTime,
    timeZone: z.string().trim().min(1).max(100).default('UTC'),
    attendees: z.array(emailAddress).max(100).default([]),
    description: z.string().max(20_000).default(''),
    location: z.string().max(1000).default(''),
    createOnlineMeeting: z.boolean().default(false),
  }).strict(),
  file_search: z.object({
    query: z.string().trim().min(1).max(500),
    maxResults: z.number().int().min(1).max(50).default(20),
  }).strict(),
  file_read: z.object({
    fileId: shortId,
    driveId: shortId.optional(),
    maxChars: z.number().int().min(1000).max(100_000).default(30_000),
  }).strict(),
  spreadsheet_read: z.object({
    spreadsheetId: shortId,
    range: z.string().trim().min(1).max(500),
    driveId: shortId.optional(),
  }).strict(),
  spreadsheet_update: z.object({
    spreadsheetId: shortId,
    range: z.string().trim().min(1).max(500),
    values: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(200)).min(1).max(200),
    driveId: shortId.optional(),
  }).strict(),
  meeting_create: z.object({
    title: z.string().trim().min(1).max(500).default('Meeting'),
    startDateTime: dateTime.optional(),
    endDateTime: dateTime.optional(),
    timeZone: z.string().trim().min(1).max(100).default('UTC'),
    attendees: z.array(emailAddress).max(100).default([]),
  }).strict().refine((v) => Boolean(v.startDateTime) === Boolean(v.endDateTime), {
    message: 'startDateTime and endDateTime must be supplied together',
  }),
  teams_list: z.object({
    resource: z.enum(['chats', 'teams', 'channels']),
    teamId: shortId.optional(),
    maxResults: z.number().int().min(1).max(50).default(20),
  }).strict().refine((v) => v.resource !== 'channels' || Boolean(v.teamId), {
    message: 'teamId is required when listing channels',
  }),
  teams_read: z.object({
    location: z.enum(['chat', 'channel']),
    chatId: shortId.optional(),
    teamId: shortId.optional(),
    channelId: shortId.optional(),
    maxResults: z.number().int().min(1).max(50).default(20),
  }).strict().superRefine((v, ctx) => {
    if (v.location === 'chat' && !v.chatId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'chatId is required for chat messages' });
    }
    if (v.location === 'channel' && (!v.teamId || !v.channelId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'teamId and channelId are required for channel messages' });
    }
  }),
  docusign_get_envelope_status: z.object({
    envelopeId: shortId,
  }).strict(),
  // Creates a DRAFT envelope only — never sends. Same shape as
  // the envelope payload; the connector forces status:"created" regardless
  // of anything the model tries to pass.
  docusign_create_draft: z.object(docusignEnvelopeFields).strict(),
  // Sends a previously created draft after the user has had a chance to fix
  // tab placement in DocuSign's own Sender View. draftRequestId is the
  // connectorAction.id the agent already received back from its earlier
  // docusign_create_draft request — never a raw DocuSign envelope id, and
  // never invented.
  docusign_send_approved_draft: z.object({
    draftRequestId: shortId,
  }).strict(),
};

export interface ConnectorActionProposal {
  provider: ConnectedServiceProvider;
  operation: ConnectorOperation;
  input: Record<string, unknown>;
}
export interface ConnectorActionPreview {
  title: string;
  description: string;
  details: Array<{ label: string; value: string }>;
  risk: 'read' | 'write' | 'send';
}

export interface StoredConnectorAction extends ConnectorActionProposal {
  id: string;
  user: string;
  chat_id: string;
  run_id: string;
  preview: ConnectorActionPreview;
  status: 'pending' | 'approved' | 'rejected' | 'executing' | 'completed' | 'failed';
  expires_at: string;
  approved_at?: string;
}

export interface DocusignDeclaredAnchor {
  anchor: string;
  kind: string;
  signerIndex: number;
  label?: string;
}

function supportsOperation(provider: ConnectedServiceProvider, operation: ConnectorOperation): boolean {
  if (operation.startsWith('docusign_')) return provider === 'docusign';
  if (provider === 'docusign') return false;
  if (operation.startsWith('teams_')) return provider === 'microsoft';
  return provider === 'google' || provider === 'microsoft';
}

function normalizeDocusignSendInput(input: Record<string, unknown>): Record<string, unknown> {
  const signers = (input.signers as Array<Record<string, unknown>>).map((signer, index) => ({
    ...signer,
    routingOrder: signer.routingOrder ?? 1,
    anchorString: signer.anchorString ?? `\\s${index + 1}\\`,
  }));
  const anchors = docusignDeclaredAnchorsForInput({ ...input, signers });
  const seen = new Map<string, DocusignDeclaredAnchor>();
  for (const declared of anchors) {
    const existing = seen.get(declared.anchor);
    if (existing) {
      throw new Error(
        `DocuSign tab anchors must be unique. "${declared.anchor}" is used for signer ${existing.signerIndex} ` +
          `${existing.kind} and signer ${declared.signerIndex} ${declared.kind}.`,
      );
    }
    seen.set(declared.anchor, declared);
  }
  return { ...input, signers };
}

export function docusignDeclaredAnchorsForInput(input: Record<string, unknown>): DocusignDeclaredAnchor[] {
  const signers = Array.isArray(input.signers) ? (input.signers as Array<Record<string, unknown>>) : [];
  return signers.flatMap((signer, index) => {
    const signerIndex = index + 1;
    const scalarAnchors: Array<[string, string]> = [
      ['signature', String(signer.anchorString || `\\s${signerIndex}\\`)],
      ['date signed', signer.dateAnchorString as string],
      ['initials', signer.initialAnchorString as string],
      ['email', signer.emailAnchorString as string],
      ['full name', signer.nameAnchorString as string],
      ['company', signer.companyAnchorString as string],
      ['title', signer.titleAnchorString as string],
    ].filter((entry): entry is [string, string] => Boolean(entry[1]));

    const textTabs = Array.isArray(signer.textTabs) ? signer.textTabs as Array<{ anchorString?: string; label?: string }> : [];
    const checkboxTabs = Array.isArray(signer.checkboxTabs) ? signer.checkboxTabs as Array<{ anchorString?: string; label?: string }> : [];

    return [
      ...scalarAnchors.map(([kind, anchor]) => ({ anchor, kind, signerIndex })),
      ...textTabs
        .filter((tab) => tab.anchorString)
        .map((tab) => ({ anchor: String(tab.anchorString), kind: 'text field', signerIndex, label: tab.label })),
      ...checkboxTabs
        .filter((tab) => tab.anchorString)
        .map((tab) => ({ anchor: String(tab.anchorString), kind: 'checkbox', signerIndex, label: tab.label })),
    ];
  });
}

export function normalizeConnectorAction(value: unknown): ConnectorActionProposal {
  const envelope = z.object({
    provider: z.enum(CONNECTED_SERVICE_PROVIDERS),
    operation: z.enum(CONNECTOR_OPERATIONS),
    input: z.record(z.string(), z.unknown()),
  }).strict().parse(value);

  if (!supportsOperation(envelope.provider, envelope.operation)) {
    throw new Error(`${envelope.operation} is not available for ${envelope.provider}.`);
  }
  let input = inputSchemas[envelope.operation].parse(envelope.input) as Record<string, unknown>;
  if (envelope.operation === 'docusign_create_draft') {
    input = normalizeDocusignSendInput(input);
  }
  return { ...envelope, input };
}

function joined(value: unknown): string {
  return Array.isArray(value) ? value.join(', ') : String(value ?? '');
}

function clipped(value: unknown, max = 240): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

export function previewConnectorAction(action: ConnectorActionProposal): ConnectorActionPreview {
  const provider = action.provider === 'google' ? 'Google' : action.provider === 'docusign' ? 'DocuSign' : 'Microsoft';
  const i = action.input;
  switch (action.operation) {
    case 'docusign_get_envelope_status':
      return { title: 'Check DocuSign envelope status', description: 'Read the signature status of this envelope.', risk: 'read', details: [{ label: 'Envelope ID', value: String(i.envelopeId) }] };
    case 'docusign_create_draft': {
      const signers = Array.isArray(i.signers) ? (i.signers as Array<{ name?: unknown; email?: unknown }>) : [];
      const anchors = docusignDeclaredAnchorsForInput(i);
      return {
        title: 'Create DocuSign draft',
        description: 'Create a draft envelope in DocuSign — nothing is sent to signers yet. You can review or fix tab placement in DocuSign before it goes out.',
        risk: 'write',
        details: [
          { label: 'Signers', value: signers.map((s) => `${String(s.name)} <${String(s.email)}>`).join(', ') || 'None' },
          { label: 'Subject', value: String(i.subject) },
          { label: 'Document ID', value: String(i.documentId) },
          { label: 'DocuSign anchors', value: anchors.map((a) => `${a.anchor} (${a.kind}, signer ${a.signerIndex})`).join(', ') || 'None' },
        ],
      };
    }
    case 'docusign_send_approved_draft':
      return {
        title: 'Send DocuSign envelope',
        description: 'Send the previously created draft to signers now — this is the real send.',
        risk: 'send',
        details: [{ label: 'Draft request', value: String(i.draftRequestId) }],
      };
    case 'email_search':
      return { title: `Search ${provider} email`, description: 'Read message metadata matching this query.', risk: 'read', details: [{ label: 'Query', value: String(i.query) }, { label: 'Maximum results', value: String(i.maxResults) }] };
    case 'email_read':
      return { title: `Read a ${provider} email`, description: 'Read the selected message body and headers.', risk: 'read', details: [{ label: 'Message ID', value: String(i.messageId) }] };
    case 'email_create_draft':
    case 'email_send': {
      const sending = action.operation === 'email_send';
      const attachments = Array.isArray(i.attachments) ? (i.attachments as Array<{ documentId?: string; filename?: string }>) : [];
      return { title: `${sending ? 'Send' : 'Create'} ${provider} email${sending ? '' : ' draft'}`, description: sending ? 'Send this exact message to the listed recipients.' : 'Create this exact unsent draft.', risk: sending ? 'send' : 'write', details: [{ label: 'To', value: joined(i.to) }, ...(Array.isArray(i.cc) && i.cc.length ? [{ label: 'Cc', value: joined(i.cc) }] : []), { label: 'Subject', value: String(i.subject) }, { label: 'Body preview', value: clipped(i.body) }, ...(attachments.length ? [{ label: 'Attachments', value: attachments.map((a) => a.filename || a.documentId || '').join(', ') }] : [])] };
    }
    case 'calendar_list':
      return { title: `Read ${provider} calendar`, description: 'List events in this exact time range.', risk: 'read', details: [{ label: 'From', value: String(i.startDateTime) }, { label: 'To', value: String(i.endDateTime) }, { label: 'Maximum results', value: String(i.maxResults) }] };
    case 'calendar_create':
      return { title: `Create ${provider} calendar event`, description: 'Create this event and notify the listed attendees.', risk: 'write', details: [{ label: 'Title', value: String(i.title) }, { label: 'Starts', value: String(i.startDateTime) }, { label: 'Ends', value: String(i.endDateTime) }, { label: 'Attendees', value: joined(i.attendees) || 'None' }] };
    case 'file_search':
      return { title: `Search ${provider} files`, description: 'Read file metadata matching this query.', risk: 'read', details: [{ label: 'Query', value: String(i.query) }, { label: 'Maximum results', value: String(i.maxResults) }] };
    case 'file_read':
      return { title: `Read a ${provider} file`, description: 'Download and read the selected file.', risk: 'read', details: [{ label: 'File ID', value: String(i.fileId) }, ...(i.driveId ? [{ label: 'Drive ID', value: String(i.driveId) }] : [])] };
    case 'spreadsheet_read':
    case 'spreadsheet_update': {
      const writing = action.operation === 'spreadsheet_update';
      return { title: `${writing ? 'Update' : 'Read'} ${provider} spreadsheet`, description: `${writing ? 'Replace' : 'Read'} the exact approved cell range.`, risk: writing ? 'write' : 'read', details: [{ label: 'Spreadsheet ID', value: String(i.spreadsheetId) }, { label: 'Range', value: String(i.range) }, ...(writing ? [{ label: 'Rows', value: String((i.values as unknown[])?.length ?? 0) }] : [])] };
    }
    case 'meeting_create':
      return { title: `Create ${provider} meeting`, description: 'Create a meeting link with the approved details.', risk: 'write', details: [{ label: 'Title', value: String(i.title) }, ...(i.startDateTime ? [{ label: 'Starts', value: String(i.startDateTime) }, { label: 'Ends', value: String(i.endDateTime) }] : []), { label: 'Attendees', value: joined(i.attendees) || 'None' }] };
    case 'teams_list':
      return { title: `List Microsoft Teams ${String(i.resource)}`, description: 'Read the requested Teams metadata.', risk: 'read', details: [{ label: 'Resource', value: String(i.resource) }, ...(i.teamId ? [{ label: 'Team ID', value: String(i.teamId) }] : [])] };
    case 'teams_read':
      return { title: 'Read Microsoft Teams messages', description: 'Read messages from the exact approved chat or channel.', risk: 'read', details: [{ label: 'Location', value: String(i.location) }, ...(i.chatId ? [{ label: 'Chat ID', value: String(i.chatId) }] : []), ...(i.teamId ? [{ label: 'Team ID', value: String(i.teamId) }] : []), ...(i.channelId ? [{ label: 'Channel ID', value: String(i.channelId) }] : [])] };
  }
}
