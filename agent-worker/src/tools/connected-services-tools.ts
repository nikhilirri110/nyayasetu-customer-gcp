import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type PocketBase from 'pocketbase';
import { createConnectorActionRequest, executeApprovedConnectorAction } from '../connectors/execute-action.js';
import { CONNECTED_SERVICE_PROVIDERS, CONNECTOR_OPERATIONS } from '../connectors/types.js';

export interface ConnectedServicesContext {
  userId?: string;
  chatId?: string;
  runId?: string;
  approvedActionId?: string;
  // The case this run belongs to, if any — needed to build a real
  // returnUrl (/dashboard/{caseId}/assistant/{chatId}) for DocuSign's
  // Sender View so it drops the user back into this exact conversation.
  caseId?: string;
  // The user's own PocketBase client — threaded through to resolve email
  // attachments (vault document ids) into file bytes at execution time.
  pb?: PocketBase;
}

function textResult(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], isError };
}

export function buildConnectedServicesMcpServer(ctx: ConnectedServicesContext) {
  let requestedThisRun = false;

  const requestAction = tool(
    'request_connected_service_action',
    'Request the user\'s confirmation for exactly one Google, Microsoft, or DocuSign operation. ' +
      'This tool does NOT access the provider. Use it before EVERY email, calendar, file, ' +
      'spreadsheet, meeting, Teams, or DocuSign sending operation. Supply the complete exact ' +
      'arguments the eventual operation must use. After it succeeds, STOP and wait for the ' +
      'user to approve the confirmation card. There are no delete/void/cancel operations.\n\n' +
      'To attach a case vault document to email_send or email_create_draft, set ' +
      'input.attachments to an array of { documentId, filename? } — documentId is the id from ' +
      'list_vault / search_case_files / save_to_vault\'s result (never invent one). Up to 5 ' +
      'attachments, 3MB each. If the user asks to email a document you just generated, call ' +
      'save_to_vault first and use the returned document id as the attachment. ' +
      'DocuSign is a TWO-STEP flow — docusign_create_draft, then (after the user is ready) ' +
      'docusign_send_approved_draft. docusign_send_envelope is disabled; never use it. ' +
      'docusign_create_draft NEVER sends anything to signers — it only creates a draft envelope in DocuSign ' +
      'and returns a senderViewUrl the user can open to visually check (and, if needed, drag-fix) tab placement ' +
      'in DocuSign\'s own editor before anything goes out. Its result also includes draftRequestId, which is the ' +
      'SAME connectorAction.id this tool call already returned you — remember it, you need it for the second ' +
      'step, but you never have to guess or invent it since it is just the id of this very request. Tell the ' +
      'user the draft passed every automated placement check and give ' +
      'them the senderViewUrl to open if they want to double check placement themselves; do NOT ask them to ' +
      'approve/send yet at this point. ' +
      'Only once the user says they are done (or is simply ready to proceed) do you call ' +
      'docusign_send_approved_draft with { draftRequestId } — this is the actual send. Its result includes ' +
      '`changed: boolean`, telling you whether the user\'s tab positions differ from what they were right after ' +
      'the draft was created. Phrase your one confirmation before this call accordingly: if changed is true, ' +
      'something like "You adjusted placement — ready to send now?"; if false, "No changes were made since you ' +
      'opened the editor — still good to send as-is?" Ask this exactly once per draft; do not re-request the ' +
      'same draftRequestId twice. ' +
      'For docusign_create_draft, input.documentId must be the exact id save_to_vault ' +
      '(or list_vault / search_case_files) returned for a DocuSign-ready DOCX or searchable PDF. ' +
      'Prefer DOCX when the source is Word-authored or the agent generated a Word document; do not force a LISA-side PDF conversion just to route through DocuSign. ' +
      'For DOCX, anchors must be plain machine-readable text runs styled white/background-colored if they should be invisible. Do not use Word Hidden/vanish formatting, fields, images, or text boxes for anchors; those can exist in the DOCX while disappearing from DocuSign conversion. ' +
      'The full input shape for docusign_create_draft is { documentId, subject, message?, signers: [...] }. ' +
      'input.subject (required, max 255 chars) is the DocuSign envelope subject line the signer sees by email — ' +
      'ask the user for it as part of the same batched question as signer names/emails, not as a separate follow-up. ' +
      'input.message (optional) is the envelope email body text. ' +
      'Every signer object requires a non-empty name and email for DocuSign routing/notification purposes, even if ' +
      'the visible document itself leaves the printed name/title blank for a test run — the two are independent: ' +
      'a signer always needs a real name and email to route to, regardless of what the document body shows. Ask for ' +
      'both up front if not already given. ' +
      'The document must contain exact DocuSign anchor tokens matching every declared tab. ' +
      'Each signer\'s SIGNATURE anchor auto-defaults to \\s1\\, \\s2\\, ... by signer index — leave the signer\'s ' +
      '`anchorString` field OMITTED entirely unless the document\'s actual signature anchor token deviates from that ' +
      'exact default convention, in which case (and ONLY in that case) set `anchorString` to the real token. ' +
      'There is no field named signatureAnchorString or signHereAnchorString — the ONLY signature-anchor field name ' +
      'is `anchorString`, and most documents need it omitted, not set. ' +
      'If the document needs ' +
      'other recipient fields, declare their anchors explicitly on the signer: ' +
      'initialAnchorString (for example \\i1\\), dateAnchorString (\\d1\\), ' +
      'emailAnchorString (\\email1\\), nameAnchorString (\\name1\\), companyAnchorString ' +
      '(\\company1\\), titleAnchorString (\\title1\\), textTabs, and checkboxTabs. ' +
      'The complete set of valid keys on a signer object is: name, email, routingOrder, anchorString, ' +
      'dateAnchorString, initialAnchorString, emailAnchorString, nameAnchorString, companyAnchorString, ' +
      'titleAnchorString, textTabs, checkboxTabs — no other key name is accepted, and guessing a synonym for any ' +
      'of these (e.g. signHereTabs, signatureAnchorString) is rejected as an unrecognized field rather than silently ' +
      'ignored, so use these exact names. ' +
      'Signers route in parallel ' +
      'by default; only set increasing routingOrder values when the user asks for sequential signing. ' +
      'These anchor fields go DIRECTLY on the signer object in input.signers[] — e.g. ' +
      '{ name, email, dateAnchorString: "\\\\d1\\\\", nameAnchorString: "\\\\name1\\\\", textTabs: [...] }. ' +
      'Do NOT nest them under a signer.tabs object with keys like signHereTabs/dateSignedTabs/fullNameTabs ' +
      '— that is the DocuSign REST API\'s own envelope shape, which this tool builds internally; ' +
      'sending that nested shape here is rejected as an unrecognized field. ' +
      'Every anchor must be a unique backslash-wrapped token present exactly once in the routable DOCX or searchable PDF. ' +
      'Use hidden white 2pt anchor text at the intended field location; do not show raw anchor tokens ' +
      'as visible placeholders. A document containing undeclared anchor tokens will be rejected. ' +
      'For docusign_create_draft specifically: the document must be approved by the user for DocuSign review ' +
      'before this call can actually succeed — but anchor validation runs independent of approval, so call this ' +
      'tool FIRST, before the document is approved, to self-test your signer/anchor payload. If the only error ' +
      'you get back is "has not been approved yet," every anchor check passed — that is your signal to stop and ' +
      'ask the user to preview and click Approve for DocuSign, then call this again with the same payload. Any ' +
      'OTHER error (missing/duplicate/undeclared/misplaced anchor, unsupported format) is a real defect: fix it ' +
      'and self-test again before asking for approval. Never pass a filename or guessed id. If DocuSign preflight reports undeclared ' +
      'anchors, do not remove fields or create a replacement document; declare the matching tabs in the envelope ' +
      'payload and retry against the same document. Only regenerate the document when anchors are missing, ' +
      'duplicated, unsupported, or physically misplaced — a misplaced anchor is one of the cases where editing ' +
      'the same document is the correct fix, not a "replacement." Do not ask for connector confirmation, and do ' +
      'not tell the user to approve, until this self-test only reports "has not been approved yet."',
    {
      provider: z.enum(CONNECTED_SERVICE_PROVIDERS),
      operation: z.enum(CONNECTOR_OPERATIONS),
      input: z
        .record(z.string(), z.unknown())
        .describe('Exact provider-operation arguments shown to and approved by the user.'),
    },
    async (proposal) => {
      if (!ctx.userId || !ctx.chatId || !ctx.runId) return textResult('Connector action context is unavailable.', true);
      if (requestedThisRun) return textResult('A connector confirmation is already pending from this run. Stop and wait for the user.', true);
      requestedThisRun = true;
      try {
        const record = await createConnectorActionRequest({
          userId: ctx.userId,
          chatId: ctx.chatId,
          runId: ctx.runId,
          proposal,
          pb: ctx.pb,
        });
        return textResult(JSON.stringify({
          status: 'awaiting_connector_confirmation',
          connectorAction: {
            id: record.id,
            provider: record.provider,
            operation: record.operation,
            preview: record.preview,
            expiresAt: record.expires_at,
          },
          message: 'Confirmation requested. STOP now. Do not call another connector tool or continue the task until the user approves.',
        }));
      } catch (error) {
        requestedThisRun = false;
        return textResult(`Could not request connector confirmation: ${(error as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  );

  const executeAction = tool(
    'execute_approved_connected_service_action',
    'Execute the single exact Google, Microsoft, or DocuSign action the user approved for this run. ' +
      'This tool accepts no action arguments: user, provider, operation, recipients, query, ' +
      'IDs, and content are loaded from the server-side approval. Call it exactly once, then ' +
      'use its result to complete the user\'s task.',
    {},
    async () => {
      if (!ctx.userId || !ctx.runId || !ctx.approvedActionId) {
        return textResult('No approved connector action is bound to this run.', true);
      }
      try {
        const result = await executeApprovedConnectorAction({
          userId: ctx.userId,
          runId: ctx.runId,
          actionId: ctx.approvedActionId,
          caseId: ctx.caseId,
          pb: ctx.pb,
        });
        return textResult(JSON.stringify({ status: 'completed', result }));
      } catch (error) {
        return textResult(`Approved connector action failed: ${(error as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true } },
  );

  return createSdkMcpServer({
    name: 'connected-services',
    version: '0.1.0',
    // Do not even register both control tools in one run. The allowlist in
    // agent.ts repeats this boundary as defense in depth.
    tools: ctx.approvedActionId ? [executeAction] : [requestAction],
  });
}

export const CONNECTED_SERVICES_REQUEST_TOOL = 'mcp__connected_services__request_connected_service_action';
export const CONNECTED_SERVICES_EXECUTE_TOOL = 'mcp__connected_services__execute_approved_connected_service_action';
