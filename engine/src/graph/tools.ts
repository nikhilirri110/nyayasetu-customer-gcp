// Nyaya Setu's graph tools: an in-process MCP server bound to ONE matter's graph.
// Read-only. Every quote a tool returns gets a key [G1], [G2]... that Nyaya Setu may
// cite; the caller turns cited keys into verified citations.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { db } from '../pb.js';
import { GraphIndex, type QueryOut } from './query.js';
import type { Evidence, MatterGraph } from './types.js';

export const GRAPH_SERVER = 'matter_graph';

export interface GraphSession {
  server: ReturnType<typeof createSdkMcpServer>;
  allowedTools: string[];
  /** Quotes handed to Nyaya Setu, by key. */
  evidence: Map<string, Evidence>;
  /** Tool calls in order, for the "Nyaya Setu explored the graph" trail. */
  trail: { tool: string; label: string; nodes: string[] }[];
  index: GraphIndex;
}

export async function loadGraph(matterId: string): Promise<MatterGraph | null> {
  const pb = await db();
  const rec = await pb.collection('matter_graphs').getFirstListItem<any>(pb.filter('matter = {:m} && status = "ready"', { m: matterId }), { fields: 'graph' }).catch(() => null);
  const g = rec?.graph as MatterGraph | undefined;
  return g?.nodes?.length ? g : null;
}

export function graphSession(graph: MatterGraph): GraphSession {
  const index = new GraphIndex(graph);
  const evidence = new Map<string, Evidence>();
  const trail: GraphSession['trail'] = [];
  const reply = (name: string, label: string, out: QueryOut) => {
    const prev = trail[trail.length - 1];
    if (!prev || prev.label !== label) trail.push({ tool: name, label, nodes: out.nodes.slice(0, 30) });
    let text = out.text;
    const keyed: string[] = [];
    for (const e of out.evidence) {
      const existing = [...evidence].find(([, v]) => v.source === e.source && v.start === e.start);
      const key = existing?.[0] || `G${evidence.size + 1}`;
      if (!existing) evidence.set(key, e);
      keyed.push(`[${key}] "${e.quote.replace(/\s+/g, ' ').slice(0, 260)}" (${index.titles.get(e.source) || e.source} ${e.locator})`);
    }
    if (keyed.length) text += `\n\nCitable quotes (cite as [Gn]):\n${keyed.join('\n')}`;
    return { content: [{ type: 'text' as const, text }] };
  };
  const ro = { readOnlyHint: true };
  const server = createSdkMcpServer({
    name: GRAPH_SERVER, version: '1.0.0',
    instructions: 'The knowledge graph of this matter: documents, the people, organisations, places, events, laws, assets and claims they name, and verified relations between them. Use it to see how documents connect, trace a chain between two things, build a timeline, or check for contradictions across documents.',
    tools: [
      tool('graph_overview', 'Clusters, bridge nodes and Nyaya Setu\'s cross-document insights (contradictions, gaps, bridges). Start here for broad or strategic questions.', {},
        async () => reply('graph_overview', 'Read the graph overview', index.overview()), { annotations: ro }),
      tool('search_graph', 'Find nodes by name, alias or description.', { query: z.string(), type: z.enum(['document', 'person', 'organization', 'place', 'event', 'law', 'asset', 'claim', 'issue']).optional() },
        async ({ query, type }) => {
          const hits = index.search(query, type);
          return reply('search_graph', `Searched for "${query}"`, { text: hits.length ? hits.map((n) => `${n.id} | ${n.type} | ${n.label} | in ${n.sources.length} doc(s) | ${n.summary.slice(0, 140)}`).join('\n') : `Nothing matches "${query}".`, evidence: [], nodes: hits.map((n) => n.id) });
        }, { annotations: ro }),
      tool('get_node', 'Everything about one node: summary, documents it appears in, verified quotes, and every connection with its evidence. Accepts an id or a name.', { node: z.string() },
        async ({ node }) => { const out = index.node(node); return reply('get_node', `Opened ${index.find(node)?.label || node}`, out); }, { annotations: ro }),
      tool('explore_neighbors', 'Nodes within 1 to 3 steps of a node: what surrounds a person, event or law.', { node: z.string(), depth: z.number().int().min(1).max(3).optional() },
        async ({ node, depth }) => reply('explore_neighbors', `Explored around ${index.find(node)?.label || node}`, index.neighbors(node, depth ?? 2)), { annotations: ro }),
      tool('find_path', 'The chain of relations connecting two nodes, with the quote behind each link. Use to test whether and how two things are connected.', { from: z.string(), to: z.string() },
        async ({ from, to }) => reply('find_path', `Traced ${index.find(from)?.label || from} to ${index.find(to)?.label || to}`, index.path(from, to)), { annotations: ro }),
      tool('timeline', 'Every dated node in order, with quotes. Use for sequence, delay and limitation questions.', {},
        async () => reply('timeline', 'Read the timeline', index.timeline()), { annotations: ro }),
      tool('document_links', 'Which other documents a document connects to, and through what.', { document: z.string() },
        async ({ document }) => reply('document_links', `Linked documents from ${index.find(document)?.label || document}`, index.documentLinks(document)), { annotations: ro }),
    ],
  });
  const names = ['graph_overview', 'search_graph', 'get_node', 'explore_neighbors', 'find_path', 'timeline', 'document_links'];
  return { server, allowedTools: names.map((n) => `mcp__${GRAPH_SERVER}__${n}`), evidence, trail, index };
}
