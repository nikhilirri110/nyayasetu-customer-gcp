/**
 * Shared throttling primitives for external legal-research tools
 * (courtlistener-tools.ts, indiankanoon-tools.ts, indiacode-tools.ts) that
 * each call a third-party API with no official (or very tight) rate limit
 * and must stop a looping agent once a run has spent its budget.
 */

/**
 * Serializes the START of every outbound request process-wide and spaces
 * them by `minIntervalMs` so bursts can't trip the target API's rate limit.
 * Returns a gate() function to await before each request.
 */
export function createRateGate(minIntervalMs: number): () => Promise<void> {
  let chain: Promise<void> = Promise.resolve();
  let lastStart = 0;
  return function rateGate(): Promise<void> {
    const prev = chain;
    chain = (async () => {
      await prev.catch(() => {});
      const wait = lastStart + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastStart = Date.now();
    })();
    return chain;
  };
}

/** The run's AbortSignal, used as a WeakMap key so per-run state is scoped to
 *  a single (sub)run and GC'd with it. No signal (e.g. unit tests) => undefined. */
export function runKeyOf(extra: unknown): object | undefined {
  const s = (extra as { signal?: unknown } | undefined)?.signal;
  return s && typeof s === 'object' ? (s as object) : undefined;
}

/**
 * Per-run budget keyed on runKeyOf(extra). Once a run exceeds `limit`, every
 * tool sharing this budget should refuse (forcing the model to synthesize from
 * what it already has instead of looping). Returns an overBudget(extra, cost)
 * predicate that also charges the call.
 *
 * `cost` matters: one search_case_law call spends one upstream API request PER
 * QUERY, so charging a flat 1 per tool call let a 14-call budget spend up to 70
 * requests — enough to blow a 50/hour account cap in a single run. Callers pass
 * the number of requests they are about to make.
 */
export function createCallBudget(limit: number): (extra: unknown, cost?: number) => boolean {
  const counts = new WeakMap<object, number>();
  return function overBudget(extra: unknown, cost = 1): boolean {
    const key = runKeyOf(extra);
    if (!key) return false;
    const n = (counts.get(key) ?? 0) + cost;
    counts.set(key, n);
    return n > limit;
  };
}

/** One rolling quota window, e.g. `{ limit: 5, windowMs: 60_000, label: 'minute' }`. */
export interface RateWindow {
  limit: number;
  windowMs: number;
  label: string;
}

/** Thrown by a rate limiter when the wait to get a slot exceeds `maxWaitMs`. */
export class RateLimitExceededError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs: number,
    readonly windowLabel: string,
  ) {
    super(message);
    this.name = 'RateLimitExceededError';
  }
}

export interface RateLimiterOptions {
  /** Injectable for tests. */
  now?: () => number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * Longest we will block waiting for a slot before failing fast. Sized to cover
   * the shortest (per-minute) window, so ordinary pacing always resolves, while a
   * blown hour/day cap surfaces immediately instead of hanging the run.
   */
  maxWaitMs?: number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Multi-window sliding-window rate limiter.
 *
 * Replaces the old fixed-interval spacing (`createRateGate`), which forced a
 * constant gap between EVERY request: a 4-query search serialized into ~50s of
 * dead waiting, which users reported as the tool hanging. A sliding window
 * instead lets a burst up to the real per-minute allowance through instantly and
 * only paces once the window is actually full — strictly safer than fixed
 * spacing (it also enforces the hour/day caps, which spacing never did) while
 * being far faster in the common case.
 *
 * Acquires are serialized so concurrent callers can't all claim the same slot.
 */
export function createRateLimiter(
  windows: RateWindow[],
  opts: RateLimiterOptions = {},
): { acquire: () => Promise<void>; snapshot: () => Array<{ label: string; used: number; limit: number }> } {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? realSleep;
  const maxWaitMs = opts.maxWaitMs ?? 70_000;
  const longestWindow = windows.reduce((m, w) => Math.max(m, w.windowMs), 0);

  /** Timestamps of granted slots, ascending. */
  const grants: number[] = [];
  let chain: Promise<void> = Promise.resolve();

  function prune(t: number): void {
    const cutoff = t - longestWindow;
    let drop = 0;
    while (drop < grants.length && grants[drop] <= cutoff) drop++;
    if (drop) grants.splice(0, drop);
  }

  /** How long until a slot frees up, and which window is holding it back. */
  function waitFor(t: number): { wait: number; label: string } {
    let wait = 0;
    let label = '';
    for (const w of windows) {
      // Strictly-greater: a grant exactly `windowMs` old has already aged out.
      const inWindow = grants.filter((ts) => ts > t - w.windowMs);
      if (inWindow.length < w.limit) continue;
      const candidate = inWindow[0] + w.windowMs - t;
      if (candidate > wait) {
        wait = candidate;
        label = w.label;
      }
    }
    return { wait, label };
  }

  async function acquire(): Promise<void> {
    const prev = chain;
    let release!: () => void;
    chain = new Promise<void>((r) => {
      release = r;
    });
    await prev.catch(() => {});
    try {
      prune(now());
      const { wait, label } = waitFor(now());
      if (wait > maxWaitMs) {
        throw new RateLimitExceededError(
          `rate limit reached for the ${label} window; a slot frees up in ~${Math.ceil(wait / 1000)}s`,
          wait,
          label,
        );
      }
      if (wait > 0) await sleep(wait);
      const t = now();
      prune(t);
      grants.push(t);
    } finally {
      release();
    }
  }

  function snapshot(): Array<{ label: string; used: number; limit: number }> {
    const t = now();
    return windows.map((w) => ({
      label: w.label,
      used: grants.filter((ts) => ts > t - w.windowMs).length,
      limit: w.limit,
    }));
  }

  return { acquire, snapshot };
}

/**
 * Combine abort signals, e.g. a run's cancellation signal with a request timeout.
 *
 * `AbortSignal.any` only exists from Node 20.3, and the runtime image is pinned to
 * `node:20-slim`. A TypeError here would fail EVERY outbound research request — the
 * exact outage this module exists to prevent — so fall back rather than assume.
 */
export function anySignal(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const controller = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

export interface RetryOptions {
  /** Retry attempts AFTER the first try. Default 1 (so two tries total). */
  retries?: number;
  /** Whether this error is worth another attempt. */
  isRetryable: (err: unknown, attempt: number) => boolean;
  /** How long to wait before the next attempt. Default 0. */
  delayMs?: (err: unknown, attempt: number) => number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Run `fn`, retrying transient failures. A single network blip or 5xx used to
 * kill an entire case-law search outright, since nothing here retried.
 */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const retries = opts.retries ?? 1;
  const sleep = opts.sleep ?? realSleep;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !opts.isRetryable(err, attempt)) throw err;
      const delay = opts.delayMs?.(err, attempt) ?? 0;
      if (delay > 0) await sleep(delay);
    }
  }
  throw lastErr;
}

/** Strip HTML tags and decode the handful of entities these legal-research
 *  APIs actually emit (search snippets / document text), collapsing whitespace. */
export function stripHtml(text?: string): string {
  if (!text) return '';
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
