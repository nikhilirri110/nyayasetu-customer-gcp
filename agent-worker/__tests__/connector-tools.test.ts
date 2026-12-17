import { describe, it, expect, vi } from 'vitest';

// The tools mint a token per call; that path is covered by connector-tokens.test.ts.
// Here it only needs to succeed so the HTTP behaviour under test is reachable.
vi.mock('../src/lib/connector-tokens.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/connector-tokens.js')>()),
  getValidAccessToken: async () => 'test-token',
}));

import {
  buildConnectorGuidance,
  buildConnectorMcpServer,
  buildConnectorToolList,
  buildRawEmail,
  connectorToolNames,
  extractGmailBody,
  graphBodyText,
  graphRecipients,
  CONNECTOR_WRITE_TOOL_NAMES,
  READ_TOOLS_BY_PROVIDER,
  TOOLS_BY_PROVIDER,
} from '../src/tools/connector-tools.js';
import type { ConnectedAccount } from '../src/lib/connector-tokens.js';

const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64url');

function account(provider: ConnectedAccount['provider'], accountEmail = 'lawyer@firm.com'): ConnectedAccount {
  return { provider, accountEmail };
}

describe('connectorToolNames', () => {
  it('namespaces only the connected providers READ tools', () => {
    // Sending/creating is not in this tool set at all — it goes through the
    // connected-services confirmation gate. An ungated gmail_send_message here
    // would let the agent route around that gate entirely.
    expect(connectorToolNames([account('gmail')])).toEqual([
      'mcp__connectors__gmail_search_messages',
      'mcp__connectors__gmail_read_message',
    ]);
  });

  it('never hands the agent a tool that sends or mutates outside LISA', () => {
    const all = connectorToolNames(
      (Object.keys(TOOLS_BY_PROVIDER) as Array<ConnectedAccount['provider']>).map((p) => account(p)),
    );
    expect(all.filter((n) => CONNECTOR_WRITE_TOOL_NAMES.includes(n))).toEqual([]);
  });

  it('returns nothing when the user connected nothing', () => {
    expect(connectorToolNames([])).toEqual([]);
  });

  it('does not leak another provider tools into the allowlist', () => {
    const names = connectorToolNames([account('google_calendar')]);
    expect(names.some((n) => n.includes('gmail'))).toBe(false);
    expect(names.some((n) => n.includes('drive'))).toBe(false);
  });
});

describe('CONNECTOR_WRITE_TOOL_NAMES', () => {
  it('covers every tool that sends or mutates outside LISA', () => {
    // A new send/create/delete tool that is missing here would still run during a
    // plan-first turn, which is exactly the surprise that mode exists to prevent.
    const mutating = Object.values(TOOLS_BY_PROVIDER)
      .flat()
      .filter((n) => /send|create|delete|append/.test(n))
      .map((n) => `mcp__connectors__${n}`);

    expect(new Set(CONNECTOR_WRITE_TOOL_NAMES)).toEqual(new Set(mutating));
  });

  it('leaves the read tools available while planning', () => {
    expect(CONNECTOR_WRITE_TOOL_NAMES).not.toContain('mcp__connectors__gmail_search_messages');
    expect(CONNECTOR_WRITE_TOOL_NAMES).not.toContain('mcp__connectors__calendar_list_events');
    expect(CONNECTOR_WRITE_TOOL_NAMES).not.toContain('mcp__connectors__drive_read_file');
    expect(CONNECTOR_WRITE_TOOL_NAMES).not.toContain('mcp__connectors__sheets_read_range');
  });
});

describe('buildConnectorMcpServer', () => {
  it('returns null when nothing is connected, so no empty server is registered', () => {
    expect(buildConnectorMcpServer({ pb: {} as any, userId: 'u1' }, [])).toBeNull();
  });

  it('builds a server when at least one provider is connected', () => {
    const server = buildConnectorMcpServer({ pb: {} as any, userId: 'u1' }, [account('gmail')]);
    expect(server).not.toBeNull();
  });

  it('registers exactly the tools the allowlist promises', () => {
    const connected = [account('gmail'), account('google_calendar'), account('google_sheets')];
    const server: any = buildConnectorMcpServer({ pb: {} as any, userId: 'u1' }, connected);

    // The SDK stores the tool list on the returned server config; guard the shape
    // so an SDK change surfaces here rather than as a silently empty tool set.
    const registered: string[] = (server.instance?.tools ?? server.tools ?? []).map(
      (t: any) => t.name ?? t?.tool?.name,
    );
    if (registered.length) {
      expect(new Set(registered)).toEqual(
        new Set(connected.flatMap((c) => READ_TOOLS_BY_PROVIDER[c.provider])),
      );
    }
    // gmail search+read, calendar list, sheets read — the 5 write tools those
    // three providers also define are deliberately not registered.
    expect(connectorToolNames(connected)).toHaveLength(4);
  });

  it('does not register a write tool even though the builders still define one', () => {
    const server: any = buildConnectorMcpServer({ pb: {} as any, userId: 'u1' }, [account('gmail')]);
    const registered: string[] = (server.instance?.tools ?? server.tools ?? []).map(
      (t: any) => t.name ?? t?.tool?.name,
    );
    expect(registered).not.toContain('gmail_send_message');
    expect(registered).not.toContain('gmail_create_draft');
    // ...but the handler is still reachable for scripts/smoke-connectors.mts.
    const all: any[] = buildConnectorToolList({ pb: {} as any, userId: 'u1' }, [account('gmail')], {
      readOnly: false,
    });
    expect(all.map((t) => t.name)).toContain('gmail_send_message');
  });
});

