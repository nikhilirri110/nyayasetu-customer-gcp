// Deadlines for a running plan step. A step that reports no progress for
// `idleMs`, or runs past `maxMs`, is aborted and fails; cancelling or pausing
// its plan aborts it too. The heartbeat asks alive(), so a hung step stops
// looking alive instead of being kept "running" forever.
export class StepTimeout extends Error {}
export class StepStopped extends Error {
  constructor(readonly reason: 'cancelled' | 'paused' | 'shutdown') { super(`Step stopped: plan ${reason}`); }
}

export interface StepGuard {
  signal: AbortSignal;
  touch(): void;
  alive(): boolean;
  stop(err: Error): void;
  race<T>(p: Promise<T>): Promise<T>;
  done(): void;
}

export function guardStep(idleMs: number, maxMs: number, now = () => Date.now()): StepGuard {
  const controller = new AbortController();
  const started = now();
  let last = started;
  let ended = false;
  let fail: (e: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { fail = reject; });
  stopped.catch(() => {});
  const stop = (err: Error) => {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    fail(err);
    controller.abort(err);
  };
  const check = () => {
    const t = now();
    if (t - started >= maxMs) stop(new StepTimeout(`Stopped after ${Math.round(maxMs / 60_000)} minutes: the step ran past its time limit`));
    else if (t - last >= idleMs) stop(new StepTimeout(`Stopped: no progress for ${Math.round(idleMs / 60_000)} minutes`));
  };
  const timer = setInterval(check, Math.max(1000, Math.min(15_000, Math.floor(idleMs / 4))));
  timer.unref?.();
  return {
    signal: controller.signal,
    touch: () => { last = now(); },
    alive: () => !ended && now() - last < idleMs,
    stop,
    race: <T>(p: Promise<T>) => Promise.race([p, stopped]),
    done: () => { ended = true; clearInterval(timer); },
  };
}
