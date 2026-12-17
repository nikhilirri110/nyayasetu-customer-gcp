import type PocketBase from 'pocketbase';
import { config } from '../config.js';
import { getAdmin } from '../pocketbase.js';
import { extractTextFromBuffer } from '../lib/extract-document-text.js';
import { resolveEmailAttachments, resolveVaultDocumentBytes, verifyVaultDocument, type EmailAttachmentRef, type ResolvedVaultDocumentBytes } from './attachments.js';
import { executeGoogleAction } from './google-api.js';
import { executeMicrosoftAction } from './microsoft-graph.js';
import { getConnectorAccessToken } from './token-broker.js';
import { extractDocxSearchText, validateDocusignDocxAnchorPlacement } from './docusign-docx-preflight.js';
import { validateDocusignAnchorPlacement } from './docusign-pdf-preflight.js';
import {
  docusignDeclaredAnchorsForInput,
  normalizeConnectorAction,
  previewConnectorAction,
  type ConnectorActionPreview,
  type ConnectorActionProposal,
  type StoredConnectorAction,
} from './types.js';

type AdminClient = NonNullable<Awaited<ReturnType<typeof getAdmin>>>;

function validRecordId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{8,64}$/.test(value);
}

const DOCUSIGN_MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const DOCUSIGN_ANCHOR_TOKEN = /\\[A-Za-z0-9_.:-]+\\/g;

function extensionFor(filename: string): string {
  return filename.toLowerCase().split('.').pop() || '';
}

function isPdfDocument(doc: ResolvedVaultDocumentBytes): boolean {
  return extensionFor(doc.filename) === 'pdf' || doc.fileType.toLowerCase().includes('pdf');
}

function isDocxDocument(doc: ResolvedVaultDocumentBytes): boolean {
  const fileType = doc.fileType.toLowerCase();
  return extensionFor(doc.filename) === 'docx' || fileType.includes('wordprocessingml.document');
}

function docusignDocumentKind(doc: ResolvedVaultDocumentBytes): 'pdf' | 'docx' | null {
  if (isPdfDocument(doc)) return 'pdf';
  if (isDocxDocument(doc)) return 'docx';
  return null;
}

