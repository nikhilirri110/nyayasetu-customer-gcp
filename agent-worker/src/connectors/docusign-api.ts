import type { ConnectorActionProposal } from './types.js';
import { config } from '../config.js';

const DOCUSIGN_ACCOUNT_BASE_URL = process.env.DOCUSIGN_BASE_URL || 'https://account-d.docusign.com';

// A tab's resolved position, as DocuSign reports it back — used both as the
// snapshot taken right after a draft is created and as the "current" read
// taken again before the final send, so the two can be diffed to tell
// whether the user actually moved anything in DocuSign's own Sender View.
export interface ResolvedDocusignTab {
  recipientId: string;
  tabId: string;
  kind: string;
  pageNumber?: string;
  xPosition?: string;
  yPosition?: string;
}

interface DocusignSignerInput {
  name: string;
  email: string;
  routingOrder?: number;
  anchorString?: string;
  dateAnchorString?: string;
  initialAnchorString?: string;
  emailAnchorString?: string;
  nameAnchorString?: string;
  companyAnchorString?: string;
  titleAnchorString?: string;
  signatureTabWidthPx?: number;
  signatureTabHeightPx?: number;
  textTabs?: Array<{
    label: string;
    anchorString: string;
    required?: boolean;
    value?: string;
  }>;
  checkboxTabs?: Array<{
    label?: string;
    anchorString: string;
    required?: boolean;
    selected?: boolean;
  }>;
}

function anchoredTab(anchorString: string, extras: Record<string, unknown> = {}) {
  return {
    anchorString,
    anchorUnits: 'mms',
    anchorYOffset: '0',
    anchorXOffset: '0',
    anchorIgnoreIfNotPresent: 'false',
    ...extras,
  };
}

function signatureAnchorTab(anchorString: string, widthPx?: number, heightPx?: number) {
  return anchoredTab(anchorString, {
    // No vertical shift: stamp at the anchor's actual position. A prior fixed
    // -7mm nudge (tuned for one document's line spacing) shifted the stamp
    // into the line above on documents with different spacing.
    anchorYOffset: '0',
    anchorXOffset: '0',
    // DocuSign's default SignHere stamp is wide enough to bleed into an
    // adjacent column on narrow multi-signer layouts (e.g. side-by-side
    // signature blocks in a table). Constrain it to a size that fits inside
    // a typical single-signer block unless the caller overrides it.
    width: String(widthPx ?? 60),
    height: String(heightPx ?? 20),
  });
}

export function buildDocusignEnvelopePayload(input: Record<string, unknown>, opts?: { status?: 'sent' | 'created' }) {
  const { subject, message, signers, _documentBytesBase64, _documentFilename } = input as {
    subject?: string;
    message?: string;
    signers?: DocusignSignerInput[];
    _documentBytesBase64?: string;
    _documentFilename?: string;
  };

  if (!_documentBytesBase64) throw new Error('Missing document bytes for DocuSign envelope.');
  if (!_documentFilename) throw new Error('Missing document filename for DocuSign envelope.');
  if (!Array.isArray(signers) || !signers.length) throw new Error('DocuSign envelope requires at least one signer.');

  return {
    emailSubject: subject || 'Please sign this document',
    emailBlurb: message || '',
    status: opts?.status ?? 'created',
    documents: [
      {
        documentBase64: _documentBytesBase64,
        name: _documentFilename,
        fileExtension: _documentFilename.split('.').pop() || 'pdf',
        documentId: '1',
      },
    ],
    recipients: {
      signers: signers.map((signer, index) => {
        const recipientId = (index + 1).toString();
        const routingOrder = signer.routingOrder ?? 1;
        const tabs: any = {
          signHereTabs: [
            signatureAnchorTab(
              signer.anchorString || `\\s${index + 1}\\`,
              signer.signatureTabWidthPx,
              signer.signatureTabHeightPx,
            ),
          ],
        };

        if (signer.dateAnchorString) {
          tabs.dateSignedTabs = [anchoredTab(signer.dateAnchorString)];
        }

        if (signer.initialAnchorString) {
          tabs.initialHereTabs = [anchoredTab(signer.initialAnchorString)];
        }

        if (signer.emailAnchorString) {
          tabs.emailTabs = [anchoredTab(signer.emailAnchorString)];
        }

        if (signer.nameAnchorString) {
          tabs.fullNameTabs = [anchoredTab(signer.nameAnchorString)];
        }

        if (signer.companyAnchorString) {
          tabs.companyTabs = [anchoredTab(signer.companyAnchorString)];
        }

        if (signer.titleAnchorString) {
          tabs.titleTabs = [anchoredTab(signer.titleAnchorString)];
        }

        if (signer.textTabs?.length) {
          tabs.textTabs = signer.textTabs.map((tab) => anchoredTab(tab.anchorString, {
            tabLabel: tab.label,
            required: tab.required === false ? 'false' : 'true',
            ...(tab.value !== undefined ? { value: tab.value } : {}),
          }));
        }

        if (signer.checkboxTabs?.length) {
          tabs.checkboxTabs = signer.checkboxTabs.map((tab, tabIndex) => anchoredTab(tab.anchorString, {
            tabLabel: tab.label || `checkbox_${recipientId}_${tabIndex + 1}`,
            required: tab.required ? 'true' : 'false',
            selected: tab.selected ? 'true' : 'false',
          }));
        }

        return {
          email: signer.email,
          name: signer.name,
          recipientId,
          routingOrder: routingOrder.toString(),
          tabs,
        };
      }),
    },
  };
}

