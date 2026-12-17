import { describe, it, expect } from 'vitest';
import {
  createRateLimiter,
  RateLimitExceededError,
  withRetry,
  createCallBudget,
  anySignal,
} from '../src/tools/research-throttle.js';

/** Deterministic clock: time only advances when the limiter sleeps. */
function fakeClock() {
  let t = 0;
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    slept,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('createRateLimiter', () => {
  it('lets a burst up to the window limit through without sleeping', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter([{ limit: 5, windowMs: MIN, label: 'minute' }], clock);

    for (let i = 0; i < 5; i++) await limiter.acquire();

    expect(clock.slept).toEqual([]);
  });

  it('delays the request past the limit until the window slides', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter([{ limit: 5, windowMs: MIN, label: 'minute' }], clock);

    for (let i = 0; i < 5; i++) await limiter.acquire();
    await limiter.acquire();

    // 6th must wait for the oldest of the 5 (taken at t=0) to age out.
    expect(clock.slept).toEqual([MIN]);
  });

  it('enforces the hourly window, not just the per-minute one', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter(
      [
        { limit: 5, windowMs: MIN, label: 'minute' },
        { limit: 10, windowMs: HOUR, label: 'hour' },
      ],
      // Allow a long block so this test exercises the pacing path; the fail-fast
      // path under the default maxWaitMs is covered separately below.
      { ...clock, maxWaitMs: 2 * HOUR },
    );

    // Spend the hourly allowance of 10 (the minute window paces these).
    for (let i = 0; i < 10; i++) await limiter.acquire();
    const sleptBefore = clock.slept.length;

    await limiter.acquire();

    // The 11th is blocked by the HOUR window, so it sleeps far longer than a minute.
    const lastSleep = clock.slept[clock.slept.length - 1];
    expect(clock.slept.length).toBe(sleptBefore + 1);
    expect(lastSleep).toBeGreaterThan(MIN);
  });

  it('throws RateLimitExceededError instead of blocking when the wait exceeds maxWaitMs', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter([{ limit: 2, windowMs: HOUR, label: 'hour' }], {
      ...clock,
      maxWaitMs: 30_000,
    });

    await limiter.acquire();
    await limiter.acquire();

    await expect(limiter.acquire()).rejects.toBeInstanceOf(RateLimitExceededError);
  });

  it('reports which window blocked and how long to wait', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter([{ limit: 1, windowMs: HOUR, label: 'hour' }], {
      ...clock,
      maxWaitMs: 0,
    });

    await limiter.acquire();
    const err = await limiter.acquire().catch((e) => e);

    expect(err).toBeInstanceOf(RateLimitExceededError);
    expect(err.windowLabel).toBe('hour');
    expect(err.retryAfterMs).toBe(HOUR);
  });

  it('serializes concurrent acquires so they do not all claim the same slot', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter([{ limit: 2, windowMs: MIN, label: 'minute' }], clock);

    await Promise.all([limiter.acquire(), limiter.acquire(), limiter.acquire()]);

    // Only 2 fit in the window, so exactly one of the three had to wait.
    expect(clock.slept).toEqual([MIN]);
  });
});

describe('withRetry', () => {
  it('retries a retryable failure once and returns the success', async () => {
    let attempts = 0;
    const result = await withRetry(
      async () => {
        attempts++;
        if (attempts === 1) throw new Error('network blip');
        return 'ok';
      },
      { isRetryable: () => true, sleep: async () => {} },
    );

    expect(result).toBe('ok');
    expect(attempts).toBe(2);
  });

  it('does not retry an error the caller marks non-retryable', async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts++;
          throw new Error('unauthorized');
        },
        { isRetryable: () => false, sleep: async () => {} },
      ),
    ).rejects.toThrow('unauthorized');

    expect(attempts).toBe(1);
  });

  it('rethrows the last error once retries are exhausted', async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts++;
          throw new Error(`fail ${attempts}`);
        },
        { retries: 1, isRetryable: () => true, sleep: async () => {} },
      ),
    ).rejects.toThrow('fail 2');

    expect(attempts).toBe(2);
  });

  it('waits the delay the caller derives from the error before retrying', async () => {
    const slept: number[] = [];
    await withRetry(
      async () => {
        if (slept.length === 0) throw new Error('429');
        return 'ok';
      },
      {
        isRetryable: () => true,
        delayMs: () => 1234,
        sleep: async (ms) => {
          slept.push(ms);
        },
      },
    );

    expect(slept).toEqual([1234]);
  });
});

describe('createCallBudget', () => {
  it('charges the cost of each call, not just one per call', async () => {
    const overBudget = createCallBudget(5);
    const key = { signal: new AbortController().signal };

    expect(overBudget(key, 4)).toBe(false); // 4 spent
    expect(overBudget(key, 1)).toBe(false); // 5 spent — exactly at the limit
    expect(overBudget(key, 1)).toBe(true); // 6 spent — over
  });

  it('defaults to a cost of 1 so existing single-request callers are unchanged', async () => {
    const overBudget = createCallBudget(2);
    const key = { signal: new AbortController().signal };

    expect(overBudget(key)).toBe(false);
    expect(overBudget(key)).toBe(false);
    expect(overBudget(key)).toBe(true);
  });
});

describe('anySignal', () => {
  it('aborts as soon as any input signal aborts', async () => {
    const a = new AbortController();
    const b = new AbortController();
    const combined = anySignal([a.signal, b.signal]);

    expect(combined.aborted).toBe(false);
    b.abort(new Error('second one fired'));
    expect(combined.aborted).toBe(true);
  });

  it('is already aborted when an input signal was aborted up front', () => {
    const a = new AbortController();
    a.abort(new Error('too late'));

    expect(anySignal([a.signal, new AbortController().signal]).aborted).toBe(true);
  });

  it('still works on a runtime without AbortSignal.any', () => {
    const original = AbortSignal.any;
    // Node 20.0-20.2 predate AbortSignal.any; a TypeError here would break every
    // CourtListener request, so the fallback must carry the same behaviour.
    (AbortSignal as any).any = undefined;
    try {
      const a = new AbortController();
      const combined = anySignal([a.signal, new AbortController().signal]);
      expect(combined.aborted).toBe(false);
      a.abort(new Error('boom'));
      expect(combined.aborted).toBe(true);
    } finally {
      (AbortSignal as any).any = original;
    }
  });
});
