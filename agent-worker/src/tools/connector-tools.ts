/**
 * Connector tools — the agent acting on the user's own Gmail, Google Calendar,
 * Meet, Drive, Sheets, Outlook Mail and Outlook Calendar. Exposed as an
 * in-process SDK MCP server, the same pattern as pocketbase-tools.ts and
 * courtlistener-tools.ts.
 *
 * The tool set is built PER RUN from the providers that user actually connected
 * in Settings > Connectors (see buildConnectorTools). A user who connected only
 * Gmail gets only the four Gmail tools — the agent is never shown a tool that
 * would fail on the first call, and the tool-definition token cost scales with
 * what is actually connected.
 *
 * Every call mints its token through lib/connector-tokens.ts, which refreshes
 * on demand, so a long run never dies on a token that expired mid-way.
 *
 * Auth failures are returned as tool errors naming the provider and telling the
 * agent to ask the user to reconnect it — a 401 here almost always means the
 * user revoked the grant, which no retry will fix.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { textResult, type ToolsContext } from './tool-result.js';
import {
  getValidAccessToken,
  type ConnectedAccount,
  type ConnectorProvider,
} from '../lib/connector-tokens.js';

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const MEET_API = 'https://meet.googleapis.com/v2';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const GRAPH_API = 'https://graph.microsoft.com/v1.0/me';

/** Cap on a single message/file body handed back to the agent. */
const BODY_MAX_CHARS = 20000;
/** Cap on how many rows/items a list tool may return in one call. */
const MAX_RESULTS = 50;

/** Thrown when a connector API call fails; carries the status for 401 handling. */
class ConnectorError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Authenticated JSON call against a connector API. `expectJson: false` is for
 * endpoints that return raw bytes (Drive media) or nothing (204 on delete).
 */
async function callApi(
  userId: string | undefined,
  provider: ConnectorProvider,
  url: string,
  init: RequestInit & { expectJson?: boolean } = {},
): Promise<any> {
  const token = await getValidAccessToken(userId, provider);
  if (!token) {
    throw new ConnectorError(
      `${provider} is not connected (or its access could not be renewed). Ask the user to connect it in Settings > Connectors.`,
      401,
    );
  }

  const { expectJson = true, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      ...(rest.headers as Record<string, string> | undefined),
    },
  });

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 500);
    if (res.status === 401 || res.status === 403) {
      throw new ConnectorError(
        `${provider} rejected the request (${res.status}). The user most likely revoked access or the ` +
          `grant is missing a scope — ask them to reconnect ${provider} in Settings > Connectors. ` +
          `Do not retry. (${detail})`,
        res.status,
      );
    }
    throw new ConnectorError(`${provider} API error ${res.status}: ${detail}`, res.status);
  }

  if (!expectJson) return res;
  if (res.status === 204) return {};
  return res.json();
}

/** Run a tool body, turning any ConnectorError into a readable tool error. */
async function guard(fn: () => Promise<string>) {
  try {
    return textResult(await fn());
  } catch (err) {
    return textResult(err instanceof ConnectorError ? err.message : `Failed: ${(err as Error).message}`, true);
  }
}

function truncate(text: string, max = BODY_MAX_CHARS): string {
  return text.length > max ? `${text.slice(0, max)}\n\n…[truncated, ${text.length} chars total]` : text;
}

/**
 * Bounded-parallel map. Gmail's per-user quota is ~250 units/sec and a
 * messages.get costs 5, so firing all 50 of a max-size search's metadata fetches
 * at once sits exactly on the limit and starts returning 429s. Eight at a time is
 * still fast and stays well clear.
 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) {
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Max concurrent per-item follow-up fetches inside one list/search tool call. */
const FANOUT_LIMIT = 8;

// ---------------------------------------------------------------- Gmail ----

function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function encodeBase64Url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

/**
 * Best readable body out of a Gmail payload tree. Prefers text/plain anywhere in
 * the MIME tree and only falls back to de-tagged HTML, because multipart/alternative
 * carries both and the HTML alternative is mostly markup the agent shouldn't pay for.
 */