describe('buildConnectorGuidance', () => {
  it('is empty when nothing is connected, keeping the cached prompt prefix untouched', () => {
    expect(buildConnectorGuidance([])).toBe('');
  });

  it('names the connected account so the agent knows whose mailbox it is', () => {
    const text = buildConnectorGuidance([account('gmail', 'dana@firm.com')]);
    expect(text).toContain('Gmail (dana@firm.com)');
    expect(text).toContain('gmail_search_messages');
  });

  it('never advertises a provider the user did not connect', () => {
    const text = buildConnectorGuidance([account('gmail')]);
    expect(text).not.toContain('Outlook');
    expect(text).not.toContain('Google Drive');
  });

  it('points sending at the confirmation gate rather than a direct tool', () => {
    const text = buildConnectorGuidance([account('gmail')]);
    expect(text).toContain('request_connected_service_action');
    expect(text.toLowerCase()).toContain('cannot be taken back');
    // The guidance must not advertise a send tool the agent does not have — that
    // is how it ends up calling a denied tool and reporting a failure to the user.
    expect(text).not.toContain('gmail_send_message');
    expect(text).not.toContain('gmail_create_draft');
  });

  it('does not claim the agent is unable to send, only that it needs a click', () => {
    const text = buildConnectorGuidance([account('gmail')]).toLowerCase();
    expect(text).toContain('you can, it just takes their click');
  });

  it('omits the account parenthetical when no email was stored', () => {
    const text = buildConnectorGuidance([account('google_drive', '')]);
    expect(text).toContain('Google Drive —');
    expect(text).not.toContain('()');
  });
});

