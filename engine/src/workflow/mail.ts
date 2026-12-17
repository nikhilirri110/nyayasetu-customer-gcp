// Read a lawyer's mailbox (Gmail or Outlook) through their own connection.
// Read and draft only: there is deliberately no send function here. Sending
// stays with the lawyer (in their mail app) or the approvals outbox.
import { vendorFetch, vendorJson, VendorError, type Connector } from './connector.js';

export interface MailAttachment { id: string; name: string; size: number; mime: string }
export interface MailMessage {
  id: string;
  threadId: string;
  internetId: string;
  from: { email: string; name: string };
  replyTo: string;
  to: string[];
  cc: string[];
  subject: string;
  date: string;
  text: string;
  headers: Record<string, string>;
  attachments: MailAttachment[];
  labels: string[];
  webLink: string;
  /** Sent by the mailbox owner (skip in triage). */
  fromMe: boolean;
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GRAPH = 'https://graph.microsoft.com/v1.0/me';
const KEEP_HEADERS = ['from', 'to', 'cc', 'reply-to', 'subject', 'date', 'message-id', 'in-reply-to', 'references', 'list-unsubscribe', 'list-id', 'precedence', 'auto-submitted', 'authentication-results', 'x-auto-response-suppress', 'return-path', 'x-mailer'];
export const MAX_TEXT = 20_000;

// ── plain text helpers ────────────────────────────────────────────────────

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** "Name <a@b.com>" or "a@b.com" -> { email, name } */
export function parseAddress(raw: string): { email: string; name: string } {
  const s = String(raw || '').trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  const e = s.match(/[^\s<>,;"]+@[^\s<>,;"]+/);
  return { name: '', email: (e?.[0] || '').toLowerCase() };
}

export function parseAddressList(raw: string): string[] {
  // Split on commas outside quotes.
  const out: string[] = [];
  let cur = '', q = false;
  for (const ch of String(raw || '')) {
    if (ch === '"') q = !q;
    if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((a) => parseAddress(a).email).filter(Boolean);
}

// ── Gmail ─────────────────────────────────────────────────────────────────

const b64url = (s: string) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

function gmailParts(part: any, acc: { plain: string[]; html: string[]; atts: MailAttachment[] }) {
  if (!part) return acc;
  const mime = String(part.mimeType || '');
  if (part.filename && part.body?.attachmentId) {
    acc.atts.push({ id: part.body.attachmentId, name: part.filename, size: Number(part.body.size || 0), mime });
  } else if (mime === 'text/plain' && part.body?.data) acc.plain.push(b64url(part.body.data));
  else if (mime === 'text/html' && part.body?.data) acc.html.push(b64url(part.body.data));
  for (const p of part.parts || []) gmailParts(p, acc);
  return acc;
}

export function normalizeGmail(m: any, owner: string): MailMessage {
  const headers: Record<string, string> = {};
  for (const h of m.payload?.headers || []) {
    const k = String(h.name || '').toLowerCase();
    if (KEEP_HEADERS.includes(k) && !(k in headers)) headers[k] = String(h.value || '').slice(0, 2000);
  }
  const parts = gmailParts(m.payload, { plain: [], html: [], atts: [] });
  const text = (parts.plain.join('\n').trim() || htmlToText(parts.html.join('\n')) || String(m.snippet || '')).slice(0, MAX_TEXT);
  const from = parseAddress(headers.from || '');
  const labels: string[] = m.labelIds || [];
  return {
    id: m.id, threadId: m.threadId || '', internetId: headers['message-id'] || '',
    from, replyTo: parseAddress(headers['reply-to'] || '').email, to: parseAddressList(headers.to || ''), cc: parseAddressList(headers.cc || ''),
    subject: headers.subject || '', date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : new Date(headers.date || Date.now()).toISOString(),
    text, headers, attachments: parts.atts, labels,
    webLink: `https://mail.google.com/mail/u/${encodeURIComponent(owner || '0')}/#all/${m.threadId || m.id}`,
    fromMe: labels.includes('SENT') || (!!owner && from.email === owner.toLowerCase()),
  };
}

// Gmail cursor forms: "<historyId>", "<historyId>|<pageToken>" (history read
// part way), or "L|<historyId>|<after>|<pageToken>" (an inbox backlog listed
// part way; history resumes from <historyId> once the list is done). A run
// stops after `max` ids at a page boundary and saves where it stopped, so a
// busy inbox is read over several runs and nothing is skipped.
async function gmailList(c: Connector, historyId: string, after: number, pageToken: string, max: number): Promise<{ ids: string[]; cursor: string }> {
  const ids: string[] = [];
  let token = pageToken;
  do {
    const q = new URLSearchParams({ q: `in:inbox after:${after}`, maxResults: String(Math.min(500, max)) });
    if (token) q.set('pageToken', token);
    const list = await vendorJson<any>(c, `${GMAIL}/messages?${q}`);
    for (const m of list.messages || []) if (m.id && !ids.includes(m.id)) ids.push(m.id);
    token = list.nextPageToken || '';
  } while (token && ids.length < max);
  return { ids, cursor: token ? `L|${historyId}|${after}|${token}` : historyId };
}

async function gmailIds(c: Connector, cursor: string, since: string, max: number): Promise<{ ids: string[]; cursor: string }> {
  // First run: start from the mailbox's current history id, plus the opt-in backfill.
  if (!cursor) {
    const profile = await vendorJson<any>(c, `${GMAIL}/profile`);
    const historyId = String(profile.historyId || '');
    const after = Math.floor(Date.parse(since || new Date().toISOString()) / 1000);
    if (Date.now() / 1000 - after > 120) return gmailList(c, historyId, after, '', max);
    return { ids: [], cursor: historyId };
  }
  if (cursor.startsWith('L|')) {
    const [, historyId, after, token] = cursor.split('|');
    return gmailList(c, historyId, Number(after) || 0, token || '', max);
  }
  const [start, saved] = cursor.split('|');
  const ids: string[] = [];
  let pageToken = saved || '';
  let latest = start;
  try {
    do {
      const q = new URLSearchParams({ startHistoryId: start, historyTypes: 'messageAdded', labelId: 'INBOX', maxResults: String(Math.min(500, max)) });
      if (pageToken) q.set('pageToken', pageToken);
      const h = await vendorJson<any>(c, `${GMAIL}/history?${q}`);
      for (const rec of h.history || []) for (const a of rec.messagesAdded || []) if (a.message?.id && !ids.includes(a.message.id)) ids.push(a.message.id);
      latest = String(h.historyId || latest);
      pageToken = h.nextPageToken || '';
    } while (pageToken && ids.length < max);
  } catch (err) {
    // The history id expired (about a week without a sync): list the inbox since the last sync instead.
    if (err instanceof VendorError && err.status === 404) {
      const after = Math.floor(Date.parse(c.last_mail_sync || since || new Date(Date.now() - 86400000).toISOString()) / 1000);
      const profile = await vendorJson<any>(c, `${GMAIL}/profile`);
      return gmailList(c, String(profile.historyId || ''), after, '', max);
    }
    // A saved page token Gmail no longer accepts: read the history again from its start (triage skips repeats).
    if (err instanceof VendorError && err.status === 400 && saved) return { ids: [], cursor: start };
    throw err;
  }
  // Stopped early: keep the start id and the next page, so the rest is read next run.
  return { ids, cursor: pageToken ? `${start}|${pageToken}` : latest };
}

// ── Outlook (Microsoft Graph) ─────────────────────────────────────────────

const GRAPH_SELECT = 'id,conversationId,internetMessageId,subject,from,replyTo,toRecipients,ccRecipients,receivedDateTime,hasAttachments,webLink,isDraft,categories,inferenceClassification';

export function normalizeGraph(m: any, owner: string): MailMessage {
  const headers: Record<string, string> = {};
  for (const h of m.internetMessageHeaders || []) {
    const k = String(h.name || '').toLowerCase();
    if (KEEP_HEADERS.includes(k) && !(k in headers)) headers[k] = String(h.value || '').slice(0, 2000);
  }
  const body = String(m.body?.content || m.bodyPreview || '');
  const text = (m.body?.contentType === 'html' ? htmlToText(body) : body).slice(0, MAX_TEXT);
  const from = { email: String(m.from?.emailAddress?.address || '').toLowerCase(), name: String(m.from?.emailAddress?.name || '') };
  const labels = [...(m.categories || []), ...(m.inferenceClassification === 'other' ? ['OTHER'] : [])];
  return {
    id: m.id, threadId: m.conversationId || '', internetId: m.internetMessageId || headers['message-id'] || '',
    from, replyTo: String(m.replyTo?.[0]?.emailAddress?.address || '').toLowerCase(),
    to: (m.toRecipients || []).map((r: any) => String(r.emailAddress?.address || '').toLowerCase()).filter(Boolean),
    cc: (m.ccRecipients || []).map((r: any) => String(r.emailAddress?.address || '').toLowerCase()).filter(Boolean),
    subject: m.subject || '', date: m.receivedDateTime || new Date().toISOString(), text, headers,
    attachments: (m.attachments || []).filter((a: any) => !a.isInline).map((a: any) => ({ id: a.id, name: a.name || 'attachment', size: Number(a.size || 0), mime: a.contentType || '' })),
    labels, webLink: m.webLink || '', fromMe: !!owner && from.email === owner.toLowerCase(),
  };
}

/** Graph's answer to a delta link it no longer knows (410 Gone, syncStateNotFound or a resync request). */
export const deltaExpired = (err: unknown) => err instanceof VendorError && (err.status === 410 || /syncState(NotFound|Invalid)|resync/i.test(err.message));

async function graphIds(c: Connector, cursor: string, since: string, max: number): Promise<{ ids: string[]; cursor: string }> {
  try {
    return await graphPages(c, cursor, since, max);
  } catch (err) {
    // An expired delta link: start a new delta query from the last good sync (triage skips repeats).
    if (cursor && deltaExpired(err)) return graphPages(c, '', c.last_mail_sync || since || new Date(Date.now() - 86400000).toISOString(), max);
    throw err;
  }
}

async function graphPages(c: Connector, cursor: string, since: string, max: number): Promise<{ ids: string[]; cursor: string }> {
  let url = cursor;
  if (!url) {
    const q = new URLSearchParams({ $select: GRAPH_SELECT, $filter: `receivedDateTime ge ${new Date(since || Date.now()).toISOString()}` });
    url = `${GRAPH}/mailFolders('inbox')/messages/delta?${q}`;
  }
  const ids: string[] = [];
  let next = '';
  for (let i = 0; i < 20 && url; i++) {
    const j = await vendorJson<any>(c, url, { headers: { Prefer: 'odata.maxpagesize=100' } });
    for (const m of j.value || []) if (!m['@removed'] && m.id && !m.isDraft && !ids.includes(m.id)) ids.push(m.id);
    if (j['@odata.deltaLink']) { next = j['@odata.deltaLink']; break; }
    url = j['@odata.nextLink'] || '';
    next = url;
    if (ids.length >= max) break;
  }
  // Every id read is returned: the cursor is already past this page.
  return { ids, cursor: next || cursor };
}

// ── public API ────────────────────────────────────────────────────────────

/** New inbox message ids since the cursor, and the cursor to save. */
export function newMessageIds(c: Connector, max = 200) {
  return c.vendor === 'google' ? gmailIds(c, c.mail_cursor, c.mail_since, max) : graphIds(c, c.mail_cursor, c.mail_since, max);
}

export async function getMessage(c: Connector, id: string): Promise<MailMessage> {
  if (c.vendor === 'google') {
    return normalizeGmail(await vendorJson<any>(c, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full`), c.account_email);
  }
  const q = new URLSearchParams({ $select: `${GRAPH_SELECT},body,internetMessageHeaders`, $expand: 'attachments($select=id,name,size,contentType,isInline)' });
  return normalizeGraph(await vendorJson<any>(c, `${GRAPH}/messages/${encodeURIComponent(id)}?${q}`, { headers: { Prefer: 'outlook.body-content-type="text"' } }), c.account_email);
}

/** The whole message as an .eml file (for the matter record). */
export async function rawMessage(c: Connector, id: string): Promise<Buffer> {
  if (c.vendor === 'google') {
    const j = await vendorJson<any>(c, `${GMAIL}/messages/${encodeURIComponent(id)}?format=raw`);
    return Buffer.from(String(j.raw || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  }
  const res = await vendorFetch(c, `${GRAPH}/messages/${encodeURIComponent(id)}/$value`);
  if (!res.ok) throw new VendorError(res.status, `Microsoft ${res.status}: could not download the message`);
  return Buffer.from(await res.arrayBuffer());
}

export async function attachment(c: Connector, messageId: string, att: MailAttachment): Promise<Buffer> {
  if (c.vendor === 'google') {
    const j = await vendorJson<any>(c, `${GMAIL}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(att.id)}`);
    return Buffer.from(String(j.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  }
  const j = await vendorJson<any>(c, `${GRAPH}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(att.id)}`);
  return Buffer.from(String(j.contentBytes || ''), 'base64');
}

/** A draft reply in the lawyer's own mailbox (never sent by CouncilGPT). */
export async function createDraftReply(c: Connector, msg: MailMessage, body: string): Promise<{ id: string; url: string }> {
  const subject = /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`;
  const to = msg.replyTo || msg.from.email;
  if (c.vendor === 'google') {
    const lines = [
      `To: ${to}`, `Subject: ${subject.replace(/[\r\n]+/g, ' ')}`,
      ...(msg.internetId ? [`In-Reply-To: ${msg.internetId}`, `References: ${msg.internetId}`] : []),
      'Content-Type: text/plain; charset="UTF-8"', 'MIME-Version: 1.0', '', body,
    ];
    const raw = Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
    const d = await vendorJson<any>(c, `${GMAIL}/drafts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { raw, threadId: msg.threadId } }) });
    return { id: d.id, url: `https://mail.google.com/mail/#drafts?compose=${d.message?.id || ''}` };
  }
  const d = await vendorJson<any>(c, `${GRAPH}/messages/${encodeURIComponent(msg.id)}/createReply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ comment: body }) });
  return { id: d.id, url: d.webLink || '' };
}