// Opens DocuSign's own Sender View on a draft envelope, letting a human drag
// tabs to fix placement DocuSign's real renderer disagrees with our anchors
// on. sendButtonAction:'redirect' is load-bearing: it's what stops the human
// from actually sending from inside DocuSign's UI (the button becomes
// "Continue" and just redirects to returnUrl instead) — control over the
// real send always comes back to docusign_send_approved_draft. Every
// boolean-looking setting must be the STRING "false"/"true", not a JSON
// boolean — DocuSign's schema types them as strings and silently ignores a
// real boolean, which is why an earlier attempt at this showed the default
// Send/Back buttons instead of the customized ones. viewAccess is likewise
// required — omitting it produced the same silent-ignore symptom.
async function requestDocusignSenderView(
  baseUri: string,
  accountId: string,
  envelopeId: string,
  accessToken: string,
  returnUrl: string,
): Promise<string> {
  const res = await fetch(`${baseUri}/restapi/v2.1/accounts/${accountId}/envelopes/${envelopeId}/views/sender`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      returnUrl,
      viewAccess: 'envelope',
      settings: {
        startingScreen: 'Tagger',
        sendButtonAction: 'redirect',
        showBackButton: 'false',
        backButtonAction: 'redirect',
      },
    }),
  });
  if (!res.ok) throw new Error(`DocuSign Sender View request failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { url: string };
  return body.url;
}

const DOCUSIGN_TAB_KINDS = [
  'signHereTabs',
  'dateSignedTabs',
  'initialHereTabs',
  'fullNameTabs',
  'emailTabs',
  'companyTabs',
  'titleTabs',
  'textTabs',
  'checkboxTabs',
] as const;

// Reads back where DocuSign actually resolved every tab for one recipient —
// used both right after draft creation (the "before" snapshot) and again
// right before the final send (the "after" read), so the two can be diffed
// to tell whether the user moved anything in Sender View.
async function fetchResolvedDocusignTabs(
  baseUri: string,
  accountId: string,
  envelopeId: string,
  recipientId: string,
  accessToken: string,
): Promise<ResolvedDocusignTab[]> {
  const res = await fetch(
    `${baseUri}/restapi/v2.1/accounts/${accountId}/envelopes/${envelopeId}/recipients/${recipientId}/tabs?include_anchor_tab_locations=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) throw new Error(`DocuSign tab lookup failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as Record<string, unknown>;

  const tabs: ResolvedDocusignTab[] = [];
  for (const kind of DOCUSIGN_TAB_KINDS) {
    const list = Array.isArray(body[kind]) ? (body[kind] as Array<Record<string, unknown>>) : [];
    for (const tab of list) {
      tabs.push({
        recipientId,
        tabId: String(tab.tabId ?? ''),
        kind,
        pageNumber: tab.pageNumber !== undefined ? String(tab.pageNumber) : undefined,
        xPosition: tab.xPosition !== undefined ? String(tab.xPosition) : undefined,
        yPosition: tab.yPosition !== undefined ? String(tab.yPosition) : undefined,
      });
    }
  }
  return tabs;
}

// A tab counts as "moved" past a small tolerance rather than any pixel
// difference — DocuSign's own re-render of an untouched tab can wobble by a
// unit or two, which would otherwise falsely report "you made changes" on
// every single draft.
const TAB_POSITION_TOLERANCE = 2;

export function docusignTabsChanged(before: ResolvedDocusignTab[], after: ResolvedDocusignTab[]): boolean {
  if (before.length !== after.length) return true;
  const beforeByKey = new Map(before.map((tab) => [`${tab.recipientId}:${tab.tabId || tab.kind}`, tab]));
  for (const tab of after) {
    const key = `${tab.recipientId}:${tab.tabId || tab.kind}`;
    const prior = beforeByKey.get(key);
    if (!prior) return true;
    if (String(prior.pageNumber ?? '') !== String(tab.pageNumber ?? '')) return true;
    const dx = Math.abs(Number(tab.xPosition ?? 0) - Number(prior.xPosition ?? 0));
    const dy = Math.abs(Number(tab.yPosition ?? 0) - Number(prior.yPosition ?? 0));
    if (dx > TAB_POSITION_TOLERANCE || dy > TAB_POSITION_TOLERANCE) return true;
  }
  return false;
}

export async function executeDocusignAction(proposal: ConnectorActionProposal, accessToken: string): Promise<unknown> {
  const { operation, input } = proposal;

  const userInfoRes = await fetch(`${DOCUSIGN_ACCOUNT_BASE_URL}/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!userInfoRes.ok) throw new Error('Failed to fetch DocuSign account details using access token.');

  const userInfo = (await userInfoRes.json()) as { accounts?: Array<{ account_id: string; base_uri: string; is_default?: boolean }> };
  const defaultAccount = userInfo.accounts?.find((acc) => acc.is_default) || userInfo.accounts?.[0];
  if (!defaultAccount) throw new Error('No DocuSign accounts found for this user.');

  const accountId = defaultAccount.account_id;
  const baseUri = defaultAccount.base_uri;

  if (operation === 'docusign_get_envelope_status') {
    const { envelopeId } = input as any;
    const response = await fetch(`${baseUri}/restapi/v2.1/accounts/${accountId}/envelopes/${envelopeId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`DocuSign API error: ${response.status} ${errorText}`);
    }
    return response.json();
  }

  if (operation === 'docusign_create_draft') {
    const payload = buildDocusignEnvelopePayload(input, { status: 'created' });
    const envRes = await fetch(`${baseUri}/restapi/v2.1/accounts/${accountId}/envelopes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!envRes.ok) throw new Error(`DocuSign API error: ${envRes.status} ${await envRes.text()}`);
    const env = (await envRes.json()) as { envelopeId: string };

    const { signers, _caseId, _chatId, _draftRequestId } = input as {
      signers?: DocusignSignerInput[];
      _caseId?: string;
      _chatId?: string;
      _draftRequestId?: string;
    };
    // Recipient ids are deterministic — buildDocusignEnvelopePayload assigns
    // them as (index + 1).toString() in signer order, so there's no need to
    // re-fetch the envelope just to learn them back.
    const signerRecipientIds = (signers ?? []).map((_, index) => (index + 1).toString());

    const returnUrl = (() => {
      const base = config.appInternalUrl.replace(/\/+$/, '');
      if (!_caseId || !_chatId) return `${base}/dashboard`;
      const url = new URL(`${base}/dashboard/${encodeURIComponent(_caseId)}/assistant/${encodeURIComponent(_chatId)}`);
      if (_draftRequestId) {
        url.searchParams.set('docusignReturn', '1');
        url.searchParams.set('docusignDraftRequestId', _draftRequestId);
      }
      return url.toString();
    })();
    const senderViewUrl = await requestDocusignSenderView(baseUri, accountId, env.envelopeId, accessToken, returnUrl);

    const tabSnapshot: ResolvedDocusignTab[] = [];
    for (const recipientId of signerRecipientIds) {
      tabSnapshot.push(...(await fetchResolvedDocusignTabs(baseUri, accountId, env.envelopeId, recipientId, accessToken)));
    }

    return {
      envelopeId: env.envelopeId,
      status: 'created',
      signerRecipientIds,
      tabSnapshot,
      senderViewUrl,
    };
  }

  if (operation === 'docusign_send_approved_draft') {
    const { _envelopeId, _signerRecipientIds, _tabSnapshot } = input as {
      _envelopeId?: string;
      _signerRecipientIds?: string[];
      _tabSnapshot?: ResolvedDocusignTab[];
    };
    if (!_envelopeId) throw new Error('This DocuSign draft is missing its envelope id — it may have been created incorrectly.');

    const currentTabs: ResolvedDocusignTab[] = [];
    for (const recipientId of _signerRecipientIds ?? []) {
      currentTabs.push(...(await fetchResolvedDocusignTabs(baseUri, accountId, _envelopeId, recipientId, accessToken)));
    }
    const changed = docusignTabsChanged(_tabSnapshot ?? [], currentTabs);

    const sendRes = await fetch(`${baseUri}/restapi/v2.1/accounts/${accountId}/envelopes/${_envelopeId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'sent' }),
    });
    if (!sendRes.ok) throw new Error(`DocuSign API error: ${sendRes.status} ${await sendRes.text()}`);

    return { envelopeId: _envelopeId, status: 'sent', changed };
  }

  throw new Error(`Unsupported DocuSign operation: ${operation}`);
}
