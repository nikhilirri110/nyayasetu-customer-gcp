import { extractTextFromBuffer } from '../lib/extract-document-text.js';
import { bounded, ConnectorApiError, readJson, stripHtml } from './http.js';
import type { ConnectorActionProposal } from './types.js';
import type { ResolvedAttachment } from './attachments.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';

function auth(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${token}`, ...extra };
}
async function ensureOk(response: Response): Promise<void> {
  if (response.ok) return;
  let message = response.statusText || 'request rejected';
  try {
    const body = (await response.json()) as any;
    message = body?.error?.message || message;
  } catch {
    // Keep arbitrary provider bodies out of errors and audit logs.
  }
  throw new ConnectorApiError('Microsoft', response.status, String(message).slice(0, 500));
}

function messageBody(input: Record<string, unknown>) {
  const attachments = (input.attachments as ResolvedAttachment[] | undefined) || [];
  return {
    subject: input.subject,
    body: { contentType: 'Text', content: input.body },
    toRecipients: (input.to as string[]).map((address) => ({ emailAddress: { address } })),
    ccRecipients: (input.cc as string[]).map((address) => ({ emailAddress: { address } })),
    ...(attachments.length
      ? {
          attachments: attachments.map((att) => ({
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: att.filename,
            contentType: att.mimeType,
            contentBytes: att.contentBase64,
          })),
        }
      : {}),
  };
}

async function emailSearch(token: string, input: Record<string, unknown>) {
  const qs = new URLSearchParams({
    '$search': `"${String(input.query).replace(/"/g, '\\"')}"`,
    '$top': String(input.maxResults),
    '$select': 'id,conversationId,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview,webLink',
  });
  const result = await readJson<any>(
    await fetch(`${GRAPH}/me/messages?${qs}`, { headers: auth(token, { ConsistencyLevel: 'eventual' }) }),
    'Microsoft',
  );
  return {
    messages: (result.value || []).map((m: any) => ({
      id: m.id,
      conversationId: m.conversationId,
      subject: m.subject || '',
      from: m.from?.emailAddress || null,
      to: (m.toRecipients || []).map((r: any) => r.emailAddress),
      receivedDateTime: m.receivedDateTime,
      isRead: m.isRead,
      preview: bounded(String(m.bodyPreview || ''), 500),
      webLink: m.webLink || '',
    })),
  };
}

async function emailRead(token: string, input: Record<string, unknown>) {
  const id = encodeURIComponent(String(input.messageId));
  const qs = new URLSearchParams({
    '$select': 'id,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime,isRead,body,webLink',
  });
  const m = await readJson<any>(
    await fetch(`${GRAPH}/me/messages/${id}?${qs}`, { headers: auth(token, { Prefer: 'outlook.body-content-type="text"' }) }),
    'Microsoft',
  );
  return {
    id: m.id,
    conversationId: m.conversationId,
    subject: m.subject || '',
    from: m.from?.emailAddress || null,
    to: (m.toRecipients || []).map((r: any) => r.emailAddress),
    cc: (m.ccRecipients || []).map((r: any) => r.emailAddress),
    receivedDateTime: m.receivedDateTime,
    sentDateTime: m.sentDateTime,
    isRead: m.isRead,
    body: bounded(stripHtml(String(m.body?.content || ''))),
    webLink: m.webLink || '',
  };
}

async function emailCreateDraft(token: string, input: Record<string, unknown>) {
  const result = await readJson<any>(
    await fetch(`${GRAPH}/me/messages`, {
      method: 'POST',
      headers: auth(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(messageBody(input)),
    }),
    'Microsoft',
  );
  return { status: 'draft_created', messageId: result.id, webLink: result.webLink || '' };
}

async function emailSend(token: string, input: Record<string, unknown>) {
  const response = await fetch(`${GRAPH}/me/sendMail`, {
    method: 'POST',
    headers: auth(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ message: messageBody(input), saveToSentItems: true }),
  });
  await ensureOk(response);
  return { status: 'sent' };
}

