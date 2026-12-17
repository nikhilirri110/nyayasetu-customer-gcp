import { describe, expect, it } from 'vitest';
import { adjacency, betweenness, louvain, shortestPath } from '../src/graph/algo.js';
import { GraphIndex } from '../src/graph/query.js';
import type { MatterGraph } from '../src/graph/types.js';

// Two tight triangles joined by one bridge edge (c-d).
const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const edges = [
  { a: 'a', b: 'b', w: 1 }, { a: 'b', b: 'c', w: 1 }, { a: 'a', b: 'c', w: 1 },
  { a: 'd', b: 'e', w: 1 }, { a: 'e', b: 'f', w: 1 }, { a: 'd', b: 'f', w: 1 },
  { a: 'c', b: 'd', w: 1 },
];

describe('graph algorithms', () => {
  it('louvain separates the two triangles', () => {
    const c = louvain(ids, edges);
    expect(c.get('a')).toBe(c.get('b'));
    expect(c.get('b')).toBe(c.get('c'));
    expect(c.get('d')).toBe(c.get('f'));
    expect(c.get('a')).not.toBe(c.get('d'));
  });

  it('louvain is deterministic', () => {
    const sorted = (m: Map<string, number>) => [...m].sort((x, y) => (x[0] < y[0] ? -1 : 1));
    expect(sorted(louvain(ids, edges))).toEqual(sorted(louvain([...ids].reverse(), [...edges].reverse())));
  });

  it('betweenness peaks on the bridge', () => {
    const bc = betweenness(ids, edges);
    expect(bc.get('c')).toBe(1);
    expect(bc.get('d')).toBe(1);
    expect(bc.get('a')).toBe(0);
  });

  it('shortestPath crosses the bridge and honours avoid', () => {
    const adj = adjacency(ids, edges);
    expect(shortestPath(adj, 'a', 'f')).toEqual(['a', 'c', 'd', 'f']);
    expect(shortestPath(adj, 'a', 'f', new Set(['c']))).toEqual([]);
  });
});

describe('GraphIndex', () => {
  const ev = (source: string, quote: string) => ({ source, locator: '¶1', quote, start: 0, end: quote.length, verified: true });
  const g: MatterGraph = {
    version: 1, built_at: '2026-09-30T00:00:00Z', headline: 'Test matter',
    nodes: [
      { id: 'd:s1', type: 'document', label: 'Crash Report', aliases: [], summary: '', sources: ['s1'], evidence: [], community: 0, centrality: 0.5, degree: 2, ref: 's1' },
      { id: 'e:person:coleman', type: 'person', label: 'Travis Coleman', aliases: ['the other driver'], summary: 'Truck driver', sources: ['s1'], evidence: [ev('s1', 'Driver: Travis Coleman')], community: 0, centrality: 0.8, degree: 2 },
      { id: 'e:event:crash', type: 'event', label: 'June 14 collision', aliases: [], summary: '', date: '2026-06-14', sources: ['s1'], evidence: [], community: 0, centrality: 0.2, degree: 1 },
    ],
    edges: [
      { id: 'm1', source: 'd:s1', target: 'e:person:coleman', kind: 'mentions', label: 'mentions', weight: 1, evidence: [], docs: ['s1'] },
      { id: 'r1', source: 'e:person:coleman', target: 'e:event:crash', kind: 'involves', label: 'was driver in', weight: 2, evidence: [ev('s1', 'Unit 2 struck the driver side of Unit 1')], docs: ['s1'] },
    ],
    communities: [{ id: 0, label: 'Crash', summary: '', size: 3 }],
    insights: [{ id: 'x1', kind: 'contradiction', title: 'Signal state disputed', detail: 'Two records disagree.', nodes: ['e:event:crash'], edges: [], weight: 'high' }],
    stats: { documents: 1, entities: 2, relations: 1, communities: 1, verified_pct: 100, by_type: { document: 1, person: 1, event: 1 } },
  };
  const ix = new GraphIndex(g);

  it('finds nodes by alias', () => {
    expect(ix.find('the other driver')?.id).toBe('e:person:coleman');
  });

  it('node detail carries quotes and dated neighbours', () => {
    const out = ix.node('Travis Coleman');
    expect(out.text).toContain('was driver in');
    expect(out.text).toContain('(2026-06-14)');
    expect(out.evidence.length).toBe(2);
  });

  it('path prefers entity links and reports each step', () => {
    const out = ix.path('Crash Report', 'June 14 collision');
    expect(out.nodes).toEqual(['d:s1', 'e:person:coleman', 'e:event:crash']);
  });

  it('brief lists the key insights', () => {
    expect(ix.brief()).toContain('Signal state disputed');
  });
});
