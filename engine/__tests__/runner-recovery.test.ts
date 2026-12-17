// The runner after a crash or a cancel: interrupted chat answers and
// extractions are swept, a cancelled plan stops its running step, and a
// shutdown puts running steps back in the queue.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePb } from './helpers/fake-pb.js';

let pb: any;
let handler: (ctx: any) => Promise<any> = async () => ({ output: {} });
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/audit.js', () => ({ audit: vi.fn(async () => {}), sha256: () => 'h' }));
vi.mock('../src/policy.js', () => ({ decide: () => ({ rule: 'auto', risk_class: 0 }) }));
vi.mock('../src/planner.js', () => ({ compilePlan: vi.fn() }));
vi.mock('../src/chat.js', () => ({ answerMessage: vi.fn(async () => ({})) }));
vi.mock('../src/graph/build.js', () => ({ buildGraph: vi.fn() }));
vi.mock('../src/capabilities/ingest.js', () => ({ ingestSource: vi.fn() }));
vi.mock('../src/capabilities/index.js', () => ({ HANDLERS: { 'test.slow': (ctx: any) => handler(ctx) } }));
vi.mock('../src/registry.js', () => ({ CAP: {} }));
vi.mock('../src/budget.js', () => ({ assertBudget: vi.fn(), BudgetError: class extends Error {} }));
vi.mock('../src/matter.js', () => ({
  loadMatter: async (id: string) => ({ id, firm: 'f1', lisa_state: 'running' }),
  loadFirm: async () => ({}),
  recomputeHealth: vi.fn(async () => {}),
  setLisa: vi.fn(async () => {}),
  loadIssues: async () => [],
  archivedMatters: async () => new Set(),
}));

import { drain, recoverStuck, tick } from '../src/runner.js';

const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); expect(ok()).toBe(true); };
const step = () => pb.data.plan_steps[0];

beforeEach(() => {
  pb = fakePb({
    plans: [{ id: 'p1', matter: 'm1', status: 'running', cost_usd: 0 }],
    plan_steps: [{ id: 's1', plan: 'p1', key: 'a', seq: 0, title: 'Slow step', capability: 'test.slow', status: 'queued', depends_on: [], attempts: 0 }],
    messages: [
      { id: 'q1', role: 'user', status: 'running' }, { id: 'r1', role: 'lisa', status: 'running', content: '' },
      { id: 'q2', role: 'user', status: 'complete' },
    ],
    sources: [{ id: 'x1', status: 'extracting' }, { id: 'x2', status: 'indexed' }],
  });
});

describe('startup sweep', () => {
  it('fails interrupted chat answers and re-queues interrupted extractions', async () => {
    expect(await recoverStuck()).toEqual({ messages: 2, sources: 1 });
    const byId = Object.fromEntries(pb.data.messages.map((m: any) => [m.id, m]));
    expect(byId.q1.status).toBe('failed');
    expect(byId.r1).toMatchObject({ status: 'failed' });
    expect(byId.r1.content).toMatch(/Please ask again/);
    expect(byId.q2.status).toBe('complete');
    expect(pb.data.sources.map((s: any) => s.status)).toEqual(['queued', 'indexed']);
  });
});

describe('cancel and shutdown', () => {
  it('cancelling the plan aborts the running step and keeps its result out', async () => {
    let aborted = false;
    handler = (ctx) => new Promise((_, reject) => ctx.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }));
    await tick();
    await until(() => step().status === 'running');
    pb.data.plans[0].status = 'cancelled';
    await tick();
    await until(() => step().status === 'cancelled');
    expect(aborted).toBe(true);
    expect(step().attempts).toBe(0);
  });

  it('a step that finishes after its plan was cancelled is not marked completed', async () => {
    let finish!: () => void;
    handler = () => new Promise((r) => { finish = () => r({ output: { done: true } }); });
    await tick();
    await until(() => step().status === 'running');
    pb.data.plans[0].status = 'cancelled';
    finish();
    await until(() => step().status === 'cancelled');
    expect(step().output).toBeUndefined();
  });

  it('shutdown puts a running step back in the queue and takes no new work', async () => {
    handler = (ctx) => new Promise((_, reject) => ctx.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    await tick();
    await until(() => step().status === 'running');
    expect(await drain(20)).toBe(0);
    expect(step()).toMatchObject({ status: 'queued', progress_note: 'Resuming after a restart' });
    await tick();
    expect(step().status).toBe('queued');
  });
});
