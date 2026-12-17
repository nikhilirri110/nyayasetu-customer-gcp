import { describe, expect, it } from 'vitest';
import { listIn } from '@/lib/os/server';

// M-21: id-list filters are asked 50 ids at a time, never one OR clause per id in one filter.
const fakePb = () => {
  const filters: string[] = [];
  const pb: any = {
    filter: (s: string, p: Record<string, string>) => s.replace(/\{:(\w+)\}/g, (_, k) => `"${p[k]}"`),
    collection: () => ({ getFullList: async (o: any) => { filters.push(o.filter); return (o.filter.match(/= "([^"]+)"/g) || []).map((x: string) => ({ id: x.slice(3, -1) })); } }),
  };
  return { pb, filters };
};

describe('listIn', () => {
  it('splits 120 ids into chunks of 50 and keeps the scope on each', async () => {
    const { pb, filters } = fakePb();
    const ids = Array.from({ length: 120 }, (_, i) => `id${i}`);
    await listIn(pb, 'sources', 'id', ids, { where: 'firm = "f1"' });
    expect(filters).toHaveLength(3);
    expect(filters.every((f) => f.startsWith('(firm = "f1") && ('))).toBe(true);
    expect(filters.map((f) => f.split(' || ').length)).toEqual([50, 50, 20]);
  });

  it('asks nothing for an empty list and drops repeats', async () => {
    const { pb, filters } = fakePb();
    expect(await listIn(pb, 'sources', 'id', [])).toEqual([]);
    await listIn(pb, 'evidence', 'issue', ['a', 'a', 'b']);
    expect(filters).toEqual(['issue = "a" || issue = "b"']);
  });
});
