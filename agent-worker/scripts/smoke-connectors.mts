/**
 * Live smoke test for the connector tools — proves the whole chain end to end:
 * PocketBase row → token refresh → real Gmail/Calendar/Meet/Drive/Sheets/Graph
 * call → the text the agent actually receives.
 *
 * Unit tests mock the network, so they can't catch a wrong scope, a malformed
 * query string, or an OAuth client that doesn't match the one that minted the
 * stored refresh token. This can.
 *
 * READ-ONLY by default: it never sends mail, creates events, or writes cells.
 * Pass --write to additionally exercise the mutating tools (creates a Gmail
 * DRAFT and a calendar event, then deletes the event). Never sends an email.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/smoke-connectors.mts [--user <pbUserId>] [--write]
 *
 * The user defaults to whoever POCKETBASE_ADMIN_EMAIL resolves to in `users`.
 */
import { config } from '../src/config.js';
import { getAdmin } from '../src/pocketbase.js';
import { listConnectedProviders, getValidAccessToken } from '../src/lib/connector-tokens.js';
import {
  buildConnectorMcpServer,
  buildConnectorToolList,
  buildConnectorGuidance,
  connectorToolNames,
  TOOLS_BY_PROVIDER,
} from '../src/tools/connector-tools.js';
import type { ConnectorProvider } from '../src/lib/connector-tokens.js';

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const userArg = args[args.indexOf('--user') + 1];
const explicitUser = args.includes('--user') ? userArg : undefined;

let pass = 0;
let fail = 0;
let skip = 0;

