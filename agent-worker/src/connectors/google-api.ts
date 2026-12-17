import { randomUUID } from 'node:crypto';
import { extractTextFromBuffer } from '../lib/extract-document-text.js';
import { bounded, readJson, stripHtml } from './http.js';
import type { ConnectorActionProposal } from './types.js';
import type { ResolvedAttachment } from './attachments.js';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const MEET = 'https://meet.googleapis.com/v2';

function auth(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${token}`, ...extra };
}
function decodeBase64Url(value: string | undefined): string {
  if (!value) return '';
  try {
    return Buffer.from(value, 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

function gmailBody(payload: any): string {
  const bodies: Array<{ mime: string; value: string }> = [];
  const visit = (part: any) => {
    const value = decodeBase64Url(part?.body?.data);
    if (value) bodies.push({ mime: String(part?.mimeType || ''), value });
    for (const child of part?.parts || []) visit(child);
  };
  visit(payload);
  const plain = bodies.filter((p) => p.mime === 'text/plain').map((p) => p.value).join('\n');
  if (plain) return plain;
  const html = bodies.filter((p) => p.mime === 'text/html').map((p) => p.value).join('\n');
  return stripHtml(html || bodies.map((p) => p.value).join('\n'));
}

function gmailHeaders(payload: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of payload?.headers || []) {
    const name = String(h?.name || '').toLowerCase();
    if (['from', 'to', 'cc', 'subject', 'date'].includes(name)) out[name] = String(h?.value || '');
  }
  return out;
}

function safeHeader(value: unknown): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function rawEmail(input: Record<string, unknown>): string {
  const to = (input.to as string[]).map(safeHeader).join(', ');
  const cc = (input.cc as string[] | undefined)?.map(safeHeader).join(', ') || '';
  const subject = safeHeader(input.subject);
  const body = String(input.body ?? '');
  const attachments = (input.attachments as ResolvedAttachment[] | undefined) || [];

  if (!attachments.length) {
    const lines = [
      `To: ${to}`,
      ...(cc ? [`Cc: ${cc}`] : []),
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      body,
    ];
    return Buffer.from(lines.join('\r\n')).toString('base64url');
  }

  const boundary = `lisa_${randomUUID().replace(/-/g, '')}`;
  const parts: string[] = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    '',
    body,
    '',
  ];
  for (const att of attachments) {
    const name = safeHeader(att.filename).replace(/"/g, "'");
    parts.push(
      `--${boundary}`,
      `Content-Type: ${att.mimeType}; name="${name}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${name}"`,
      '',
      att.contentBase64.replace(/(.{76})/g, '$1\r\n'),
      '',
    );
  }
  parts.push(`--${boundary}--`);

  const lines = [
    `To: ${to}`,
    ...(cc ? [`Cc: ${cc}`] : []),
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    ...parts,
  ];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

async function emailSearch(token: string, input: Record<string, unknown>) {
  const qs = new URLSearchParams({ q: String(input.query), maxResults: String(input.maxResults) });
  const list = await readJson<{ messages?: Array<{ id: string; threadId?: string }> }>(
    await fetch(`${GMAIL}/messages?${qs}`, { headers: auth(token) }),
    'Google',
  );
  const messages = await Promise.all(
    (list.messages || []).map(async (item) => {
      const meta = await readJson<any>(
        await fetch(`${GMAIL}/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`, { headers: auth(token) }),
        'Google',
      );
      return { id: item.id, threadId: item.threadId, snippet: bounded(String(meta.snippet || ''), 500), ...gmailHeaders(meta.payload) };
    }),
  );
  return { messages };
}

async function emailRead(token: string, input: Record<string, unknown>) {
  const message = await readJson<any>(
    await fetch(`${GMAIL}/messages/${encodeURIComponent(String(input.messageId))}?format=full`, { headers: auth(token) }),
    'Google',
  );
  return {
    id: message.id,
    threadId: message.threadId,
    labels: message.labelIds || [],
    ...gmailHeaders(message.payload),
    body: bounded(gmailBody(message.payload)),
  };
}

async function emailWrite(token: string, input: Record<string, unknown>, send: boolean) {
  const endpoint = send ? 'messages/send' : 'drafts';
  const payload = send ? { raw: rawEmail(input) } : { message: { raw: rawEmail(input) } };
  const result = await readJson<any>(
    await fetch(`${GMAIL}/${endpoint}`, {
      method: 'POST',
      headers: auth(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    }),
    'Google',
  );
  return send
    ? { status: 'sent', messageId: result.id, threadId: result.threadId }
    : { status: 'draft_created', draftId: result.id, messageId: result.message?.id };
}

async function calendarList(token: string, input: Record<string, unknown>) {
  const qs = new URLSearchParams({
    timeMin: String(input.startDateTime),
    timeMax: String(input.endDateTime),
    maxResults: String(input.maxResults),
    singleEvents: 'true',
    orderBy: 'startTime',
  });
  const result = await readJson<any>(await fetch(`${CALENDAR}/events?${qs}`, { headers: auth(token) }), 'Google');
  return {
    events: (result.items || []).map((e: any) => ({
      id: e.id,
      title: e.summary || '',
      start: e.start,
      end: e.end,
      location: e.location || '',
      attendees: (e.attendees || []).map((a: any) => ({ email: a.email, responseStatus: a.responseStatus })),
      meetingUrl: e.hangoutLink || '',
      htmlLink: e.htmlLink || '',
    })),
  };
}

async function calendarCreate(token: string, input: Record<string, unknown>) {
  const online = Boolean(input.createOnlineMeeting);
  const qs = new URLSearchParams({ sendUpdates: 'all', ...(online ? { conferenceDataVersion: '1' } : {}) });
  const body = {
    summary: input.title,
    description: input.description,
    location: input.location,
    start: { dateTime: input.startDateTime, timeZone: input.timeZone },
    end: { dateTime: input.endDateTime, timeZone: input.timeZone },
    attendees: (input.attendees as string[]).map((email) => ({ email })),
    ...(online ? { conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
  };
  const event = await readJson<any>(
    await fetch(`${CALENDAR}/events?${qs}`, { method: 'POST', headers: auth(token, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) }),
    'Google',
  );
  return { status: 'created', eventId: event.id, htmlLink: event.htmlLink || '', meetingUrl: event.hangoutLink || '' };
}

function driveQuery(value: unknown): string {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function fileSearch(token: string, input: Record<string, unknown>) {
  const qs = new URLSearchParams({
    q: `trashed = false and fullText contains '${driveQuery(input.query)}'`,
    pageSize: String(input.maxResults),
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink,driveId)',
  });
  const result = await readJson<any>(await fetch(`${DRIVE}/files?${qs}`, { headers: auth(token) }), 'Google');
  return { files: result.files || [] };
}

async function fileRead(token: string, input: Record<string, unknown>) {
  const id = encodeURIComponent(String(input.fileId));
  const meta = await readJson<any>(
    await fetch(`${DRIVE}/files/${id}?fields=id,name,mimeType,size,modifiedTime,webViewLink`, { headers: auth(token) }),
    'Google',
  );
  const exports: Record<string, string> = {
    'application/vnd.google-apps.document': 'text/plain',
    'application/vnd.google-apps.spreadsheet': 'text/csv',
    'application/vnd.google-apps.presentation': 'text/plain',
  };
  const exportType = exports[meta.mimeType];
  const url = exportType
    ? `${DRIVE}/files/${id}/export?mimeType=${encodeURIComponent(exportType)}`
    : `${DRIVE}/files/${id}?alt=media`;
  const response = await fetch(url, { headers: auth(token) });
  if (!response.ok) await readJson(response, 'Google');
  const buffer = await response.arrayBuffer();
  const extracted = await extractTextFromBuffer(buffer, meta.name || id, meta.mimeType || response.headers.get('content-type') || '');
  const text = extracted.status === 'success' ? extracted.text : Buffer.from(buffer).toString('utf8');
  return { file: meta, text: bounded(text, Number(input.maxChars)) };
}

async function spreadsheetRead(token: string, input: Record<string, unknown>) {
  const id = encodeURIComponent(String(input.spreadsheetId));
  const range = encodeURIComponent(String(input.range));
  return readJson<any>(await fetch(`${SHEETS}/${id}/values/${range}`, { headers: auth(token) }), 'Google');
}

async function spreadsheetUpdate(token: string, input: Record<string, unknown>) {
  const id = encodeURIComponent(String(input.spreadsheetId));
  const range = encodeURIComponent(String(input.range));
  const qs = new URLSearchParams({ valueInputOption: 'USER_ENTERED' });
  const result = await readJson<any>(
    await fetch(`${SHEETS}/${id}/values/${range}?${qs}`, {
      method: 'PUT',
      headers: auth(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ range: input.range, majorDimension: 'ROWS', values: input.values }),
    }),
    'Google',
  );
  return { status: 'updated', updatedRange: result.updatedRange, updatedRows: result.updatedRows, updatedCells: result.updatedCells };
}

async function meetingCreate(token: string) {
  const space = await readJson<any>(
    await fetch(`${MEET}/spaces`, { method: 'POST', headers: auth(token, { 'Content-Type': 'application/json' }), body: '{}' }),
    'Google',
  );
  return { status: 'created', meetingCode: space.meetingCode || '', meetingUrl: space.meetingUri || '', space: space.name || '' };
}

export async function executeGoogleAction(action: ConnectorActionProposal, accessToken: string): Promise<unknown> {
  switch (action.operation) {
    case 'email_search': return emailSearch(accessToken, action.input);
    case 'email_read': return emailRead(accessToken, action.input);
    case 'email_create_draft': return emailWrite(accessToken, action.input, false);
    case 'email_send': return emailWrite(accessToken, action.input, true);
    case 'calendar_list': return calendarList(accessToken, action.input);
    case 'calendar_create': return calendarCreate(accessToken, action.input);
    case 'file_search': return fileSearch(accessToken, action.input);
    case 'file_read': return fileRead(accessToken, action.input);
    case 'spreadsheet_read': return spreadsheetRead(accessToken, action.input);
    case 'spreadsheet_update': return spreadsheetUpdate(accessToken, action.input);
    case 'meeting_create': return meetingCreate(accessToken);
    case 'teams_list':
    case 'teams_read':
      throw new Error('Teams operations are available only with Microsoft.');
  }
}
