// Nyaya Setu: one shared reader asks each court once; every firm's engine
// reads from it over the private network instead of from the courts.
import { afterEach, describe, expect, it } from 'vitest';
import { BlockedError } from '../src/causelist/fetcher.js';
import type { CourtProvider } from '../src/causelist/types.js';
import { remoteProvider } from '../src/causelist/remote.js';
import { startCauselistServer } from '../src/causelist-server.js';

let close: (() => Promise<void>) | null = null;
afterEach(async () => { await close?.(); close = null; });

function fake(calls: { n: number }, blocked = false): CourtProvider {
  return {
    code: 'TSHC', name: 'Telangana High Court', site: 'https://tshc.example',
    listDates: async () => { calls.n++; if (blocked) throw new BlockedError('The court site showed a captcha or a block page'); return ['2026-11-09']; },
    listHalls: async () => { calls.n++; return [{ code: '3', name: 'COURT NO. 3' }]; },
    fetchHall: async (date, hall) => { calls.n++; await new Promise((r) => setTimeout(r, 20)); return { items: [{ court: 'TSHC', date, courtHall: hall.name, itemNo: '1' } as any], sha256: 'a'.repeat(64), fetchedAt: '2026-11-08T12:00:00Z' }; },
  };
}

describe('shared cause-list reader', () => {
  it('asks the court once for the same hall, however many firms ask', async () => {
    const calls = { n: 0 };
    const s = await startCauselistServer(0, { TSHC: fake(calls), APHC: fake({ n: 0 }) } as any);
    close = s.close;
    const p = remoteProvider('TSHC', s.url);
    const hall = { code: '3', name: 'COURT NO. 3' };
    const [a, b] = await Promise.all([p.fetchHall('2026-11-09', hall), p.fetchHall('2026-11-09', hall)]);
    const c = await p.fetchHall('2026-11-09', hall);
    expect(calls.n).toBe(1);
    expect(a.items[0].courtHall).toBe('COURT NO. 3');
    expect(b.sha256).toBe(a.sha256);
    expect(c.fetchedAt).toBe(a.fetchedAt);
    expect(p.site).toBe('https://tshc.example');
  });

  it('passes dates and halls through', async () => {
    const s = await startCauselistServer(0, { TSHC: fake({ n: 0 }), APHC: fake({ n: 0 }) } as any);
    close = s.close;
    const p = remoteProvider('TSHC', s.url);
    expect(await p.listDates()).toEqual(['2026-11-09']);
    expect(await p.listHalls('2026-11-09')).toEqual([{ code: '3', name: 'COURT NO. 3' }]);
  });

  it('reports a court block as a block, so the run is recorded as captcha', async () => {
    const s = await startCauselistServer(0, { TSHC: fake({ n: 0 }, true), APHC: fake({ n: 0 }) } as any);
    close = s.close;
    await expect(remoteProvider('TSHC', s.url).listDates()).rejects.toBeInstanceOf(BlockedError);
  });
});

describe('which reader a firm engine uses', () => {
  it('reads through the shared reader when CAUSELIST_SOURCE_URL is set', async () => {
    const { courtProviders } = await import('../src/workflow/causelist.js');
    const { PROVIDERS } = await import('../src/causelist/index.js');
    expect(courtProviders('')).toBe(PROVIDERS);
    const shared = courtProviders('http://ns-causelist:8797');
    expect(shared.TSHC).not.toBe(PROVIDERS.TSHC);
    expect(shared.APHC.code).toBe('APHC');
  });
});