function arrayBufferFor(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

async function validateDocusignDocument(doc: ResolvedVaultDocumentBytes, proposal: ConnectorActionProposal): Promise<void> {
  const kind = docusignDocumentKind(doc);
  if (!kind) {
    throw new Error(
      `"${doc.name}" is ${doc.filename || doc.fileType}, but this DocuSign workflow currently supports DocuSign-ready DOCX or searchable PDF files. ` +
        'Regenerate or save the document as a Word .docx or searchable PDF with the required signature anchors, then request approval again.',
    );
  }
  if (doc.bytes.length > DOCUSIGN_MAX_DOCUMENT_BYTES) {
    throw new Error(`"${doc.name}" is ${(doc.bytes.length / 1024 / 1024).toFixed(1)}MB, over the DocuSign document limit.`);
  }
  if (kind === 'pdf' && !doc.bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new Error(`"${doc.name}" is not a valid PDF file. Regenerate it as a searchable PDF before requesting DocuSign approval.`);
  }
  if (kind === 'docx' && !doc.bytes.subarray(0, 2).equals(Buffer.from('PK'))) {
    throw new Error(`"${doc.name}" is not a valid DOCX file. Regenerate it as a Word .docx before requesting DocuSign approval.`);
  }
  // Anchor validation runs BEFORE the approval gate below on purpose: it lets an
  // agent self-test a not-yet-approved document (call this same request path,
  // read the anchor error, fix it, retry) so it only ever asks a human to click
  // "Approve for DocuSign" once, on a document already known to pass every
  // anchor check. Without this ordering, "not approved" would always fire
  // first and hide anchor problems until after approval — forcing an
  // approve → fail → re-approve loop instead of catching it beforehand.
  const declaredAnchors = docusignDeclaredAnchorsForInput(proposal.input);
  const anchors = declaredAnchors.map((declared) => declared.anchor);
  const rawText = doc.bytes.toString('utf8');
  let text = rawText;
  if (kind === 'docx') {
    text = await extractDocxSearchText(doc.bytes, doc.name);
  }
  if (kind === 'pdf') {
    const extracted = await extractTextFromBuffer(arrayBufferFor(doc.bytes), doc.filename, doc.fileType);
    if (extracted.status === 'success' && extracted.text.trim()) {
      text = extracted.text;
    }
  }
  if (!text.trim()) {
    throw new Error(`Could not verify DocuSign anchors in "${doc.name}". Save a searchable PDF or Word .docx with exact anchors such as \\s1\\ and \\s2\\, then retry.`);
  }

  const documentAnchors = new Map<string, number>();
  for (const match of text.matchAll(DOCUSIGN_ANCHOR_TOKEN)) {
    const anchor = match[0];
    documentAnchors.set(anchor, (documentAnchors.get(anchor) ?? 0) + 1);
  }

  const declared = new Set(anchors);
  const undeclared = [...documentAnchors.keys()].filter((anchor) => !declared.has(anchor));
  if (undeclared.length) {
    const undeclaredDates = undeclared.filter((anchor) => /^\\d\d+\\$/.test(anchor));
    const onlyDateAnchors = undeclaredDates.length === undeclared.length;
    const dateHint = onlyDateAnchors
      ? ' These look like signed-date anchors. Keep the approved document and declare matching dateAnchorString values on the relevant signers; do not remove the date fields or create a replacement document.'
      : '';
    throw new Error(
      `"${doc.name}" contains DocuSign-looking anchor(s) that are not declared in the envelope payload: ` +
        `${undeclared.join(', ')}. Declare matching DocuSign tabs before requesting approval.${dateHint}`,
    );
  }

  const duplicate = [...documentAnchors.entries()].filter(([anchor, count]) => declared.has(anchor) && count > 1);
  if (duplicate.length) {
    throw new Error(
      `"${doc.name}" repeats declared DocuSign anchor(s): ${duplicate.map(([anchor, count]) => `${anchor} (${count}x)`).join(', ')}. ` +
        'Use one unique hidden anchor per DocuSign field.',
    );
  }

  const missing = anchors.filter((anchor) => !documentAnchors.has(anchor));
  if (missing.length) {
    throw new Error(`"${doc.name}" is missing required DocuSign anchor(s): ${missing.join(', ')}. Fix the document before requesting approval.`);
  }

  if (kind === 'pdf') {
    await validateDocusignAnchorPlacement(doc.bytes, declaredAnchors, doc.name);
  } else {
    await validateDocusignDocxAnchorPlacement(doc.bytes, declaredAnchors, doc.name);
  }

  if (!doc.approved) {
    throw new Error(
      `"${doc.name}" passed every DocuSign anchor check and has not been approved yet. Ask the user to preview ` +
        'the saved document and click "Approve for DocuSign" before requesting the DocuSign send confirmation again.',
    );
  }
}

// Any operation that carries a case-vault document id (DocuSign's documentId,
// email attachments) must prove that id is real and belongs to this user
// BEFORE a human ever sees the approval card for it. Without this, an agent
// that never actually got a real id back (e.g. because save_to_vault failed)
// can still pass an invented string through the permissive shortId schema,
// get it rubber-stamped by a user who has no way to tell it's fake, and only
// discover the failure after the action is approved. On success, the
// preview's raw id is swapped for the document's real name so what the user
// approves is legible, not a bare id string.
const DOCUSIGN_DOCUMENT_OPERATIONS = new Set(['docusign_create_draft']);

// A docusign_create_draft execution's result (envelope id, resolved tab
// snapshot, Sender View URL) is stored back onto that SAME connector_action_requests
// row's action_input, as a sibling key next to the original provider/operation/input
// — no separate table needed, this field is already unstructured JSON and this
// row is never re-parsed through the strict zod schema after it executes.
export interface DocusignDraftState {
  envelopeId: string;
  signerRecipientIds: string[];
  tabSnapshot: unknown;
  senderViewUrl: string;
  sent?: boolean;
}

// docusign_send_approved_draft never carries a vault document id — it
// references the EARLIER docusign_create_draft request by id (the
// connectorAction.id the agent already saw when it made that call), which is
// where the real envelope id and tab snapshot live. Confirm that row is real,
// is this user's, actually completed a docusign_create_draft, and hasn't
// already been sent BEFORE a human ever sees an approval card for it — same
// reasoning as verifyDocumentReferences below, just for a different kind of
// reference.
async function verifyDocusignDraftReference(admin: AdminClient, userId: string, draftRequestId: string): Promise<void> {
  let record: any;
  try {
    record = await admin.collection('connector_action_requests').getOne(draftRequestId);
  } catch {
    throw new Error(
      `Draft request "${draftRequestId}" was not found. It must be the connectorAction.id returned by a prior ` +
        'docusign_create_draft call, never invented or guessed.',
    );
  }
  if (record.user !== userId || record.operation !== 'docusign_create_draft') {
    throw new Error(`Draft request "${draftRequestId}" was not found, or is not accessible to you.`);
  }
  if (record.status !== 'completed') {
    throw new Error(`That docusign_create_draft request is "${record.status}", not completed — it never produced a real draft.`);
  }
  const draftState = record.action_input?.docusignDraftState as DocusignDraftState | undefined;
  if (!draftState) {
    throw new Error(`Draft request "${draftRequestId}" has no recorded draft state.`);
  }
  if (draftState.sent) {
    throw new Error('This DocuSign draft has already been sent and cannot be sent again.');
  }
}

async function verifyDocumentReferences(
  proposal: ConnectorActionProposal,
  preview: ConnectorActionPreview,
  pb: PocketBase | undefined,
  admin: AdminClient,
  userId: string,
): Promise<void> {
  if (proposal.operation === 'docusign_send_approved_draft') {
    await verifyDocusignDraftReference(admin, userId, proposal.input.draftRequestId as string);
    return;
  }

  let documentIds: string[] = [];
  if (DOCUSIGN_DOCUMENT_OPERATIONS.has(proposal.operation)) {
    documentIds = [proposal.input.documentId as string];
  } else if (proposal.operation === 'email_send' || proposal.operation === 'email_create_draft') {
    const attachments = proposal.input.attachments as EmailAttachmentRef[] | undefined;
    documentIds = attachments?.map((a) => a.documentId) ?? [];
  }
  if (!documentIds.length) return;
  if (!pb) {
    throw new Error("This action references a case vault document, but the user's session is unavailable to verify it.");
  }

  const names = new Map<string, string>();
  if (DOCUSIGN_DOCUMENT_OPERATIONS.has(proposal.operation)) {
    const doc = await resolveVaultDocumentBytes(pb, proposal.input.documentId as string);
    await validateDocusignDocument(doc, proposal);
    names.set(doc.id, doc.name);
  } else {
    for (const id of documentIds) {
      const doc = await verifyVaultDocument(pb, id);
      names.set(id, doc.name);
    }
  }

  for (const detail of preview.details) {
    if (DOCUSIGN_DOCUMENT_OPERATIONS.has(proposal.operation) && detail.label === 'Document ID') {
      const name = names.get(detail.value);
      if (name) detail.value = `${name} (vault id: ${detail.value})`;
    } else if (detail.label === 'Attachments') {
      detail.value = documentIds.map((id) => names.get(id) ?? id).join(', ');
    }
  }
}

export async function createConnectorActionRequest(args: {
  userId: string;
  chatId: string;
  runId: string;
  proposal: unknown;
  admin?: AdminClient;
  // The user's own PocketBase client — required whenever the proposal
  // references a case-vault document, so verifyDocumentReferences can check
  // it under the user's own PocketBase access rules (same as attachments.ts).
  pb?: PocketBase;
}): Promise<StoredConnectorAction> {
  if (!args.userId || !args.chatId || !args.runId) throw new Error('Connector action context is incomplete.');
  const proposal = normalizeConnectorAction(args.proposal);
  const preview = previewConnectorAction(proposal);
  const admin = args.admin ?? (await getAdmin());
  if (!admin) throw new Error('Connector action storage is not configured.');
  await verifyDocumentReferences(proposal, preview, args.pb, admin, args.userId);
  const expiresAt = new Date(Date.now() + config.connectorActionTtlMinutes * 60_000).toISOString();
  return admin.collection('connector_action_requests').create<StoredConnectorAction>({
    user: args.userId,
    chat_id: args.chatId,
    run_id: args.runId,
    provider: proposal.provider,
    operation: proposal.operation,
    action_input: proposal,
    preview,
    status: 'pending',
    expires_at: expiresAt,
  });
}

export async function executeApprovedConnectorAction(args: {
  userId: string;
  runId: string;
  actionId: string;
  admin?: AdminClient;
  // The case this run belongs to — threaded into docusign_create_draft so its
  // Sender View returnUrl can drop the user back into this exact chat.
  caseId?: string;
  // The user's own PocketBase client — needed only when the approved action
  // carries email attachments, to resolve vault document ids into file bytes
  // under PocketBase's normal access rules (see connectors/attachments.ts).
  pb?: PocketBase;
  execute?: (proposal: ConnectorActionProposal, accessToken: string) => Promise<unknown>;
  getAccessToken?: typeof getConnectorAccessToken;
}): Promise<unknown> {
  if (!validRecordId(args.actionId)) throw new Error('Invalid connector action approval.');
  const admin = args.admin ?? (await getAdmin());
  if (!admin) throw new Error('Connector action storage is not configured.');

  const record = await admin.collection('connector_action_requests').getOne<any>(args.actionId);
  if (record.user !== args.userId) throw new Error('This connector action was approved for a different user.');
  if (record.status !== 'approved') throw new Error('This connector action is not approved.');
  const expiresAt = Date.parse(record.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await admin.collection('connector_action_requests').update(record.id, { status: 'failed', error: 'Approval expired.' });
    throw new Error('This connector approval expired. Request a new confirmation.');
  }

  const proposal = normalizeConnectorAction(record.action_input);
  if (proposal.provider !== record.provider || proposal.operation !== record.operation) {
    throw new Error('Stored connector action failed its integrity check.');
  }

  let resolvedProposal = proposal;
  if (proposal.operation === 'email_send' || proposal.operation === 'email_create_draft') {
    const attachmentRefs = proposal.input.attachments as EmailAttachmentRef[] | undefined;
    if (attachmentRefs && attachmentRefs.length) {
      if (!args.pb) throw new Error("Attachments require the user's PocketBase session, which is unavailable for this run.");
      const attachments = await resolveEmailAttachments(args.pb, attachmentRefs);
      resolvedProposal = { ...proposal, input: { ...proposal.input, attachments } };
    }
  } else if (proposal.operation === 'docusign_create_draft') {
    if (!args.pb) throw new Error("DocuSign requires the user's PocketBase session, which is unavailable for this run.");
    const doc = await resolveVaultDocumentBytes(args.pb, proposal.input.documentId as string);
    await validateDocusignDocument(doc, proposal);
    resolvedProposal = {
      ...proposal,
      input: {
        ...proposal.input,
        _documentBytesBase64: doc.contentBase64,
        _documentFilename: doc.filename,
        ...(proposal.operation === 'docusign_create_draft'
          ? { _caseId: args.caseId, _chatId: record.chat_id, _draftRequestId: record.id }
          : {}),
      },
    };
  } else if (proposal.operation === 'docusign_send_approved_draft') {
    const draftRequest = await admin.collection('connector_action_requests').getOne<any>(proposal.input.draftRequestId as string);
    if (draftRequest.user !== args.userId) throw new Error('This DocuSign draft was created by a different user.');
    const draftState = draftRequest.action_input?.docusignDraftState as DocusignDraftState | undefined;
    if (!draftState) throw new Error('This DocuSign draft request has no recorded draft state.');
    resolvedProposal = {
      ...proposal,
      input: {
        ...proposal.input,
        _envelopeId: draftState.envelopeId,
        _signerRecipientIds: draftState.signerRecipientIds,
        _tabSnapshot: draftState.tabSnapshot,
      },
    };
  }

  // The unique relation index is the replay/concurrency gate. All deterministic
  // local validation above runs before this point so a bad document does not burn
  // an approval; the lock is still created before token lookup/provider I/O.
  try {
    await admin.collection('connector_action_executions').create({
      action: record.id,
      user: args.userId,
      run_id: args.runId,
    });
  } catch {
    throw new Error('This connector action has already been executed or is already running.');
  }

  await admin.collection('connector_action_requests').update(record.id, { status: 'executing', error: '' });

  try {
    const token = await (args.getAccessToken ?? getConnectorAccessToken)({
      userId: args.userId,
      provider: proposal.provider,
      operation: proposal.operation,
    });

    let execute;
    if (args.execute) {
      execute = args.execute;
    } else if (proposal.provider === 'google') {
      execute = executeGoogleAction;
    } else if (proposal.provider === 'docusign') {
      const { executeDocusignAction } = await import('./docusign-api.js');
      execute = executeDocusignAction;
    } else {
      execute = executeMicrosoftAction;
    }

    let result = await execute(resolvedProposal, token);

    if (proposal.operation === 'docusign_create_draft') {
      // Store the draft state (envelope id, tab snapshot, Sender View URL) back
      // onto THIS SAME request row's action_input — this row is never re-parsed
      // through the strict schema again once executed, so a sibling key here is
      // safe, and it avoids a whole separate table for state that's really just
      // "extra detail about this one action."
      await admin.collection('connector_action_requests').update(record.id, {
        action_input: { ...record.action_input, docusignDraftState: result },
      });
      // The agent already saw this row's id (connectorAction.id) when it made
      // the original request — echo it back as draftRequestId so it doesn't
      // have to reach back through its own context to find it again.
      result = { ...(result as object), draftRequestId: record.id };
    } else if (proposal.operation === 'docusign_send_approved_draft') {
      const draftRequestId = proposal.input.draftRequestId as string;
      const draftRequest = await admin.collection('connector_action_requests').getOne<any>(draftRequestId);
      await admin.collection('connector_action_requests').update(draftRequestId, {
        action_input: {
          ...draftRequest.action_input,
          docusignDraftState: { ...draftRequest.action_input.docusignDraftState, sent: true },
        },
      });
    }

    await admin.collection('connector_action_requests').update(record.id, {
      status: 'completed',
      executed_at: new Date().toISOString(),
      result_summary: `${proposal.operation} completed`,
    });
    return result;
  } catch (error) {
    const message = (error as Error).message.slice(0, 500);
    await admin.collection('connector_action_requests').update(record.id, {
      status: 'failed',
      executed_at: new Date().toISOString(),
      error: message,
    }).catch(() => {});
    throw error;
  }
}
