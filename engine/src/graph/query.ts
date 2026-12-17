// Read-only queries over a built matter graph. Shared by Nyaya Setu's graph tools
// (in-process MCP) and the external MCP server (via /quick/graph).
// Every answer is text for a model plus the verified spans it quoted, so the
// caller can turn quotes into citations.
import { adjacency, shortestPath } from './algo.js';
import type { Evidence, GraphEdge, GraphNode, MatterGraph } from './types.js';

export interface QueryOut { text: string; evidence: Evidence[]; nodes: string[] }

export class GraphIndex {
  readonly byId: Map<string, GraphNode>;
  readonly out: Map<string, GraphEdge[]>;
  readonly adj: Map<string, Map<string, number>>;
  readonly titles: Map<string, string>;
  constructor(readonly g: MatterGraph) {
    this.byId = new Map(g.nodes.map((n) => [n.id, n]));
    this.out = new Map(g.nodes.map((n) => [n.id, [] as GraphEdge[]]));
    for (const e of g.edges) { this.out.get(e.source)?.push(e); this.out.get(e.target)?.push(e); }
    this.adj = adjacency(g.nodes.map((n) => n.id), g.edges.filter((e) => e.kind !== 'shares').map((e) => ({ a: e.source, b: e.target, w: 1 })));
    this.titles = new Map(g.nodes.filter((n) => n.type === 'document').map((n) => [n.ref!, n.label]));
  }

  private name(id: string) { const n = this.byId.get(id); return n ? `${n.label}${n.date && n.type !== 'person' ? ` (${n.date})` : ''} [${n.id}]` : id; }
  private doc(s: string) { return this.titles.get(s) || s; }
  private quote(e: Evidence) { return `"${e.quote.replace(/\s+/g, ' ').slice(0, 260)}" (${this.doc(e.source)} ${e.locator})`; }

  /** Resolve free text or an id to a node. */
  find(ref: string): GraphNode | undefined {
    if (this.byId.has(ref)) return this.byId.get(ref);
    const hits = this.search(ref, undefined, 1);
    return hits[0];
  }

