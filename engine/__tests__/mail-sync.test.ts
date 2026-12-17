// Mailbox sync never skips mail: Gmail stops at `max` and resumes from the
// saved page, Outlook keeps every id it read and recovers an expired delta link.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let respond: (url: string) => any = () => ({});

vi.mock('../src/workflow/connector.js', () => {
  class VendorError extends Error { constructor(public status: number, message: string) { super(message); } }
  return {
    VendorError,
    ReconnectNeeded: class extends Error {},
    ConnectorConfigError: class extends Error {},
    vendorFetch: vi.fn(),
    vendorJson: vi.fn(async (_c: any, url: string) => { calls.push(url); return respond(url); }),
  };
});
vi.mock('../src/pb.js', () => ({ db: async () => ({}) }));
vi.mock('../src/workflow/triage.js', () => ({ triageAndStore: vi.fn(), userScope: vi.fn() }));
vi.mock('../src/workflow/calendar.js', () => ({ syncCalendar: vi.fn() }));

import { newMessageIds } from '../src/workflow/mail.js';
import { VendorError } from '../src/workflow/connector.js';
import { withRetryIds } from '../src/workflow/sync.js';

const conn = (o: Record<string, unknown> = {}): any => ({ id: 'c1', vendor: 'google', mail_cursor: '100', mail_since: '', last_mail_sync: '2026-10-14T10:00:00.000Z', ...o });
const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ messagesAdded: [{ message: { id: `m${from + i}` } }] }));

describe('Gmail history paging', () => {
  beforeEach(() => { calls.length = 0; });

  it('reads past max over several runs without skipping a message', async () => {
    // 3 pages of 200 history records; the mailbox is at history id 999.
    respond = (url) => {
      const token = new URL(url).searchParams.get('pageToken');
      if (!token) return { history: page(0, 200), nextPageToken: 'p2', historyId: '999' };
      if (token === 'p2') return { history: page(200, 200), nextPageToken: 'p3', historyId: '999' };
      return { history: page(400, 150), historyId: '999' };
    };
    const seen: string[] = [];
    let c = conn();
    for (let run = 0; run < 5; run++) {
      const r = await newMessageIds(c, 200);
      seen.push(...r.ids);
      c = conn({ mail_cursor: r.cursor });
      if (!r.cursor.includes('|')) break;
    }
    expect(seen).toHaveLength(550);
    expect(new Set(seen).size).toBe(550);
    // Only after the last page does the cursor move to the mailbox's newest id.
    expect(c.mail_cursor).toBe('999');
    // Every request kept the original start id.
    expect(calls.every((u) => new URL(u).searchParams.get('startHistoryId') === '100')).toBe(true);
  });

  it('keeps the start id and next page when it stops early', async () => {
    respond = () => ({ history: page(0, 250), nextPageToken: 'next', historyId: '999' });
    const r = await newMessageIds(conn(), 200);
    expect(r.ids).toHaveLength(250);
    expect(r.cursor).toBe('100|next');
  });

  it('lists a large backlog page by page after the history id expires', async () => {
    respond = (url) => {
      if (url.includes('/history')) throw new VendorError(404, 'Google 404: not found');
      if (url.includes('/profile')) return { historyId: '777' };
      const token = new URL(url).searchParams.get('pageToken');
      if (!token) return { messages: Array.from({ length: 200 }, (_, i) => ({ id: `a${i}` })), nextPageToken: 'L2' };
      return { messages: Array.from({ length: 50 }, (_, i) => ({ id: `b${i}` })) };
    };
    const first = await newMessageIds(conn(), 200);
    expect(first.ids).toHaveLength(200);
    expect(first.cursor).toMatch(/^L\|777\|\d+\|L2$/);
    const second = await newMessageIds(conn({ mail_cursor: first.cursor }), 200);
    expect(second.ids).toHaveLength(50);
    expect(second.cursor).toBe('777');
  });
});

describe('Outlook delta', () => {
  beforeEach(() => { calls.length = 0; });

  it('returns every id on the pages it read', async () => {
    let n = 0;
    respond = () => {
      n++;
      const value = Array.from({ length: 100 }, (_, i) => ({ id: `o${n}-${i}` }));
      return n < 3 ? { value: value.slice(0, 90), '@odata.nextLink': `https://graph/next${n}` } : { value, '@odata.nextLink': 'https://graph/next3' };
    };
    const r = await newMessageIds(conn({ vendor: 'microsoft', mail_cursor: 'https://graph/delta-old' }), 200);
    expect(r.ids).toHaveLength(280);
    expect(r.cursor).toBe('https://graph/next3');
  });

  it('starts a new delta query from the last sync when the delta link expired', async () => {
    respond = (url) => {
      if (url === 'https://graph/delta-old') throw new VendorError(410, 'Microsoft 410: syncStateNotFound');
      return { value: [{ id: 'x1' }], '@odata.deltaLink': 'https://graph/delta-new' };
    };
    const r = await newMessageIds(conn({ vendor: 'microsoft', mail_cursor: 'https://graph/delta-old' }), 200);
    expect(r).toEqual({ ids: ['x1'], cursor: 'https://graph/delta-new' });
    expect(new URL(calls[1]).searchParams.get('$filter')).toBe('receivedDateTime ge 2026-10-14T10:00:00.000Z');
  });

  it('still fails on other errors', async () => {
    respond = () => { throw new VendorError(500, 'Microsoft 500: boom'); };
    await expect(newMessageIds(conn({ vendor: 'microsoft', mail_cursor: 'https://graph/delta-old' }), 200)).rejects.toThrow(/500/);
  });
});

describe('retry ids', () => {
  it('keeps only as many as fit in the settings field', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `AAMkAD${'x'.repeat(140)}${i}`);
    const s = withRetryIds({ keep: true }, ids);
    expect(JSON.stringify(s).length).toBeLessThanOrEqual(3800);
    expect((s.retry_ids as string[]).length).toBeGreaterThan(10);
    expect(s.keep).toBe(true);
    expect(withRetryIds({}, ['a', 'b']).retry_ids).toEqual(['a', 'b']);
  });
});