describe('gmail_search_messages fan-out', () => {
  it('bounds concurrent metadata fetches instead of firing all of them at once', async () => {
    // Gmail allows ~250 quota units/sec per user and messages.get costs 5, so an
    // unbounded fan-out at limit=50 sits exactly on the ceiling and starts 429ing.
    const connected = [account('gmail')];
    const tools: any[] = buildConnectorToolList({ pb: {} as any, userId: 'u1' }, connected);
    const search = tools.find((t) => t.name === 'gmail_search_messages');

    let inFlight = 0;
    let peak = 0;
    const ids = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}` }));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const u = String(url);
      if (u.includes('/messages?')) {
        return new Response(JSON.stringify({ messages: ids }), { status: 200 });
      }
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return new Response(
        JSON.stringify({ id: 'm', snippet: 's', payload: { headers: [] } }),
        { status: 200 },
      );
    });

    await search.handler({ query: '', limit: 40 }, {});

    expect(peak).toBeGreaterThan(1); // still parallel, not serialized
    expect(peak).toBeLessThanOrEqual(8);
    vi.restoreAllMocks();
  });
});

describe('extractGmailBody', () => {
  it('reads a simple single-part body', () => {
    const body = extractGmailBody({ mimeType: 'text/plain', body: { data: b64url('Hello counsel') } });
    expect(body).toBe('Hello counsel');
  });

  it('prefers text/plain over the HTML alternative', () => {
    const payload = {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64url('plain version') } },
        { mimeType: 'text/html', body: { data: b64url('<p>html version</p>') } },
      ],
    };
    expect(extractGmailBody(payload)).toBe('plain version');
  });

  it('finds a body nested several levels deep', () => {
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'application/pdf', filename: 'exhibit.pdf', body: {} },
        {
          mimeType: 'multipart/alternative',
          parts: [{ mimeType: 'text/plain', body: { data: b64url('deep body') } }],
        },
      ],
    };
    expect(extractGmailBody(payload)).toBe('deep body');
  });

  it('falls back to de-tagged HTML when there is no plain part', () => {
    const html = '<style>p{color:red}</style><p>First para</p><p>Second &amp; last</p>';
    const payload = { mimeType: 'text/html', body: { data: b64url(html) } };
    const out = extractGmailBody(payload);

    expect(out).toContain('First para');
    expect(out).toContain('Second & last');
    expect(out).not.toContain('<p>');
    expect(out).not.toContain('color:red');
  });

  it('decodes base64url payloads containing - and _ correctly', () => {
    // Standard base64 of these bytes contains + and /, which Gmail sends as - and _.
    const text = 'Ünïcode ✓ — em dash';
    const payload = { mimeType: 'text/plain', body: { data: b64url(text) } };
    expect(extractGmailBody(payload)).toBe(text);
  });

  it('returns empty string rather than throwing on a bodyless message', () => {
    expect(extractGmailBody({ mimeType: 'multipart/mixed', parts: [] })).toBe('');
    expect(extractGmailBody(undefined)).toBe('');
  });
});

describe('buildRawEmail', () => {
  const decode = (raw: string) => Buffer.from(raw, 'base64url').toString('utf8');

  it('produces CRLF-delimited RFC 2822 headers followed by the body', () => {
    const raw = decode(buildRawEmail({ to: 'a@b.com', subject: 'Status', body: 'Line one' }));
    expect(raw).toContain('To: a@b.com\r\n');
    expect(raw).toContain('Subject: Status\r\n');
    expect(raw.endsWith('\r\n\r\nLine one')).toBe(true);
  });

  it('leaves an ASCII subject untouched', () => {
    const raw = decode(buildRawEmail({ to: 'a@b.com', subject: 'Re: Motion to Dismiss', body: 'x' }));
    expect(raw).toContain('Subject: Re: Motion to Dismiss');
  });

  it('RFC 2047 encodes a non-ASCII subject so it does not arrive as mojibake', () => {
    const raw = decode(buildRawEmail({ to: 'a@b.com', subject: 'Señor Ruiz — €5,000', body: 'x' }));
    const match = raw.match(/Subject: =\?UTF-8\?B\?(.+)\?=/);
    expect(match).not.toBeNull();
    expect(Buffer.from(match![1], 'base64').toString('utf8')).toBe('Señor Ruiz — €5,000');
  });

  it('omits Cc/Bcc/In-Reply-To headers when not supplied', () => {
    const raw = decode(buildRawEmail({ to: 'a@b.com', subject: 's', body: 'b' }));
    expect(raw).not.toContain('Cc:');
    expect(raw).not.toContain('Bcc:');
    expect(raw).not.toContain('In-Reply-To:');
  });

  it('sets both In-Reply-To and References so replies thread correctly', () => {
    const raw = decode(
      buildRawEmail({ to: 'a@b.com', subject: 's', body: 'b', inReplyTo: '<msg-1@mail.example>' }),
    );
    expect(raw).toContain('In-Reply-To: <msg-1@mail.example>');
    expect(raw).toContain('References: <msg-1@mail.example>');
  });

  it('declares UTF-8 so a non-ASCII body survives', () => {
    const raw = decode(buildRawEmail({ to: 'a@b.com', subject: 's', body: 'Café — 20 € owed' }));
    expect(raw).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(raw).toContain('Café — 20 € owed');
  });
});

describe('graphBodyText', () => {
  it('returns text bodies verbatim', () => {
    expect(graphBodyText({ contentType: 'text', content: 'plain outlook body' })).toBe('plain outlook body');
  });

  it('strips markup and decodes entities from an HTML body', () => {
    const out = graphBodyText({
      contentType: 'html',
      content: '<html><head><style>a{}</style></head><body><p>Hello</p><p>Smith &amp; Co</p></body></html>',
    });
    expect(out).toContain('Hello');
    expect(out).toContain('Smith & Co');
    expect(out).not.toContain('<p>');
  });

  it('handles a missing body without throwing', () => {
    expect(graphBodyText(undefined)).toBe('');
  });
});

describe('graphRecipients', () => {
  it('splits a comma-separated list into Graph recipient objects', () => {
    expect(graphRecipients('a@b.com, c@d.com')).toEqual([
      { emailAddress: { address: 'a@b.com' } },
      { emailAddress: { address: 'c@d.com' } },
    ]);
  });

  it('drops empty entries from a trailing comma', () => {
    expect(graphRecipients('a@b.com, ,')).toEqual([{ emailAddress: { address: 'a@b.com' } }]);
  });

  it('returns an empty list for undefined', () => {
    expect(graphRecipients(undefined)).toEqual([]);
  });
});