export function extractGmailBody(payload: any): string {
  const plain = findMimePart(payload, 'text/plain');
  if (plain) return plain;
  const html = findMimePart(payload, 'text/html');
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findMimePart(part: any, mimeType: string): string {
  if (!part) return '';
  if (part.mimeType === mimeType && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part.parts ?? []) {
    const found = findMimePart(child, mimeType);
    if (found) return found;
  }
  return '';
}

function headerOf(payload: any, name: string): string {
  const found = (payload?.headers ?? []).find(
    (h: any) => typeof h?.name === 'string' && h.name.toLowerCase() === name.toLowerCase(),
  );
  return found?.value ?? '';
}

/**
 * An RFC 2822 message for Gmail's `raw` field. Subject is RFC 2047 encoded so
 * non-ASCII (accented names, currency symbols in a fee demand) survives instead
 * of arriving mojibake'd.
 */
export function buildRawEmail(args: {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
  inReplyTo?: string;
}): string {
  const subject = /^[\x20-\x7E]*$/.test(args.subject)
    ? args.subject
    : `=?UTF-8?B?${Buffer.from(args.subject, 'utf8').toString('base64')}?=`;

  const lines = [
    `To: ${args.to}`,
    ...(args.cc ? [`Cc: ${args.cc}`] : []),
    ...(args.bcc ? [`Bcc: ${args.bcc}`] : []),
    `Subject: ${subject}`,
    ...(args.inReplyTo ? [`In-Reply-To: ${args.inReplyTo}`, `References: ${args.inReplyTo}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    args.body,
  ];
  return encodeBase64Url(lines.join('\r\n'));
}

function buildGmailTools(ctx: ToolsContext) {
  const search = tool(
    'gmail_search_messages',
    "Search the user's Gmail and return matching messages (id, sender, subject, date, snippet). " +
      'Use Gmail search syntax in `query` — e.g. `from:opposing@firm.com`, `subject:"settlement"`, ' +
      '`has:attachment after:2026/01/01`, `is:unread`. Returns headers only; call gmail_read_message ' +
      'with an id to read a full message body.',
    {
      query: z
        .string()
        .describe('Gmail search query, e.g. `from:client@example.com after:2026/06/01`. Empty matches recent mail.'),
      limit: z.number().int().min(1).max(MAX_RESULTS).default(15).describe('Max messages to return.'),
    },
    async (args) =>
      guard(async () => {
        const params = new URLSearchParams({ maxResults: String(args.limit) });
        if (args.query.trim()) params.set('q', args.query.trim());
        const list = await callApi(ctx.userId, 'gmail', `${GMAIL_API}/messages?${params}`);
        const ids: string[] = (list.messages ?? []).map((m: any) => m.id);
        if (!ids.length) return `No Gmail messages matched "${args.query}".`;

        // metadata format returns headers without the body — enough for a result
        // list, and far cheaper than pulling every full message.
        const messages = await mapLimit(ids, FANOUT_LIMIT, (id) =>
          callApi(
            ctx.userId,
            'gmail',
            `${GMAIL_API}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
          ).catch(() => null),
        );

        const lines = messages.filter(Boolean).map((m: any) => {
          const p = m.payload;
          return (
            `- [${m.id}] ${headerOf(p, 'Date')} — from ${headerOf(p, 'From')}\n` +
            `  Subject: ${headerOf(p, 'Subject') || '(no subject)'}\n` +
            `  ${String(m.snippet ?? '').slice(0, 200)}`
          );
        });
        return `Found ${lines.length} message(s):\n${lines.join('\n')}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  const read = tool(
    'gmail_read_message',
    'Read one Gmail message in full by id (from gmail_search_messages): headers plus the complete ' +
      'body text. Use this before quoting, summarizing, or replying to an email.',
    {
      messageId: z.string().describe('The Gmail message id returned by gmail_search_messages.'),
    },
    async (args) =>
      guard(async () => {
        const m = await callApi(ctx.userId, 'gmail', `${GMAIL_API}/messages/${args.messageId}?format=full`);
        const p = m.payload;
        const attachments = (p?.parts ?? [])
          .filter((part: any) => part.filename)
          .map((part: any) => `${part.filename} (${part.mimeType})`);
        return [
          `From: ${headerOf(p, 'From')}`,
          `To: ${headerOf(p, 'To')}`,
          headerOf(p, 'Cc') ? `Cc: ${headerOf(p, 'Cc')}` : '',
          `Date: ${headerOf(p, 'Date')}`,
          `Subject: ${headerOf(p, 'Subject') || '(no subject)'}`,
          `Message-ID: ${headerOf(p, 'Message-ID')}`,
          attachments.length ? `Attachments: ${attachments.join(', ')}` : '',
          '',
          truncate(extractGmailBody(p) || '(no readable body)'),
        ]
          .filter(Boolean)
          .join('\n');
      }),
    { annotations: { readOnlyHint: true } },
  );

  const send = tool(
    'gmail_send_message',
    "Send an email from the user's Gmail account. This delivers immediately and cannot be undone — " +
      'use gmail_create_draft instead whenever the user has not clearly asked you to actually send it. ' +
      'To reply in an existing thread, pass that message\'s Message-ID as inReplyTo and its threadId.',
    {
      to: z.string().describe('Recipient address(es), comma-separated.'),
      subject: z.string().describe('Subject line.'),
      body: z.string().describe('Plain-text message body.'),
      cc: z.string().optional().describe('Cc address(es), comma-separated.'),
      bcc: z.string().optional().describe('Bcc address(es), comma-separated.'),
      inReplyTo: z.string().optional().describe('Message-ID header of the message being replied to.'),
      threadId: z.string().optional().describe('Gmail threadId, to keep the reply in its thread.'),
    },
    async (args) =>
      guard(async () => {
        const sent = await callApi(ctx.userId, 'gmail', `${GMAIL_API}/messages/send`, {
          method: 'POST',
          body: JSON.stringify({
            raw: buildRawEmail(args),
            ...(args.threadId ? { threadId: args.threadId } : {}),
          }),
        });
        return `Email sent to ${args.to} (message id: ${sent.id}).`;
      }),
  );

  const draft = tool(
    'gmail_create_draft',
    "Save a draft email in the user's Gmail without sending it. Prefer this over gmail_send_message " +
      'for anything the user has not explicitly told you to send — it lets them review and send it ' +
      'themselves. Reply drafts stay in-thread when you pass threadId.',
    {
      to: z.string().describe('Recipient address(es), comma-separated.'),
      subject: z.string().describe('Subject line.'),
      body: z.string().describe('Plain-text message body.'),
      cc: z.string().optional().describe('Cc address(es), comma-separated.'),
      inReplyTo: z.string().optional().describe('Message-ID header of the message being replied to.'),
      threadId: z.string().optional().describe('Gmail threadId, to keep the draft in its thread.'),
    },
    async (args) =>
      guard(async () => {
        const created = await callApi(ctx.userId, 'gmail', `${GMAIL_API}/drafts`, {
          method: 'POST',
          body: JSON.stringify({
            message: {
              raw: buildRawEmail(args),
              ...(args.threadId ? { threadId: args.threadId } : {}),
            },
          }),
        });
        return `Draft saved in Gmail for ${args.to} (draft id: ${created.id}). The user can review and send it.`;
      }),
  );

  return [search, read, send, draft];
}

// ------------------------------------------------------- Google Calendar ----

/** Render one Calendar event as a compact line. All-day events carry `date`, timed ones `dateTime`. */
function calendarEventLine(e: any): string {
  const start = e.start?.dateTime ?? e.start?.date ?? '?';
  const end = e.end?.dateTime ?? e.end?.date ?? '?';
  const who = (e.attendees ?? []).map((a: any) => a.email).join(', ');
  return (
    `- [${e.id}] ${start} → ${end}: ${e.summary ?? '(no title)'}` +
    `${e.location ? `\n  Location: ${e.location}` : ''}` +
    `${e.hangoutLink ? `\n  Meet: ${e.hangoutLink}` : ''}` +
    `${who ? `\n  Attendees: ${who}` : ''}` +
    `${e.description ? `\n  ${String(e.description).slice(0, 200)}` : ''}`
  );
}

function buildCalendarTools(ctx: ToolsContext) {
  const list = tool(
    'calendar_list_events',
    "List events from the user's Google Calendar in a date range — use this for deadlines, hearings, " +
      'depositions, and client meetings, and to check availability before scheduling anything. ' +
      'Recurring events are expanded into their individual occurrences.',
    {
      timeMin: z.string().describe('Start of the window, ISO 8601 (e.g. 2026-08-01T00:00:00Z).'),
      timeMax: z.string().describe('End of the window, ISO 8601.'),
      query: z.string().optional().describe('Optional free-text filter over event title/description.'),
      calendarId: z.string().default('primary').describe('Calendar id; "primary" is the user\'s main calendar.'),
      limit: z.number().int().min(1).max(MAX_RESULTS).default(25).describe('Max events to return.'),
    },
    async (args) =>
      guard(async () => {
        const params = new URLSearchParams({
          timeMin: args.timeMin,
          timeMax: args.timeMax,
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: String(args.limit),
        });
        if (args.query?.trim()) params.set('q', args.query.trim());
        const data = await callApi(
          ctx.userId,
          'google_calendar',
          `${CALENDAR_API}/calendars/${encodeURIComponent(args.calendarId)}/events?${params}`,
        );
        const items = data.items ?? [];
        if (!items.length) return `No calendar events between ${args.timeMin} and ${args.timeMax}.`;
        return `${items.length} event(s):\n${items.map(calendarEventLine).join('\n')}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  const create = tool(
    'calendar_create_event',
    "Create an event on the user's Google Calendar — a hearing, filing deadline, deposition, or " +
      'client call. Set addMeetLink to attach a Google Meet link. Attendees are emailed an invite, ' +
      'so confirm the list is right before including people outside the firm.',
    {
      summary: z.string().describe('Event title.'),
      start: z.string().describe('Start time, ISO 8601 with offset (e.g. 2026-08-04T10:00:00-04:00).'),
      end: z.string().describe('End time, ISO 8601 with offset.'),
      description: z.string().optional().describe('Event description / agenda.'),
      location: z.string().optional().describe('Physical location or courtroom.'),
      attendees: z.array(z.string()).optional().describe('Attendee email addresses (they receive an invite).'),
      timeZone: z.string().optional().describe('IANA time zone, e.g. America/New_York.'),
      addMeetLink: z.boolean().default(false).describe('Attach a Google Meet video link to the event.'),
      calendarId: z.string().default('primary').describe('Calendar id; "primary" is the user\'s main calendar.'),
    },
    async (args) =>
      guard(async () => {
        const body: Record<string, unknown> = {
          summary: args.summary,
          start: { dateTime: args.start, ...(args.timeZone ? { timeZone: args.timeZone } : {}) },
          end: { dateTime: args.end, ...(args.timeZone ? { timeZone: args.timeZone } : {}) },
          ...(args.description ? { description: args.description } : {}),
          ...(args.location ? { location: args.location } : {}),
          ...(args.attendees?.length ? { attendees: args.attendees.map((email) => ({ email })) } : {}),
        };
        if (args.addMeetLink) {
          // requestId dedupes the conference creation; it only has to be unique
          // per request, and the event id isn't known yet.
          body.conferenceData = {
            createRequest: {
              requestId: `lisa-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          };
        }
        const params = new URLSearchParams({
          // Invites are only actually emailed when sendUpdates is set.
          sendUpdates: args.attendees?.length ? 'all' : 'none',
          ...(args.addMeetLink ? { conferenceDataVersion: '1' } : {}),
        });
        const created = await callApi(
          ctx.userId,
          'google_calendar',
          `${CALENDAR_API}/calendars/${encodeURIComponent(args.calendarId)}/events?${params}`,
          { method: 'POST', body: JSON.stringify(body) },
        );
        return (
          `Created "${created.summary}" (event id: ${created.id}) from ${args.start} to ${args.end}.` +
          `${created.hangoutLink ? `\nMeet link: ${created.hangoutLink}` : ''}` +
          `${created.htmlLink ? `\nCalendar link: ${created.htmlLink}` : ''}`
        );
      }),
  );

  const remove = tool(
    'calendar_delete_event',
    "Delete an event from the user's Google Calendar by id (from calendar_list_events). Attendees are " +
      'notified of the cancellation. Only do this when the user asked to cancel or reschedule something.',
    {
      eventId: z.string().describe('Event id from calendar_list_events.'),
      calendarId: z.string().default('primary').describe('Calendar id; "primary" is the user\'s main calendar.'),
    },
    async (args) =>
      guard(async () => {
        await callApi(
          ctx.userId,
          'google_calendar',
          `${CALENDAR_API}/calendars/${encodeURIComponent(args.calendarId)}/events/${encodeURIComponent(args.eventId)}?sendUpdates=all`,
          { method: 'DELETE', expectJson: false },
        );
        return `Deleted calendar event ${args.eventId}.`;
      }),
  );

  return [list, create, remove];
}

// ----------------------------------------------------------- Google Meet ----

function buildMeetTools(ctx: ToolsContext) {
  // The connector's scopes (meetings.space.created) only cover spaces LISA
  // itself creates — there is no "list the user's meetings" scope, so creating a
  // space is the whole surface. Meet links on existing invites come from
  // Calendar's conferenceData instead (see calendar_list_events).
  const createSpace = tool(
    'create_meet_space',
    'Create a new Google Meet meeting space and return its join link. Use this when the user wants a ' +
      'video call link they can send out. To put a Meet link on a scheduled calendar invite, use ' +
      'calendar_create_event with addMeetLink instead — that keeps the link attached to the event.',
    {},
    async () =>
      guard(async () => {
        const space = await callApi(ctx.userId, 'google_meet', `${MEET_API}/spaces`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        return `Created a Meet space.\nJoin link: ${space.meetingUri}\nMeeting code: ${space.meetingCode ?? '(n/a)'}`;
      }),
  );

  return [createSpace];
}

// ---------------------------------------------------------- Google Drive ----

/** Google-native docs have no bytes to download; they must be exported to a real format. */
const DRIVE_EXPORT_TYPES: Record<string, string> = {
  'application/vnd.google-apps.document': 'text/plain',
  'application/vnd.google-apps.spreadsheet': 'text/csv',
  'application/vnd.google-apps.presentation': 'text/plain',
};

function buildDriveTools(ctx: ToolsContext) {
  const search = tool(
    'drive_search_files',
    "Search the user's Google Drive for files by name or content. Returns id, name, type, size and " +
      'modified date. Call drive_read_file with an id to read a document\'s text. Note this reads ' +
      "Drive, not the case vault — use list_vault for the case's own files.",
    {
      query: z
        .string()
        .describe('Words to look for in the file name or contents, e.g. "retainer agreement Alvarez".'),
      limit: z.number().int().min(1).max(MAX_RESULTS).default(20).describe('Max files to return.'),
    },
    async (args) =>
      guard(async () => {
        // Drive query strings are single-quoted, so an apostrophe in the user's
        // words would terminate the literal early and 400 the request.
        const safe = args.query.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const q = `(name contains '${safe}' or fullText contains '${safe}') and trashed = false`;
        const params = new URLSearchParams({
          q,
          pageSize: String(args.limit),
          fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
          orderBy: 'modifiedTime desc',
        });
        const data = await callApi(ctx.userId, 'google_drive', `${DRIVE_API}/files?${params}`);
        const files = data.files ?? [];
        if (!files.length) return `No Drive files matched "${args.query}".`;
        const lines = files.map(
          (f: any) =>
            `- [${f.id}] ${f.name} (${f.mimeType})` +
            `${f.size ? `, ${Math.round(Number(f.size) / 1024)} KB` : ''}` +
            `, modified ${f.modifiedTime}`,
        );
        return `Found ${files.length} file(s):\n${lines.join('\n')}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  const read = tool(
    'drive_read_file',
    'Read the text of a Google Drive file by id (from drive_search_files). Google Docs, Sheets and ' +
      'Slides are exported to text/CSV automatically; plain-text and CSV files are read directly. ' +
      'Binary formats (PDF, .docx) cannot be read here — tell the user to upload those to the case vault.',
    {
      fileId: z.string().describe('Drive file id from drive_search_files.'),
      maxChars: z
        .number()
        .int()
        .min(1000)
        .max(BODY_MAX_CHARS)
        .default(BODY_MAX_CHARS)
        .describe('Max characters of text to return.'),
    },
    async (args) =>
      guard(async () => {
        const meta = await callApi(
          ctx.userId,
          'google_drive',
          `${DRIVE_API}/files/${encodeURIComponent(args.fileId)}?fields=id,name,mimeType,size`,
        );
        const exportType = DRIVE_EXPORT_TYPES[meta.mimeType as string];
        const isTextual =
          typeof meta.mimeType === 'string' &&
          (meta.mimeType.startsWith('text/') ||
            meta.mimeType === 'application/json' ||
            meta.mimeType === 'application/xml');

        if (!exportType && !isTextual) {
          return (
            `"${meta.name}" is ${meta.mimeType}, which has no text representation in Drive. ` +
            'Ask the user to upload it to the case vault, where PDFs and Word files are extracted (and OCR\'d) properly.'
          );
        }

        const url = exportType
          ? `${DRIVE_API}/files/${encodeURIComponent(args.fileId)}/export?mimeType=${encodeURIComponent(exportType)}`
          : `${DRIVE_API}/files/${encodeURIComponent(args.fileId)}?alt=media`;
        const res = await callApi(ctx.userId, 'google_drive', url, { expectJson: false });
        const text = await (res as Response).text();
        return `# ${meta.name}\n\n${truncate(text, args.maxChars)}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  return [search, read];
}

// --------------------------------------------------------- Google Sheets ----

function buildSheetsTools(ctx: ToolsContext) {
  const read = tool(
    'sheets_read_range',
    'Read cells from a Google Sheet as rows. The spreadsheet id is the long id in its URL ' +
      '(docs.google.com/spreadsheets/d/<id>/edit) — drive_search_files also returns it. Use A1 ' +
      'notation for the range, e.g. "Sheet1!A1:F200"; omit the sheet name to read the first sheet.',
    {
      spreadsheetId: z.string().describe('Spreadsheet id from the URL or drive_search_files.'),
      range: z.string().describe('A1 notation range, e.g. "Sheet1!A1:F200".'),
    },
    async (args) =>
      guard(async () => {
        const data = await callApi(
          ctx.userId,
          'google_sheets',
          `${SHEETS_API}/${encodeURIComponent(args.spreadsheetId)}/values/${encodeURIComponent(args.range)}`,
        );
        const rows: string[][] = data.values ?? [];
        if (!rows.length) return `No data in ${args.range}.`;
        // TSV keeps the grid legible to the model without the token cost of JSON.
        const table = rows.map((r) => r.join('\t')).join('\n');
        return `${rows.length} row(s) from ${data.range ?? args.range}:\n${truncate(table)}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  const append = tool(
    'sheets_append_rows',
    'Append rows to the end of a Google Sheet — e.g. logging deadlines, exhibits, or billed time. ' +
      'Each inner array is one row of cell values. Existing rows are never overwritten.',
    {
      spreadsheetId: z.string().describe('Spreadsheet id from the URL or drive_search_files.'),
      range: z
        .string()
        .default('Sheet1')
        .describe('Sheet name or A1 range identifying the table to append to, e.g. "Sheet1".'),
      rows: z.array(z.array(z.string())).describe('Rows to append; each inner array is one row of cell values.'),
    },
    async (args) =>
      guard(async () => {
        const params = new URLSearchParams({
          // USER_ENTERED so dates and numbers are parsed the way a person typing
          // them in would get, rather than landing as text.
          valueInputOption: 'USER_ENTERED',
          insertDataOption: 'INSERT_ROWS',
        });
        const res = await callApi(
          ctx.userId,
          'google_sheets',
          `${SHEETS_API}/${encodeURIComponent(args.spreadsheetId)}/values/${encodeURIComponent(args.range)}:append?${params}`,
          { method: 'POST', body: JSON.stringify({ values: args.rows }) },
        );
        const updated = res.updates?.updatedRange ?? args.range;
        return `Appended ${args.rows.length} row(s) to ${updated}.`;
      }),
  );

  return [read, append];
}

// ---------------------------------------------------------- Outlook Mail ----

/** Strip Graph's HTML body down to readable text (Graph returns HTML unless asked otherwise). */
export function graphBodyText(body: any): string {
  const content = String(body?.content ?? '');
  if (body?.contentType !== 'html') return content.trim();
  return content
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function graphRecipients(list: string | undefined): Array<{ emailAddress: { address: string } }> {
  return (list ?? '')
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
    .map((address) => ({ emailAddress: { address } }));
}

function buildOutlookMailTools(ctx: ToolsContext) {
  const search = tool(
    'outlook_search_messages',
    "Search the user's Outlook mailbox and return matching messages (id, sender, subject, date, " +
      'preview). `query` is free text matched across sender, subject and body. Call ' +
      'outlook_read_message with an id to read a full message.',
    {
      query: z.string().describe('Free-text search, e.g. "settlement offer Alvarez". Empty returns recent mail.'),
      limit: z.number().int().min(1).max(MAX_RESULTS).default(15).describe('Max messages to return.'),
    },
    async (args) =>
      guard(async () => {
        const q = args.query.trim();
        // $search and $orderby are mutually exclusive in Graph; a search is
        // already relevance-ordered, so only sort when browsing recent mail.
        const params = new URLSearchParams({
          $top: String(args.limit),
          $select: 'id,subject,from,receivedDateTime,bodyPreview,hasAttachments,conversationId',
        });
        if (q) params.set('$search', `"${q.replace(/"/g, '')}"`);
        else params.set('$orderby', 'receivedDateTime desc');

        const data = await callApi(ctx.userId, 'outlook_mail', `${GRAPH_API}/messages?${params}`, {
          // Required for $search on mail; harmless otherwise.
          headers: { ConsistencyLevel: 'eventual' },
        });
        const items = data.value ?? [];
        if (!items.length) return `No Outlook messages matched "${args.query}".`;
        const lines = items.map(
          (m: any) =>
            `- [${m.id}] ${m.receivedDateTime} — from ${m.from?.emailAddress?.address ?? '(unknown)'}\n` +
            `  Subject: ${m.subject || '(no subject)'}${m.hasAttachments ? ' [has attachments]' : ''}\n` +
            `  ${String(m.bodyPreview ?? '').slice(0, 200)}`,
        );
        return `Found ${items.length} message(s):\n${lines.join('\n')}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  const read = tool(
    'outlook_read_message',
    'Read one Outlook message in full by id (from outlook_search_messages): headers plus the complete ' +
      'body text. Use this before quoting, summarizing, or replying to an email.',
    {
      messageId: z.string().describe('The message id returned by outlook_search_messages.'),
    },
    async (args) =>
      guard(async () => {
        const m = await callApi(
          ctx.userId,
          'outlook_mail',
          `${GRAPH_API}/messages/${encodeURIComponent(args.messageId)}?$select=id,subject,from,toRecipients,ccRecipients,receivedDateTime,body,hasAttachments`,
        );
        const addr = (list: any[]) => (list ?? []).map((r) => r.emailAddress?.address).filter(Boolean).join(', ');
        return [
          `From: ${m.from?.emailAddress?.address ?? '(unknown)'}`,
          `To: ${addr(m.toRecipients)}`,
          addr(m.ccRecipients) ? `Cc: ${addr(m.ccRecipients)}` : '',
          `Date: ${m.receivedDateTime}`,
          `Subject: ${m.subject || '(no subject)'}`,
          m.hasAttachments ? 'Attachments: yes' : '',
          '',
          truncate(graphBodyText(m.body) || '(no readable body)'),
        ]
          .filter(Boolean)
          .join('\n');
      }),
    { annotations: { readOnlyHint: true } },
  );

  const send = tool(
    'outlook_send_message',
    "Send an email from the user's Outlook account. This delivers immediately and cannot be undone, " +
      'so only send when the user clearly asked you to — otherwise write the draft into your answer ' +
      'and let them send it.',
    {
      to: z.string().describe('Recipient address(es), comma-separated.'),
      subject: z.string().describe('Subject line.'),
      body: z.string().describe('Plain-text message body.'),
      cc: z.string().optional().describe('Cc address(es), comma-separated.'),
      bcc: z.string().optional().describe('Bcc address(es), comma-separated.'),
    },
    async (args) =>
      guard(async () => {
        await callApi(ctx.userId, 'outlook_mail', `${GRAPH_API}/sendMail`, {
          method: 'POST',
          expectJson: false,
          body: JSON.stringify({
            message: {
              subject: args.subject,
              body: { contentType: 'Text', content: args.body },
              toRecipients: graphRecipients(args.to),
              ...(args.cc ? { ccRecipients: graphRecipients(args.cc) } : {}),
              ...(args.bcc ? { bccRecipients: graphRecipients(args.bcc) } : {}),
            },
            saveToSentItems: true,
          }),
        });
        return `Email sent to ${args.to} from the user's Outlook account.`;
      }),
  );

  return [search, read, send];
}

// ------------------------------------------------------ Outlook Calendar ----

function buildOutlookCalendarTools(ctx: ToolsContext) {
  const list = tool(
    'outlook_list_events',
    "List events from the user's Outlook calendar in a date range — deadlines, hearings, depositions, " +
      'client meetings — and to check availability before scheduling. Recurring events are expanded ' +
      'into their individual occurrences.',
    {
      start: z.string().describe('Start of the window, ISO 8601 (e.g. 2026-08-01T00:00:00Z).'),
      end: z.string().describe('End of the window, ISO 8601.'),
      limit: z.number().int().min(1).max(MAX_RESULTS).default(25).describe('Max events to return.'),
    },
    async (args) =>
      guard(async () => {
        // calendarView (not /events) is what expands recurrence into occurrences.
        const params = new URLSearchParams({
          startDateTime: args.start,
          endDateTime: args.end,
          $top: String(args.limit),
          $orderby: 'start/dateTime',
          $select: 'id,subject,start,end,location,attendees,onlineMeeting,bodyPreview',
        });
        const data = await callApi(ctx.userId, 'outlook_calendar', `${GRAPH_API}/calendarView?${params}`);
        const items = data.value ?? [];
        if (!items.length) return `No Outlook calendar events between ${args.start} and ${args.end}.`;
        const lines = items.map((e: any) => {
          const who = (e.attendees ?? []).map((a: any) => a.emailAddress?.address).filter(Boolean).join(', ');
          return (
            `- [${e.id}] ${e.start?.dateTime ?? '?'} → ${e.end?.dateTime ?? '?'}: ${e.subject ?? '(no title)'}` +
            `${e.location?.displayName ? `\n  Location: ${e.location.displayName}` : ''}` +
            `${e.onlineMeeting?.joinUrl ? `\n  Join: ${e.onlineMeeting.joinUrl}` : ''}` +
            `${who ? `\n  Attendees: ${who}` : ''}`
          );
        });
        return `${items.length} event(s):\n${lines.join('\n')}`;
      }),
    { annotations: { readOnlyHint: true } },
  );

  const create = tool(
    'outlook_create_event',
    "Create an event on the user's Outlook calendar — a hearing, filing deadline, deposition, or " +
      'client call. Set addTeamsLink to attach a Teams meeting. Attendees are emailed an invite, so ' +
      'confirm the list is right before including people outside the firm.',
    {
      subject: z.string().describe('Event title.'),
      start: z.string().describe('Start time, ISO 8601 (e.g. 2026-08-04T10:00:00).'),
      end: z.string().describe('End time, ISO 8601.'),
      timeZone: z.string().default('UTC').describe('IANA time zone for start/end, e.g. America/New_York.'),
      body: z.string().optional().describe('Event description / agenda.'),
      location: z.string().optional().describe('Physical location or courtroom.'),
      attendees: z.array(z.string()).optional().describe('Attendee email addresses (they receive an invite).'),
      addTeamsLink: z.boolean().default(false).describe('Attach a Microsoft Teams meeting link.'),
    },
    async (args) =>
      guard(async () => {
        const created = await callApi(ctx.userId, 'outlook_calendar', `${GRAPH_API}/events`, {
          method: 'POST',
          body: JSON.stringify({
            subject: args.subject,
            start: { dateTime: args.start, timeZone: args.timeZone },
            end: { dateTime: args.end, timeZone: args.timeZone },
            ...(args.body ? { body: { contentType: 'Text', content: args.body } } : {}),
            ...(args.location ? { location: { displayName: args.location } } : {}),
            ...(args.attendees?.length
              ? {
                  attendees: args.attendees.map((address) => ({
                    emailAddress: { address },
                    type: 'required',
                  })),
                }
              : {}),
            ...(args.addTeamsLink ? { isOnlineMeeting: true, onlineMeetingProvider: 'teamsForBusiness' } : {}),
          }),
        });
        return (
          `Created "${created.subject}" (event id: ${created.id}) from ${args.start} to ${args.end} (${args.timeZone}).` +
          `${created.onlineMeeting?.joinUrl ? `\nTeams link: ${created.onlineMeeting.joinUrl}` : ''}` +
          `${created.webLink ? `\nCalendar link: ${created.webLink}` : ''}`
        );
      }),
  );

  return [list, create];
}

// ------------------------------------------------------------ assembly ----

/** Tool names each provider contributes, for the allowlist and the prompt. */
export const TOOLS_BY_PROVIDER: Record<ConnectorProvider, string[]> = {
  gmail: ['gmail_search_messages', 'gmail_read_message', 'gmail_send_message', 'gmail_create_draft'],
  google_calendar: ['calendar_list_events', 'calendar_create_event', 'calendar_delete_event'],
  google_meet: ['create_meet_space'],
  google_drive: ['drive_search_files', 'drive_read_file'],
  google_sheets: ['sheets_read_range', 'sheets_append_rows'],
  outlook_mail: ['outlook_search_messages', 'outlook_read_message', 'outlook_send_message'],
  outlook_calendar: ['outlook_list_events', 'outlook_create_event'],
};

/**
 * Tools that SEND or MUTATE something outside LISA. These are built but NEVER
 * handed to the agent: every outbound action goes through the confirmation gate
 * instead (tools/connected-services-tools.ts — request_connected_service_action
 * → the user approves a card in chat → a separate run executes exactly the
 * approved payload). An ungated gmail_send_message sitting beside that gate
 * would let the agent route around it, which is the whole point of the gate.
 *
 * Reads stay direct (below): searching a mailbox is free and reversible, and
 * making the agent ask permission to look something up would put a click in
 * front of every question.
 *
 * They remain in this file because scripts/smoke-connectors.mts still drives
 * the real handlers through buildConnectorToolList to verify vendor wiring.
 */
const WRITE_TOOL_NAMES = new Set([
  'gmail_send_message',
  'gmail_create_draft',
  'calendar_create_event',
  'calendar_delete_event',
  'create_meet_space',
  'sheets_append_rows',
  'outlook_send_message',
  'outlook_create_event',
]);

/** Fully-qualified write-tool names, for callers that need to exclude them. */
export const CONNECTOR_WRITE_TOOL_NAMES = [...WRITE_TOOL_NAMES].map((n) => `mcp__connectors__${n}`);

/** What each provider actually contributes to the agent: its read tools only. */
export const READ_TOOLS_BY_PROVIDER: Record<ConnectorProvider, string[]> = Object.fromEntries(
  Object.entries(TOOLS_BY_PROVIDER).map(([provider, names]) => [
    provider,
    names.filter((n) => !WRITE_TOOL_NAMES.has(n)),
  ]),
) as Record<ConnectorProvider, string[]>;

const BUILDERS: Record<ConnectorProvider, (ctx: ToolsContext) => any[]> = {
  gmail: buildGmailTools,
  google_calendar: buildCalendarTools,
  google_meet: buildMeetTools,
  google_drive: buildDriveTools,
  google_sheets: buildSheetsTools,
  outlook_mail: buildOutlookMailTools,
  outlook_calendar: buildOutlookCalendarTools,
};

/** Fully-qualified name for the SDK allowlist — read tools only. */
export function connectorToolNames(connected: ConnectedAccount[]): string[] {
  return connected.flatMap((c) => (READ_TOOLS_BY_PROVIDER[c.provider] ?? []).map((n) => `mcp__connectors__${n}`));
}

/**
 * The raw SDK tool objects for exactly the providers this user connected.
 * Exposed separately from the server because createSdkMcpServer returns a live
 * McpServer whose tool list can't be read back — tests and scripts/smoke-connectors.mts
 * drive the real handlers through this instead.
 *
 * `readOnly` (the default for anything the agent will see) drops the send/create
 * tools; the smoke script passes false to exercise the write handlers directly.
 */
export function buildConnectorToolList(
  ctx: ToolsContext,
  connected: ConnectedAccount[],
  { readOnly = true }: { readOnly?: boolean } = {},
): any[] {
  const tools = connected.flatMap((c) => BUILDERS[c.provider]?.(ctx) ?? []);
  return readOnly ? tools.filter((t) => !WRITE_TOOL_NAMES.has(t?.name)) : tools;
}

/**
 * The MCP server for exactly the providers this user connected. Returns null
 * when nothing is connected, so the caller can skip registering the server (and
 * its guidance) entirely rather than advertising an empty tool set. Read tools
 * only — writes go through the connected-services confirmation gate.
 */
export function buildConnectorMcpServer(ctx: ToolsContext, connected: ConnectedAccount[]) {
  const tools = buildConnectorToolList(ctx, connected);
  if (!tools.length) return null;
  return createSdkMcpServer({ name: 'connectors', version: '0.1.0', tools });
}

/** "a, b and c" — the guidance is prose, so a bare comma-join reads broken. */
function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const PROVIDER_LABELS: Record<ConnectorProvider, string> = {
  gmail: 'Gmail',
  google_calendar: 'Google Calendar',
  google_meet: 'Google Meet',
  google_drive: 'Google Drive',
  google_sheets: 'Google Sheets',
  outlook_mail: 'Outlook Mail',
  outlook_calendar: 'Outlook Calendar',
};

/**
 * The CONNECTED ACCOUNTS section of the system prompt. Lists only what this user
 * connected (and which account), because the agent otherwise has no way to know
 * a mailbox exists — it will answer "I don't have access to your email" while
 * holding a working Gmail tool.
 *
 * Reads only. Sending/scheduling/updating is not in this tool set at all — it
 * goes through the confirmation gate, which buildConnectedServicesGuidance in
 * agent.ts describes. Keep the two sections consistent: telling the agent here
 * that it can send mail directly, while the gate section says provider actions
 * require confirmation, is a contradiction it will resolve unpredictably.
 */
export function buildConnectorGuidance(connected: ConnectedAccount[]): string {
  if (!connected.length) return '';

  const has = (p: ConnectorProvider) => connected.some((c) => c.provider === p);

  const lines = connected
    .map((c) => {
      const tools = (READ_TOOLS_BY_PROVIDER[c.provider] ?? []).join(', ');
      return tools
        ? `- ${PROVIDER_LABELS[c.provider]}${c.accountEmail ? ` (${c.accountEmail})` : ''} — ${tools}`
        : '';
    })
    .filter(Boolean);
  // google_meet contributes only a write tool, so a Meet-only user has an empty
  // read list — no accounts section to write, and the gate section covers them.
  if (!lines.length) return '';

  // Every bullet below is conditional on what is actually connected. Naming
  // Outlook to a Gmail-only user (or Drive to someone who never connected it) is
  // not harmless filler — it invites the agent to reach for a tool it does not
  // have and to describe capabilities the user does not actually have.
  const hasMail = has('gmail') || has('outlook_mail');
  const hasCalendar = has('google_calendar') || has('outlook_calendar');

  const surfaces = [
    hasMail ? 'mail' : '',
    hasCalendar ? 'schedule' : '',
    has('google_drive') ? 'Drive files' : '',
  ].filter(Boolean);

  const bullets: string[] = [
    `- Search before you ask. If the user references ${
      hasMail ? '"the email from opposing counsel"' : '"the file they sent"'
    }${hasCalendar ? ', "my hearing next week"' : ''}, or something they have already sent you, look it up\n` +
      '  with the search/list tool instead of asking them to paste it.',
    '- Reading is free and safe — search and read as much as you need to ground an answer.',
  ];

  if (hasMail || hasCalendar) {
    // Only google_calendar has a delete tool, so don't warn an Outlook-only user
    // about cancelling events they cannot cancel from here.
    const irreversible = joinAnd(
      [
        hasMail ? 'an email that has gone out' : '',
        hasCalendar ? "an invite that has landed in opposing counsel's inbox" : '',
        has('google_calendar') ? 'a deleted event' : '',
      ].filter(Boolean),
    );

    const sub: string[] = [
      `  • Do it ONLY when the user asked for that specific action in this conversation.`,
    ];
    if (hasCalendar) {
      sub.push('  • Never add attendees outside the firm unless the user named them.');
    }

    bullets.push(
      `- ${
        hasMail && hasCalendar ? 'SENDING and SCHEDULING are' : hasMail ? 'SENDING is' : 'SCHEDULING is'
      } not, and you have NO tool here that does either. ${
        irreversible.charAt(0).toUpperCase() + irreversible.slice(1)
      } cannot be taken back, so those go through\n` +
        '  request_connected_service_action and the user\'s confirmation instead (see CONNECTED\n' +
        `  SERVICES below). Do not tell the user you cannot ${
          hasMail ? 'send mail' : 'schedule'
        } — you can, it just takes their click.\n${sub.join('\n')}`,
    );
  }

  if (hasCalendar) {
    bullets.push(
      '- Calendar times need a real time zone. Use the time zone implied by the user\'s existing\n' +
        '  events (list them first) rather than assuming UTC.',
    );
  }

  if (has('google_drive')) {
    bullets.push(
      '- Drive and the case vault are different places. Vault tools (list_vault,\n' +
        '  fetch_file_content) hold the case\'s own documents; drive_search_files reads the user\'s\n' +
        '  personal Drive. A document that matters to the case belongs in the vault — if you find it\n' +
        '  in Drive and it isn\'t in the vault, say so rather than silently working off the Drive copy.',
    );
  }

  bullets.push(
    '- If a connector tool reports that access was rejected or revoked, tell the user to\n' +
      '  reconnect that account in Settings > Connectors. Do not retry it.',
  );

  return `\n\n# CONNECTED ACCOUNTS (the user's own accounts)
The user has connected the following accounts, and you can READ them directly with the tools
listed — no confirmation needed. These are REAL, live accounts — treat what you find there as
the user's actual ${surfaces.join(' / ') || 'data'}, and never tell them you have no access to it.

${lines.join('\n')}

How to use them:
${bullets.join('\n')}`;
}
