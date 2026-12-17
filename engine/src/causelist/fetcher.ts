// HTTP for the court cause-list sites: one request at a time per site, starts
// at least a second apart, 25 s timeouts, 8 MiB bodies at most. Ported from
// scripts/tshc-cause-list.mjs and scripts/aphc-cause-list.mjs (verified live
// 2026-10-19). A page that asks for a captcha or a refusal (403/429) is a
// BlockedError: the run is recorded as "captcha" and a person refreshes it.
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

/** The parsers found something other than the page they know. */
export class ExtractionError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

/** The court site asked for a captcha or refused the server. */
export class BlockedError extends ExtractionError {
  constructor(message: string) { super(message, 503); }
}

/** Tests set spacingMs to 0; production keeps one request a second per site. */
export const timing = { spacingMs: 1000, timeoutMs: 25_000, maxBytes: 8 * 1024 * 1024 };

export const USER_AGENT = 'CouncilGPT-CauseList/1.0';

const CAPTCHA = /captcha|are you (?:a )?(?:human|robot)|access denied|request (?:was )?blocked|attention required|cf-challenge/i;

/** A page that is a challenge or a block, not a cause list. */
export const looksBlocked = (text: string) => CAPTCHA.test(text);

export interface Fetched { status: number; headers: Headers; bytes: Buffer; fetchedAt: string }

/** Serialises a site's requests and spaces their starts. */
export function createGate() {
  let queue: Promise<unknown> = Promise.resolve();
  let nextAt = 0;
  return function run<T>(fn: () => Promise<T>): Promise<T> {
    const task = queue.then(async () => {
      await delay(Math.max(0, nextAt - Date.now()));
      nextAt = Date.now() + timing.spacingMs;
      return fn();
    });
    queue = task.catch(() => {});
    return task;
  };
}

async function readCapped(res: Response, label: string): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > timing.maxBytes) {
      await reader.cancel();
      throw new ExtractionError(`${label} response exceeds 8 MiB`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** One request through the site's gate. Redirects are returned, not followed. */
export async function fetchOnce(gate: ReturnType<typeof createGate>, label: string, url: URL, init: { method?: string; body?: URLSearchParams; headers?: Record<string, string>; redirect?: RequestRedirect }): Promise<Fetched> {
  return gate(async () => {
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method || (init.body ? 'POST' : 'GET'),
        ...(init.body ? { body: init.body } : {}),
        headers: { Accept: 'text/html,text/plain,application/json', 'User-Agent': USER_AGENT, ...(init.headers || {}) },
        redirect: init.redirect || 'manual',
        signal: AbortSignal.timeout(timing.timeoutMs),
      });
    } catch (e: any) {
      throw new ExtractionError(`${label} request failed or timed out (${String(e?.name || 'Error')})`);
    }
    if (res.status === 403 || res.status === 429) {
      await res.body?.cancel().catch(() => {});
      throw new BlockedError(`${label} refused the request (HTTP ${res.status})`);
    }
    const bytes = res.status >= 300 && res.status < 400 ? (await res.body?.cancel().catch(() => {}), Buffer.alloc(0)) : await readCapped(res, label);
    return { status: res.status, headers: res.headers, bytes, fetchedAt: new Date().toISOString() };
  });
}

export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Throws BlockedError for a challenge page, else the parse error as it was. */
export function blockedOr(err: unknown, text: string): never {
  if (looksBlocked(text)) throw new BlockedError('The court site showed a captcha or a block page');
  throw err;
}

export function validateDate(date: string): string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new ExtractionError('date must be a real date in YYYY-MM-DD format', 400);
  }
  return date;
}

/** 2026-10-16 -> 16-10-2026, the form both sites use. */
export const upstreamDate = (date: string) => validateDate(date).split('-').reverse().join('-');

export const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
