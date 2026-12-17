// POST /kick runs the job pass beside the workflow tick. With PocketBase
// latency, two overlapping passes used to both read the job as unclaimed and
// both run it. A job runs exactly once however the two overlap.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const LATENCY = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let jobs: any[] = [];
let claimFailsFor = new Set<string>();
const pb = {
  collection: (name: string) => ({
    getFullList: async () => {
      await sleep(LATENCY);
      return name === 'lisa_jobs' ? jobs.filter((j) => j.status === 'queued').map((j) => ({ ...j })) : [];
    },
    getOne: async (id: string) => {
      await sleep(LATENCY);
      if (claimFailsFor.has(id)) throw new Error('boom');
      const r = jobs.find((j) => j.id === id);
      if (!r) throw new Error('not found');
      return { ...r };
    },
    update: async (id: string, patch: Record<string, unknown>) => {
      await sleep(LATENCY);
      Object.assign(jobs.find((j) => j.id === id), patch);
    },
  }),
};
const ran: string[] = [];
const releases: (() => void)[] = [];
const release = () => { releases.splice(0).forEach((r) => r()); };
vi.mock('../src/pb.js', () => ({ db: async () => pb }));
vi.mock('../src/workflow/jobs.js', () => ({
  runJob: vi.fn(async (j: any) => { ran.push(j.id); await new Promise<void>((r) => { releases.push(r); }); }),
}));
vi.mock('../src/workflow/connector.js', () => ({ connectorsConfigured: () => false }));
vi.mock('../src/workflow/sync.js', () => ({ CAL_EVERY_MS: 1, MAIL_EVERY_MS: 1, syncCalendarFor: vi.fn(), syncMail: vi.fn() }));
vi.mock('../src/workflow/brief.js', () => ({ writeBrief: vi.fn() }));
vi.mock('../src/workflow/reminders.js', () => ({ sendReminders: vi.fn(async () => 0) }));
vi.mock('../src/workflow/push-dispatch.js', () => ({ dispatchPush: vi.fn(async () => 0) }));
vi.mock('../src/workflow/flags.js', () => ({ firmRecord: async () => ({}), firmLive: () => true, flagOn: () => true }));
vi.mock('../src/workflow/exit.js', () => ({ engineDeps: vi.fn(), expireExports: vi.fn(async () => 0), purgeDue: vi.fn(async () => ({})), runExport: vi.fn() }));
vi.mock('../src/workflow/causelist.js', () => ({ dueCauselist: vi.fn(() => []) }));
vi.mock('../src/conversation.js', () => ({ sweepStuckConversations: vi.fn(async () => 0) }));

import { kickJobs, workflowTick } from '../src/workflow/scheduler.js';

beforeEach(() => {
  ran.length = 0;
  claimFailsFor = new Set();
  jobs = [{ id: 'job1', status: 'queued', attempts: 0, lease_until: '', created: '1' }];
});

describe('job claiming', () => {
  it('runs a job once when /kick and the tick overlap', async () => {
    await Promise.all([kickJobs(), workflowTick(), kickJobs()]);
    await sleep(30);
    expect(ran).toEqual(['job1']);
    release();
  });

  it('a pass requested while one runs looks again, so a job queued meanwhile is not missed', async () => {
    const first = kickJobs();
    await sleep(2);
    jobs.push({ id: 'job2', status: 'queued', attempts: 0, lease_until: '', created: '2' });
    const second = kickJobs();
    await Promise.all([first, second]);
    await sleep(30);
    expect(ran.sort()).toEqual(['job1', 'job2']);
    release();
  });

  it('a claim that fails frees the job for the next pass', async () => {
    claimFailsFor.add('job1');
    await kickJobs();
    expect(ran).toEqual([]);
    claimFailsFor.clear();
    await kickJobs();
    await sleep(30);
    expect(ran).toEqual(['job1']);
    release();
  });
});