async function calendarList(token: string, input: Record<string, unknown>) {
  const qs = new URLSearchParams({
    startDateTime: String(input.startDateTime),
    endDateTime: String(input.endDateTime),
    '$top': String(input.maxResults),
    '$select': 'id,subject,start,end,location,attendees,isOnlineMeeting,onlineMeeting,webLink,organizer',
    '$orderby': 'start/dateTime',
  });
  const result = await readJson<any>(
    await fetch(`${GRAPH}/me/calendarView?${qs}`, { headers: auth(token, { Prefer: 'outlook.timezone="UTC"' }) }),
    'Microsoft',
  );
  return {
    events: (result.value || []).map((e: any) => ({
      id: e.id,
      title: e.subject || '',
      start: e.start,
      end: e.end,
      location: e.location?.displayName || '',
      attendees: (e.attendees || []).map((a: any) => ({ email: a.emailAddress?.address, status: a.status?.response })),
      organizer: e.organizer?.emailAddress || null,
      meetingUrl: e.onlineMeeting?.joinUrl || '',
      webLink: e.webLink || '',
    })),
  };
}

function calendarBody(input: Record<string, unknown>, forceOnline = false) {
  return {
    subject: input.title,
    body: { contentType: 'Text', content: input.description || '' },
    start: { dateTime: input.startDateTime, timeZone: input.timeZone },
    end: { dateTime: input.endDateTime, timeZone: input.timeZone },
    location: { displayName: input.location || '' },
    attendees: (input.attendees as string[]).map((address) => ({ emailAddress: { address }, type: 'required' })),
    isOnlineMeeting: forceOnline || Boolean(input.createOnlineMeeting),
    ...((forceOnline || input.createOnlineMeeting) ? { onlineMeetingProvider: 'teamsForBusiness' } : {}),
  };
}