  search(q: string, type?: string, limit = 12): GraphNode[] {
    const t = q.toLowerCase().trim();
    if (!t) return [];
    const words = t.split(/\s+/).filter((w) => w.length > 1);
    const scored = this.g.nodes.filter((n) => !type || n.type === type).map((n) => {
      const hay = [n.label, ...n.aliases].join(' ').toLowerCase();
      let s = 0;
      if (n.label.toLowerCase() === t) s += 10;
      if (hay.includes(t)) s += 5;
      for (const w of words) if (hay.includes(w)) s += 2; else if (n.summary.toLowerCase().includes(w)) s += 0.5;
      return { n, s: s + n.centrality };
    }).filter((x) => x.s > 1);
    return scored.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.n);
  }

  /** Short brief for a prompt: the headline and the key cross-document findings. */
  brief(max = 6): string {
    const g = this.g;
    const order = { high: 0, medium: 1, low: 2 } as const;
    const ins = [...g.insights].sort((a, b) => order[a.weight] - order[b.weight]).slice(0, max);
    return [`KNOWLEDGE GRAPH BRIEF (cross-document findings Nyaya Setu made when it built the matter graph; verify with the graph tools before relying on details)`,
      g.headline && `Headline: ${g.headline}`,
      ...ins.map((i) => `- [${i.kind}] ${i.title}: ${i.detail.replace(/\s+/g, ' ').slice(0, 420)}`)].filter(Boolean).join('\n');
  }

  overview(): QueryOut {
    const g = this.g;
    const bridges = [...g.nodes].filter((n) => n.type !== 'document').sort((a, b) => b.centrality - a.centrality).slice(0, 8);
    const text = [
      `MATTER GRAPH: ${g.stats.documents} documents, ${g.stats.entities} entities, ${g.stats.relations} relations, ${g.stats.communities} clusters. Built ${g.built_at.slice(0, 10)}.`,
      g.headline && `Headline: ${g.headline}`,
      `Clusters:`, ...g.communities.map((c) => `  c${c.id} ${c.label} (${c.size} nodes): ${c.summary}`),
      `Bridges (nodes tying threads together):`, ...bridges.map((n) => `  ${this.name(n.id)} ${n.type}, centrality ${n.centrality}, in ${n.sources.length} document(s)`),
      g.insights.length ? `Nyaya Setu's graph insights:` : '', ...g.insights.map((i) => `  [${i.kind}] ${i.title}: ${i.detail} (nodes: ${i.nodes.join(', ')})`),
      `Node types: ${Object.entries(g.stats.by_type).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    ].filter(Boolean).join('\n');
    return { text, evidence: [], nodes: bridges.map((n) => n.id) };
  }

  node(ref: string): QueryOut {
    const n = this.find(ref);
    if (!n) return { text: `No node matches "${ref}". Try search_graph.`, evidence: [], nodes: [] };
    const rels = (this.out.get(n.id) || []).filter((e) => e.kind !== 'shares').sort((a, b) => b.weight - a.weight).slice(0, 40);
    const ev: Evidence[] = [...n.evidence];
    const lines = rels.map((e) => {
      const other = e.source === n.id ? e.target : e.source;
      const dir = e.source === n.id ? `${e.label} ->` : `<- ${e.label}`;
      if (e.evidence[0]) ev.push(e.evidence[0]);
      return `  ${dir} ${this.name(other)}${e.evidence[0] ? `: ${this.quote(e.evidence[0])}` : ''}`;
    });
    const text = [
      `${n.label} [${n.id}] (${n.type}${n.tag ? `, ${n.tag}` : ''})${n.date ? ` dated ${n.date}` : ''}`,
      n.aliases.length ? `Also called: ${n.aliases.join('; ')}` : '',
      n.summary && `Summary: ${n.summary}`,
      `Cluster: ${this.g.communities.find((c) => c.id === n.community)?.label || n.community}. Centrality ${n.centrality}.`,
      `Appears in: ${n.sources.map((s) => this.doc(s)).join('; ') || 'none'}`,
      n.evidence.length ? `Quotes:\n${n.evidence.map((e) => `  ${this.quote(e)}`).join('\n')}` : '',
      `Connections (${rels.length}):`, ...lines,
    ].filter(Boolean).join('\n');
    return { text, evidence: ev, nodes: [n.id, ...rels.map((e) => (e.source === n.id ? e.target : e.source))] };
  }

  neighbors(ref: string, depth = 2, limit = 40): QueryOut {
    const n = this.find(ref);
    if (!n) return { text: `No node matches "${ref}".`, evidence: [], nodes: [] };
    const seen = new Map<string, number>([[n.id, 0]]);
    let frontier = [n.id];
    for (let d = 1; d <= Math.min(3, depth); d++) {
      const next: string[] = [];
      for (const v of frontier) for (const w of this.adj.get(v)?.keys() || []) if (!seen.has(w)) { seen.set(w, d); next.push(w); }
      frontier = next;
    }
    const ring = [...seen].filter(([id]) => id !== n.id).sort((a, b) => a[1] - b[1] || (this.byId.get(b[0])!.centrality - this.byId.get(a[0])!.centrality)).slice(0, limit);
    const text = [`Around ${this.name(n.id)} within ${depth} step(s): ${ring.length} nodes`,
      ...ring.map(([id, d]) => { const m = this.byId.get(id)!; return `  ${d} step${d > 1 ? 's' : ''}: ${this.name(id)} (${m.type}) ${m.summary.slice(0, 120)}`; })].join('\n');
    return { text, evidence: [], nodes: [n.id, ...ring.map(([id]) => id)] };
  }

  path(fromRef: string, toRef: string): QueryOut {
    const a = this.find(fromRef), b = this.find(toRef);
    if (!a || !b) return { text: `Could not find ${!a ? fromRef : toRef} in the graph.`, evidence: [], nodes: [] };
    // Prefer paths through entities and relations, not through a single document hub.
    let p = shortestPath(this.adj, a.id, b.id, new Set(this.g.nodes.filter((n) => n.type === 'document').map((n) => n.id)));
    if (!p.length) p = shortestPath(this.adj, a.id, b.id);
    if (!p.length) return { text: `${a.label} and ${b.label} are not connected in the record.`, evidence: [], nodes: [a.id, b.id] };
    const ev: Evidence[] = [];
    const steps: string[] = [];
    for (let i = 0; i < p.length - 1; i++) {
      const e = (this.out.get(p[i]) || []).filter((x) => x.kind !== 'shares' && (x.target === p[i + 1] || x.source === p[i + 1])).sort((x, y) => y.evidence.length - x.evidence.length)[0];
      if (e?.evidence[0]) ev.push(e.evidence[0]);
      steps.push(`  ${this.name(p[i])} ${e ? (e.source === p[i] ? `-[${e.label}]->` : `<-[${e.label}]-`) : '--'} ${this.name(p[i + 1])}${e?.evidence[0] ? `: ${this.quote(e.evidence[0])}` : ''}`);
    }
    return { text: `Path from ${a.label} to ${b.label} (${p.length - 1} step(s)):\n${steps.join('\n')}`, evidence: ev, nodes: p };
  }

  timeline(): QueryOut {
    const dated = this.g.nodes.filter((n) => n.date).sort((a, b) => (a.date! < b.date! ? -1 : 1));
    const ev = dated.map((n) => n.evidence[0]).filter(Boolean) as Evidence[];
    return {
      text: dated.length ? `Timeline (${dated.length} dated nodes):\n${dated.map((n) => `  ${n.date} ${this.name(n.id)} (${n.type})${n.evidence[0] ? `: ${this.quote(n.evidence[0])}` : ''}`).join('\n')}` : 'No dated events in the graph.',
      evidence: ev, nodes: dated.map((n) => n.id),
    };
  }

  documentLinks(ref: string): QueryOut {
    const n = this.find(ref);
    if (!n || n.type !== 'document') return { text: `"${ref}" is not a document in the graph.`, evidence: [], nodes: [] };
    const links = (this.out.get(n.id) || []).filter((e) => e.kind === 'shares' || e.kind === 'refers_to').map((e) => ({ e, other: e.source === n.id ? e.target : e.source })).sort((a, b) => b.e.weight - a.e.weight);
    return {
      text: links.length ? `${n.label} connects to ${links.length} document(s):\n${links.map(({ e, other }) => `  ${this.name(other)}: ${e.label}`).join('\n')}` : `${n.label} shares nothing with the other documents.`,
      evidence: links.flatMap(({ e }) => e.evidence.slice(0, 1)), nodes: [n.id, ...links.map((l) => l.other)],
    };
  }
}
