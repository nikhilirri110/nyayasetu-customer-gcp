// Graph algorithms over small matter graphs (hundreds to low thousands of
// nodes). Deterministic: same graph in, same communities and scores out.

export interface WEdge { a: string; b: string; w: number }

/** Adjacency with summed weights (undirected). */
export function adjacency(ids: string[], edges: WEdge[]) {
  const adj = new Map<string, Map<string, number>>();
  for (const id of ids) adj.set(id, new Map());
  for (const e of edges) {
    if (e.a === e.b || !adj.has(e.a) || !adj.has(e.b)) continue;
    adj.get(e.a)!.set(e.b, (adj.get(e.a)!.get(e.b) || 0) + e.w);
    adj.get(e.b)!.set(e.a, (adj.get(e.b)!.get(e.a) || 0) + e.w);
  }
  return adj;
}

/**
 * Louvain community detection (modularity, multi-level). Returns node -> community index,
 * communities numbered by size (0 = largest). Iteration order is sorted for determinism.
 */
export function louvain(ids: string[], edges: WEdge[], resolution = 1): Map<string, number> {
  let adj = adjacency([...ids].sort(), edges);
  // membership of original nodes in current super-nodes
  let member = new Map<string, string>(ids.map((id) => [id, id]));
  for (let level = 0; level < 10; level++) {
    const nodes = [...adj.keys()].sort();
    const m2 = [...adj.values()].reduce((s, nb) => s + [...nb.values()].reduce((a, b) => a + b, 0), 0) || 1;
    const k = new Map(nodes.map((n) => [n, [...adj.get(n)!.values()].reduce((a, b) => a + b, 0)]));
    const comm = new Map(nodes.map((n) => [n, n]));
    const tot = new Map(nodes.map((n) => [n, k.get(n)!]));
    let moved = true;
    let improvedAny = false;
    for (let pass = 0; moved && pass < 30; pass++) {
      moved = false;
      for (const n of nodes) {
        const cur = comm.get(n)!;
        const kn = k.get(n)!;
        const links = new Map<string, number>();
        for (const [nb, w] of adj.get(n)!) if (nb !== n) links.set(comm.get(nb)!, (links.get(comm.get(nb)!) || 0) + w);
        tot.set(cur, tot.get(cur)! - kn);
        let best = cur;
        let bestGain = (links.get(cur) || 0) - resolution * (tot.get(cur)! * kn) / m2;
        for (const [c, w] of [...links].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
          const gain = w - resolution * (tot.get(c)! * kn) / m2;
          if (gain > bestGain + 1e-12) { best = c; bestGain = gain; }
        }
        tot.set(best, tot.get(best)! + kn);
        if (best !== cur) { comm.set(n, best); moved = true; improvedAny = true; }
      }
    }
    member = new Map([...member].map(([orig, sup]) => [orig, comm.get(sup)!]));
    if (!improvedAny) break;
    // aggregate
    const next = new Map<string, Map<string, number>>();
    for (const c of new Set(comm.values())) next.set(c, new Map());
    for (const [n, nb] of adj) {
      const cn = comm.get(n)!;
      for (const [o, w] of nb) {
        const co = comm.get(o)!;
        // Internal weight becomes a self-loop so the super-node keeps its full degree.
        next.get(cn)!.set(co, (next.get(cn)!.get(co) || 0) + w);
      }
    }
    adj = next;
  }
  const sizes = new Map<string, number>();
  for (const c of member.values()) sizes.set(c, (sizes.get(c) || 0) + 1);
  const order = [...sizes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c);
  const idx = new Map(order.map((c, i) => [c, i]));
  return new Map([...member].map(([n, c]) => [n, idx.get(c)!]));
}

/** Brandes betweenness centrality (unweighted), normalised to 0..1. */
export function betweenness(ids: string[], edges: WEdge[]): Map<string, number> {
  const adj = adjacency(ids, edges);
  const cb = new Map(ids.map((id) => [id, 0]));
  for (const s of ids) {
    const stack: string[] = [];
    const pred = new Map<string, string[]>(ids.map((id) => [id, []]));
    const sigma = new Map(ids.map((id) => [id, 0]));
    const dist = new Map(ids.map((id) => [id, -1]));
    sigma.set(s, 1); dist.set(s, 0);
    const q = [s];
    for (let qi = 0; qi < q.length; qi++) {
      const v = q[qi];
      stack.push(v);
      for (const w of adj.get(v)!.keys()) {
        if (dist.get(w)! < 0) { q.push(w); dist.set(w, dist.get(v)! + 1); }
        if (dist.get(w) === dist.get(v)! + 1) { sigma.set(w, sigma.get(w)! + sigma.get(v)!); pred.get(w)!.push(v); }
      }
    }
    const delta = new Map(ids.map((id) => [id, 0]));
    while (stack.length) {
      const w = stack.pop()!;
      for (const v of pred.get(w)!) delta.set(v, delta.get(v)! + (sigma.get(v)! / sigma.get(w)!) * (1 + delta.get(w)!));
      if (w !== s) cb.set(w, cb.get(w)! + delta.get(w)!);
    }
  }
  const max = Math.max(1e-9, ...cb.values());
  return new Map([...cb].map(([k, v]) => [k, Math.round((v / max) * 1000) / 1000]));
}

/** Shortest path (BFS, fewest hops) between two nodes; [] when unconnected. */
export function shortestPath(adj: Map<string, Map<string, number>>, from: string, to: string, avoid: Set<string> = new Set()): string[] {
  if (!adj.has(from) || !adj.has(to)) return [];
  const prev = new Map<string, string>();
  const seen = new Set([from]);
  const q = [from];
  for (let i = 0; i < q.length; i++) {
    const v = q[i];
    if (v === to) break;
    for (const w of [...adj.get(v)!.keys()].sort()) {
      if (seen.has(w) || (avoid.has(w) && w !== to)) continue;
      seen.add(w); prev.set(w, v); q.push(w);
    }
  }
  if (!seen.has(to)) return [];
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  return path;
}