async function calendarCreate(token: string, input: Record<string, unknown>, forceOnline = false) {
  if (!input.startDateTime || !input.endDateTime) {
    throw new Error('Microsoft meeting creation requires approved start and end times.');
  }
  const event = await readJson<any>(
    await fetch(`${GRAPH}/me/events`, {
      method: 'POST',
      headers: auth(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(calendarBody(input, forceOnline)),
    }),
    'Microsoft',
  );
  return { status: 'created', eventId: event.id, webLink: event.webLink || '', meetingUrl: event.onlineMeeting?.joinUrl || '' };
}

function graphSearchTerm(value: unknown): string {
  return String(value).replace(/'/g, "''");
}

function driveBase(input: Record<string, unknown>): string {
  return input.driveId ? `${GRAPH}/drives/${encodeURIComponent(String(input.driveId))}` : `${GRAPH}/me/drive`;
}

async function fileSearch(token: string, input: Record<string, unknown>) {
  const base = driveBase(input);
  const q = encodeURIComponent(graphSearchTerm(input.query));
  const qs = new URLSearchParams({ '$top': String(input.maxResults), '$select': 'id,name,size,file,folder,lastModifiedDateTime,webUrl,parentReference' });
  const result = await readJson<any>(await fetch(`${base}/root/search(q='${q}')?${qs}`, { headers: auth(token) }), 'Microsoft');
  return {
    files: (result.value || []).map((f: any) => ({
      id: f.id,
      driveId: f.parentReference?.driveId,
      name: f.name,
      size: f.size,
      mimeType: f.file?.mimeType || (f.folder ? 'folder' : ''),
      modifiedTime: f.lastModifiedDateTime,
      webUrl: f.webUrl || '',
    })),
  };
}

async function fileRead(token: string, input: Record<string, unknown>) {
  const base = driveBase(input);
  const id = encodeURIComponent(String(input.fileId));
  const meta = await readJson<any>(
    await fetch(`${base}/items/${id}?$select=id,name,size,file,lastModifiedDateTime,webUrl,parentReference`, { headers: auth(token) }),
    'Microsoft',
  );
  const response = await fetch(`${base}/items/${id}/content`, { headers: auth(token) });
  await ensureOk(response);
  const buffer = await response.arrayBuffer();
  const mime = meta.file?.mimeType || response.headers.get('content-type') || '';
  const extracted = await extractTextFromBuffer(buffer, meta.name || id, mime);
  const text = extracted.status === 'success' ? extracted.text : Buffer.from(buffer).toString('utf8');
  return {
    file: { id: meta.id, driveId: meta.parentReference?.driveId, name: meta.name, size: meta.size, mimeType: mime, modifiedTime: meta.lastModifiedDateTime, webUrl: meta.webUrl || '' },
    text: bounded(text, Number(input.maxChars)),
  };
}

function workbookRangePath(input: Record<string, unknown>): string {
  const raw = String(input.range);
  const bang = raw.indexOf('!');
  if (bang <= 0 || bang === raw.length - 1) {
    throw new Error('Microsoft spreadsheet ranges must include a worksheet, for example Sheet1!A1:B10.');
  }
  const sheet = raw.slice(0, bang).replace(/'/g, "''");
  const range = raw.slice(bang + 1).replace(/'/g, "''");
  return `workbook/worksheets('${encodeURIComponent(sheet)}')/range(address='${encodeURIComponent(range)}')`;
}

async function spreadsheetRead(token: string, input: Record<string, unknown>) {
  const base = driveBase(input);
  const id = encodeURIComponent(String(input.spreadsheetId));
  const result = await readJson<any>(await fetch(`${base}/items/${id}/${workbookRangePath(input)}`, { headers: auth(token) }), 'Microsoft');
  return { address: result.address, rowCount: result.rowCount, columnCount: result.columnCount, values: result.values || [] };
}

async function spreadsheetUpdate(token: string, input: Record<string, unknown>) {
  const base = driveBase(input);
  const id = encodeURIComponent(String(input.spreadsheetId));
  const result = await readJson<any>(
    await fetch(`${base}/items/${id}/${workbookRangePath(input)}`, {
      method: 'PATCH',
      headers: auth(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ values: input.values }),
    }),
    'Microsoft',
  );
  return { status: 'updated', address: result.address, rowCount: result.rowCount, columnCount: result.columnCount };
}

async function teamsList(token: string, input: Record<string, unknown>) {
  const resource = String(input.resource);
  const top = String(input.maxResults);
  const endpoint = resource === 'chats'
    ? `${GRAPH}/me/chats?$top=${top}`
    : resource === 'teams'
      ? `${GRAPH}/me/joinedTeams?$top=${top}`
      : `${GRAPH}/teams/${encodeURIComponent(String(input.teamId))}/channels?$top=${top}`;
  const result = await readJson<any>(await fetch(endpoint, { headers: auth(token) }), 'Microsoft');
  return {
    resource,
    items: (result.value || []).map((v: any) => ({ id: v.id, name: v.displayName || v.topic || '', description: bounded(stripHtml(String(v.description || '')), 500), chatType: v.chatType })),
  };
}

async function teamsRead(token: string, input: Record<string, unknown>) {
  const location = String(input.location);
  const endpoint = location === 'chat'
    ? `${GRAPH}/chats/${encodeURIComponent(String(input.chatId))}/messages?$top=${input.maxResults}`
    : `${GRAPH}/teams/${encodeURIComponent(String(input.teamId))}/channels/${encodeURIComponent(String(input.channelId))}/messages?$top=${input.maxResults}`;
  const result = await readJson<any>(await fetch(endpoint, { headers: auth(token) }), 'Microsoft');
  return {
    messages: (result.value || []).map((m: any) => ({
      id: m.id,
      createdDateTime: m.createdDateTime,
      lastModifiedDateTime: m.lastModifiedDateTime,
      from: m.from?.user ? { id: m.from.user.id, name: m.from.user.displayName } : null,
      subject: m.subject || '',
      body: bounded(stripHtml(String(m.body?.content || '')), 10_000),
      webUrl: m.webUrl || '',
    })),
  };
}

export async function executeMicrosoftAction(action: ConnectorActionProposal, accessToken: string): Promise<unknown> {
  switch (action.operation) {
    case 'email_search': return emailSearch(accessToken, action.input);
    case 'email_read': return emailRead(accessToken, action.input);
    case 'email_create_draft': return emailCreateDraft(accessToken, action.input);
    case 'email_send': return emailSend(accessToken, action.input);
    case 'calendar_list': return calendarList(accessToken, action.input);
    case 'calendar_create': return calendarCreate(accessToken, action.input);
    case 'file_search': return fileSearch(accessToken, action.input);
    case 'file_read': return fileRead(accessToken, action.input);
    case 'spreadsheet_read': return spreadsheetRead(accessToken, action.input);
    case 'spreadsheet_update': return spreadsheetUpdate(accessToken, action.input);
    case 'meeting_create': return calendarCreate(accessToken, action.input, true);
    case 'teams_list': return teamsList(accessToken, action.input);
    case 'teams_read': return teamsRead(accessToken, action.input);
  }
}
