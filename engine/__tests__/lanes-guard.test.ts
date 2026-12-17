// Model lanes (chat never waits behind bulk review; one firm cannot hold every
// slot) and step deadlines (a hung step is aborted; its heartbeat stops).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FairLane, laneFor, llmScope, makeLanes } from '../src/lanes.js';
import { guardStep, StepStopped, StepTimeout } from '../src/step-guard.js';

const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
const tickOver = () => new Promise((r) => setTimeout(r, 0));

describe('model lanes', () => {
  it('sends chat, voice and quick answers to the interactive lane', () => {
    expect(laneFor('chat.answer')).toBe('interactive');
    expect(laneFor('quick.ask')).toBe('interactive');
    expect(laneFor('intake.prefill')).toBe('interactive');
    expect(laneFor('diligence.review:abc')).toBe('bulk');
    expect(laneFor('reader.pdf:x')).toBe('bulk');
    expect(laneFor('reader.pdf:x', 'interactive')).toBe('interactive');
  });

  it('chat runs while bulk work fills its own lane', async () => {
    const run = makeLanes(2, 2, 2);
    const hold = gate();
    const bulk = Array.from({ length: 6 }, () => llmScope.run({ firm: 'big', lane: 'bulk' }, () => run('diligence.review', () => hold.p)));
    let answered = false;
    await run('chat.answer', async () => { answered = true; });
    expect(answered).toBe(true);
    hold.open();
    await Promise.all(bulk);
  });

  it('one firm cannot take every slot, and the least busy firm goes next', async () => {
    const lane = new FairLane(4, 3);
    const hold = gate();
    const started: string[] = [];
    const job = (firm: string) => lane.run(firm, async () => { started.push(firm); await hold.p; });
    const all = [...Array.from({ length: 10 }, () => job('A')), job('B'), job('C')];
    await tickOver();
    expect(lane.running).toBe(4);
    expect(started.filter((f) => f === 'A')).toHaveLength(3);
    expect(started).toContain('B');
    hold.open();
    await Promise.all(all);
    expect(started).toHaveLength(12);
    expect(started.slice(0, 5)).toContain('C');
    expect(lane.running).toBe(0);
  });
});

describe('step deadlines', () => {
  afterEach(() => vi.useRealTimers());

  it('aborts a step with no progress and stops looking alive', async () => {
    vi.useFakeTimers();
    const g = guardStep(60_000, 3600_000);
    const hung = g.race(new Promise(() => {}));
    const failed = expect(hung).rejects.toBeInstanceOf(StepTimeout);
    expect(g.alive()).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    g.touch();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(g.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(g.signal.aborted).toBe(true);
    expect(g.alive()).toBe(false);
    await failed;
  });

  it('aborts a step that runs past its time limit even while it reports progress', async () => {
    vi.useFakeTimers();
    const g = guardStep(60_000, 120_000);
    const p = expect(g.race(new Promise(() => {}))).rejects.toThrow(/time limit/);
    for (let i = 0; i < 10; i++) { g.touch(); await vi.advanceTimersByTimeAsync(15_000); }
    await p;
  });

  it('stops a step when its plan is cancelled', async () => {
    const g = guardStep(60_000, 3600_000);
    const p = g.race(new Promise(() => {}));
    g.stop(new StepStopped('cancelled'));
    await expect(p).rejects.toMatchObject({ reason: 'cancelled' });
    expect(g.signal.aborted).toBe(true);
  });

  it('lets a finished step through', async () => {
    const g = guardStep(60_000, 3600_000);
    await expect(g.race(Promise.resolve(7))).resolves.toBe(7);
    g.done();
    expect(g.signal.aborted).toBe(false);
  });
});