function ok(label: string, detail = '') {
  pass++;
  console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ''}`);
}
function bad(label: string, detail = '') {
  fail++;
  console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
}
function skipped(label: string, why: string) {
  skip++;
  console.log(`  – ${label} — ${why}`);
}

/** Invoke a connector tool's real handler by name and return its text output. */
function callTool(tools: any[], name: string, input: Record<string, unknown>): Promise<string> {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`tool ${name} is not registered`);
  return Promise.resolve(t.handler(input, {})).then((res: any) => {
    const text = (res?.content ?? []).map((c: any) => c.text ?? '').join('\n');
    if (res?.isError) throw new Error(text || 'tool reported an error');
    return text;
  });
}

/** One-line preview of a tool result so the log stays readable. */
function preview(text: string, lines = 3): string {
  const head = text.split('\n').slice(0, lines).join(' | ');
  return head.length > 220 ? `${head.slice(0, 220)}…` : head;
}

async function main() {
  console.log(`PocketBase: ${config.pocketbaseUrl}`);
  console.log(
    `Vendors configured: google=${Boolean(config.googleConnectorClientId && config.googleConnectorClientSecret)} ` +
      `microsoft=${Boolean(config.microsoftConnectorClientId && config.microsoftConnectorClientSecret)}`,
  );
  console.log(`Mode: ${WRITE ? 'READ + WRITE (drafts/events, never sends mail)' : 'READ-ONLY'}\n`);

  const admin = await getAdmin();
  if (!admin) {
    console.error('No PocketBase superuser client — set POCKETBASE_ADMIN_EMAIL/PASSWORD.');
    process.exit(1);
  }

  let userId = explicitUser;
  if (!userId) {
    const rows = await admin.collection('connectors').getFullList<any>({ fields: 'user' });
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.user, (counts.get(r.user) ?? 0) + 1);
    // Default to whoever has the most providers connected — the best coverage.
    userId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  if (!userId) {
    console.error('No connector rows in this PocketBase — connect an account in Settings > Connectors first.');
    process.exit(1);
  }
  console.log(`User under test: ${userId}\n`);

  // ---- 1. Discovery ----
  console.log('1. Provider discovery');
  const connected = await listConnectedProviders(userId);
  if (!connected.length) {
    bad('listConnectedProviders', 'no usable providers (vendor creds missing, or nothing connected)');
    process.exit(1);
  }
  ok('listConnectedProviders', connected.map((c) => `${c.provider}(${c.accountEmail})`).join(', '));

  const names = connectorToolNames(connected);
  ok('allowlist built', `${names.length} tool(s)`);

  const ctx = { pb: admin as any, userId };
  if (!buildConnectorMcpServer(ctx, connected)) {
    bad('buildConnectorMcpServer', 'returned null despite connected providers');
    process.exit(1);
  }
  // readOnly:false — the smoke test drives the real send/create handlers to prove
  // the vendor wiring works. The agent itself only ever sees the read tools; the
  // write path it uses is the connected-services confirmation gate.
  const tools = buildConnectorToolList(ctx, connected, { readOnly: false });
  const registered = tools.map((t: any) => t.name).sort();
  const expected = connected.flatMap((c) => TOOLS_BY_PROVIDER[c.provider]).sort();
  if (registered.join() !== expected.join()) {
    bad('tool registration', `registered [${registered}] but allowlist promises [${expected}]`);
  } else {
    ok('tool registration', `${expected.length} tool(s): ${expected.join(', ')}`);
  }

  // ---- 2. Token refresh (the part that silently rots in production) ----
  console.log('\n2. Token mint / refresh');
  for (const c of connected) {
    const before = await admin
      .collection('connectors')
      .getFirstListItem<any>(`user = "${userId}" && provider = "${c.provider}"`)
      .catch(() => null);
    const wasExpired = before ? Date.parse(before.token_expires_at) < Date.now() : false;

    const token = await getValidAccessToken(userId, c.provider);
    if (!token) bad(`token for ${c.provider}`, 'null — refresh failed or grant revoked');
    else ok(`token for ${c.provider}`, `${wasExpired ? 'REFRESHED (was expired)' : 'still valid'}, len ${token.length}`);
  }

  const has = (p: ConnectorProvider) => connected.some((c) => c.provider === p);
  let firstMessageId: string | undefined;
  let firstSpreadsheetId: string | undefined;

  // ---- 3. Read-only calls against the real APIs ----
  console.log('\n3. Live read calls');

  if (has('gmail')) {
    try {
      const out = await callTool(tools, 'gmail_search_messages', { query: '', limit: 3 });
      ok('gmail_search_messages', preview(out, 2));
      firstMessageId = out.match(/^- \[([^\]]+)\]/m)?.[1];
    } catch (e) {
      bad('gmail_search_messages', (e as Error).message);
    }

    if (firstMessageId) {
      try {
        const out = await callTool(tools, 'gmail_read_message', { messageId: firstMessageId });
        ok('gmail_read_message', preview(out, 3));
      } catch (e) {
        bad('gmail_read_message', (e as Error).message);
      }
    } else {
      skipped('gmail_read_message', 'no message id from the search');
    }

    try {
      // A query that exercises Gmail's operator parsing, not just the empty path.
      const out = await callTool(tools, 'gmail_search_messages', { query: 'is:unread', limit: 2 });
      ok('gmail_search_messages (operator query)', preview(out, 1));
    } catch (e) {
      bad('gmail_search_messages (operator query)', (e as Error).message);
    }
  } else skipped('gmail tools', 'not connected');

  if (has('google_calendar')) {
    try {
      const now = new Date();
      const out = await callTool(tools, 'calendar_list_events', {
        timeMin: new Date(now.getTime() - 30 * 864e5).toISOString(),
        timeMax: new Date(now.getTime() + 60 * 864e5).toISOString(),
        calendarId: 'primary',
        limit: 5,
      });
      ok('calendar_list_events', preview(out, 2));
    } catch (e) {
      bad('calendar_list_events', (e as Error).message);
    }
  } else skipped('calendar tools', 'not connected');

  if (has('google_drive')) {
    try {
      const out = await callTool(tools, 'drive_search_files', { query: 'a', limit: 5 });
      ok('drive_search_files', preview(out, 2));
      firstSpreadsheetId = out.match(/^- \[([^\]]+)\].*spreadsheet/mi)?.[1];
    } catch (e) {
      bad('drive_search_files', (e as Error).message);
    }
  } else skipped('drive tools', 'not connected');

  if (has('google_sheets')) {
    if (firstSpreadsheetId) {
      try {
        const out = await callTool(tools, 'sheets_read_range', {
          spreadsheetId: firstSpreadsheetId,
          range: 'A1:D10',
        });
        ok('sheets_read_range', preview(out, 2));
      } catch (e) {
        bad('sheets_read_range', (e as Error).message);
      }
    } else {
      // Sheets scope alone can't enumerate files; without Drive we have no id.
      skipped('sheets_read_range', 'no spreadsheet id available (connect Google Drive to discover one)');
    }
  } else skipped('sheets tools', 'not connected');

  if (has('outlook_mail')) {
    try {
      const out = await callTool(tools, 'outlook_search_messages', { query: '', limit: 3 });
      ok('outlook_search_messages', preview(out, 2));
      const id = out.match(/^- \[([^\]]+)\]/m)?.[1];
      if (id) {
        const read = await callTool(tools, 'outlook_read_message', { messageId: id });
        ok('outlook_read_message', preview(read, 3));
      } else skipped('outlook_read_message', 'no message id from the search');
    } catch (e) {
      bad('outlook_search_messages', (e as Error).message);
    }
  } else skipped('outlook mail tools', 'not connected');

  if (has('outlook_calendar')) {
    try {
      const now = new Date();
      const out = await callTool(tools, 'outlook_list_events', {
        start: new Date(now.getTime() - 30 * 864e5).toISOString(),
        end: new Date(now.getTime() + 60 * 864e5).toISOString(),
        limit: 5,
      });
      ok('outlook_list_events', preview(out, 2));
    } catch (e) {
      bad('outlook_list_events', (e as Error).message);
    }
  } else skipped('outlook calendar tools', 'not connected');

  // ---- 4. Mutating calls (opt-in) ----
  if (WRITE) {
    console.log('\n4. Live write calls (--write)');

    if (has('gmail')) {
      try {
        const out = await callTool(tools, 'gmail_create_draft', {
          to: 'smoke-test@example.com',
          subject: 'LISA connector smoke test — safe to delete',
          body: 'Created by scripts/smoke-connectors.mts. Not sent to anyone.',
        });
        ok('gmail_create_draft', preview(out, 1));
      } catch (e) {
        bad('gmail_create_draft', (e as Error).message);
      }
    }

    if (has('google_calendar')) {
      let eventId: string | undefined;
      try {
        const start = new Date(Date.now() + 7 * 864e5);
        const end = new Date(start.getTime() + 30 * 60_000);
        const out = await callTool(tools, 'calendar_create_event', {
          summary: 'LISA connector smoke test — safe to delete',
          start: start.toISOString(),
          end: end.toISOString(),
          addMeetLink: true,
          calendarId: 'primary',
        });
        ok('calendar_create_event', preview(out, 3));
        eventId = out.match(/event id: ([^)]+)\)/)?.[1];
      } catch (e) {
        bad('calendar_create_event', (e as Error).message);
      }

      if (eventId) {
        try {
          const out = await callTool(tools, 'calendar_delete_event', { eventId, calendarId: 'primary' });
          ok('calendar_delete_event (cleanup)', preview(out, 1));
        } catch (e) {
          bad('calendar_delete_event (cleanup)', `${(e as Error).message} — event ${eventId} left behind`);
        }
      }
    }

    if (has('google_meet')) {
      try {
        const out = await callTool(tools, 'create_meet_space', {});
        ok('create_meet_space', preview(out, 2));
      } catch (e) {
        bad('create_meet_space', (e as Error).message);
      }
    }

    if (has('google_sheets') && !firstSpreadsheetId) {
      // The Sheets scope can't enumerate files (that's Drive), so with no Drive
      // connector there is no spreadsheet id to test against. Create a scratch one
      // — same scope, no extra grant. It is NOT deleted afterwards: deleting a file
      // needs Drive. The name says so, and this only runs under --write.
      try {
        const token = await getValidAccessToken(userId, 'google_sheets');
        const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            properties: { title: 'LISA connector smoke test — safe to delete' },
          }),
        });
        if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
        firstSpreadsheetId = (await res.json()).spreadsheetId;
        ok('scratch spreadsheet created', `${firstSpreadsheetId} (delete it manually — no Drive scope to clean up)`);
      } catch (e) {
        bad('scratch spreadsheet created', (e as Error).message);
      }
    }

    if (has('google_sheets') && firstSpreadsheetId) {
      try {
        const out = await callTool(tools, 'sheets_append_rows', {
          spreadsheetId: firstSpreadsheetId,
          range: 'Sheet1',
          rows: [
            ['Deadline', 'Matter', 'Owner'],
            ['2026-09-01', 'Alvarez v. Denton', 'D. Ruiz'],
          ],
        });
        ok('sheets_append_rows', preview(out, 1));
      } catch (e) {
        bad('sheets_append_rows', (e as Error).message);
      }

      try {
        const out = await callTool(tools, 'sheets_read_range', {
          spreadsheetId: firstSpreadsheetId,
          range: 'Sheet1!A1:C10',
        });
        // Round-trip check: what we appended must be what we read back.
        if (!out.includes('Alvarez v. Denton')) {
          bad('sheets_read_range', `appended row not found in read-back: ${preview(out, 3)}`);
        } else {
          ok('sheets_read_range', preview(out, 3));
        }
      } catch (e) {
        bad('sheets_read_range', (e as Error).message);
      }
    }
  } else {
    console.log('\n4. Live write calls — skipped (pass --write to run them)');
  }

  // ---- 5. What the agent is told ----
  console.log('\n5. System-prompt section the agent receives');
  const guidance = buildConnectorGuidance(connected);
  console.log(guidance.split('\n').map((l) => `  ${l}`).join('\n'));

  console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped`);
  process.exit(fail ? 1 : 0);
}

main().catch((err) => {
  console.error('smoke failed:', err);
  process.exit(1);
});
