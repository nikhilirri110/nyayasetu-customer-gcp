// Mailbox and calendar sync for one connection: incremental mail (Gmail history
// id or Graph delta link) every 3 minutes, the calendar window every 10.
// Bounded per run (200 messages), leased so two engines never sync the same
// connection, and recorded in connector_events (counts and errors only).
import { db } from '../pb.js';
import { ConnectorConfigError, ReconnectNeeded, type Connector } from './connector.js';
import { getMessage, newMessageIds } from './mail.js';
import { triageAndStore, userScope } from './triage.js';
import { syncCalendar } from './calendar.js';

export const MAIL_EVERY_MS = Number(process.env.MAIL_SYNC_MS || 3 * 60_000);
export const CAL_EVERY_MS = Number(process.env.CALENDAR_SYNC_MS || 10 * 60_000);
const MAX_PER_RUN = 200;
const ERROR_BACKOFF_MS = 15 * 60_000;

async function logEvent(c: Connector, kind: string, ok: boolean, count: number, detail: Record<string, unknown> = {}) {
  await (await db()).collection('connector_events').create({ firm: c.firm, user: c.user, connector: c.id, kind, ok, count, detail }).catch(() => {});
}

/** Settings with as many retry ids as fit: the field holds 4,000 bytes and an Outlook id is about 150 characters. */
export function withRetryIds(settings: any, ids: string[], limit = 3800): Record<string, unknown> {
  const base = { ...(settings || {}) };
  const keep: string[] = [];
  let size = JSON.stringify({ ...base, retry_ids: [] }).length;
  for (const id of ids) {
    size += JSON.stringify(id).length + 1;
    if (size > limit) break;
    keep.push(id);
  }
  return { ...base, retry_ids: keep };
}

/** Run fn with up to `n` at once. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

export async function syncMail(c: Connector): Promise<number> {
  const pb = await db();
  const started = Date.now();
  try {
    const fresh = await newMessageIds(c, MAX_PER_RUN);
    // Messages that failed last time (rate limits, timeouts) are tried again first.
    const retry: string[] = Array.isArray(c.settings?.retry_ids) ? c.settings.retry_ids : [];
    const ids = [...new Set([...retry, ...fresh.ids])];
    const cursor = fresh.cursor;
    const scope = await userScope(c.user, c.firm);
    let stored = 0, skipped = 0, failed = 0;
    const failedIds: string[] = [];
    // Two at a time: Gmail allows about 250 quota units a second per user and a full message costs 5.
    await pool(ids, 2, async (id) => {
      try {
        const msg = await getMessage(c, id);
        if (msg.fromMe || msg.labels.includes('DRAFT') || msg.labels.includes('SPAM') || msg.labels.includes('TRASH')) { skipped++; return; }
        if ((await triageAndStore(c, msg, scope))) stored++; else skipped++;
      } catch (err: any) {
        if (err instanceof ReconnectNeeded || err instanceof ConnectorConfigError) throw err;
        failed++;
        failedIds.push(id);
        console.warn(`[mail] ${c.id} message failed:`, String(err?.message || err).slice(0, 160));
      }
    });
    const now = new Date();
    await pb.collection('connectors').update(c.id, { settings: withRetryIds(c.settings, failedIds), mail_cursor: cursor, last_mail_sync: now.toISOString(), next_mail_sync: new Date(now.getTime() + MAIL_EVERY_MS).toISOString(), last_error: '', lease_until: '' });
    if (stored || failed || !c.last_mail_sync) await logEvent(c, 'mail_sync', failed === 0, stored, { skipped, failed, ms: Date.now() - started });
    return stored;
  } catch (err: any) {
    const msg = String(err?.message || err).slice(0, 500);
    if (!(err instanceof ReconnectNeeded)) {
      await pb.collection('connectors').update(c.id, { last_error: msg, next_mail_sync: new Date(Date.now() + ERROR_BACKOFF_MS).toISOString(), lease_until: '' }).catch(() => {});
    }
    await logEvent(c, 'error', false, 0, { stage: 'mail', error: msg });
    return 0;
  }
}

export async function syncCalendarFor(c: Connector): Promise<number> {
  const pb = await db();
  try {
    const scope = await userScope(c.user, c.firm);
    const r = await syncCalendar(c, { matters: scope.matters, contacts: new Map([...scope.contacts].map(([k, v]) => [k, { matters: v.matters }])) });
    const now = new Date();
    await pb.collection('connectors').update(c.id, { last_cal_sync: now.toISOString(), next_cal_sync: new Date(now.getTime() + CAL_EVERY_MS).toISOString(), last_error: '', lease_until: '' });
    if (r.upserted || r.removed || !c.last_cal_sync) await logEvent(c, 'calendar_sync', true, r.upserted, { removed: r.removed, proposals: r.proposals });
    return r.upserted;
  } catch (err: any) {
    const msg = String(err?.message || err).slice(0, 500);
    if (!(err instanceof ReconnectNeeded)) await pb.collection('connectors').update(c.id, { last_error: msg, next_cal_sync: new Date(Date.now() + ERROR_BACKOFF_MS).toISOString(), lease_until: '' }).catch(() => {});
    await logEvent(c, 'error', false, 0, { stage: 'calendar', error: msg });
    return 0;
  }
}
