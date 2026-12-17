// Matter knowledge graph: the shapes stored in matter_graphs.graph and read by
// the Graph tab, Nyaya Setu's graph tools and the external MCP server.

export const NODE_TYPES = ['document', 'person', 'organization', 'place', 'event', 'law', 'asset', 'claim', 'issue'] as const;
export type NodeType = (typeof NODE_TYPES)[number];
export const ENTITY_TYPES = ['person', 'organization', 'place', 'event', 'law', 'asset', 'claim'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const EDGE_KINDS = ['mentions', 'involves', 'acted', 'located_at', 'governed_by', 'supports', 'contradicts', 'refers_to', 'owns', 'raised_in', 'shares', 'related'] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/** A verified span in a source: the words exist character-for-character (or normalised) in the stored text. */
export interface Evidence {
  source: string;
  locator: string;
  quote: string;
  start: number;
  end: number;
  verified: boolean;
}

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  aliases: string[];
  summary: string;
  /** ISO date (YYYY-MM-DD) when the node is anchored in time: events, dated documents. */
  date?: string;
  /** Documents that mention this node (document ids). A document node lists itself. */
  sources: string[];
  evidence: Evidence[];
  community: number;
  /** 0..1, betweenness: how much this node bridges otherwise separate parts of the matter. */
  centrality: number;
  degree: number;
  /** document: doc_type; issue: severity; entity: role hint */
  tag?: string;
  ref?: string;              // source id for documents, issue id for issues
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  label: string;
  weight: number;
  evidence: Evidence[];
  /** Documents that state this relation. */
  docs: string[];
}

export interface Community { id: number; label: string; summary: string; size: number }

export const INSIGHT_KINDS = ['contradiction', 'bridge', 'gap', 'pattern', 'timeline', 'perspective'] as const;
export type InsightKind = (typeof INSIGHT_KINDS)[number];
export interface Insight {
  id: string;
  kind: InsightKind;
  title: string;
  detail: string;
  nodes: string[];
  edges: string[];
  weight: 'high' | 'medium' | 'low';
}

export interface MatterGraph {
  version: 1;
  built_at: string;
  headline: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  communities: Community[];
  insights: Insight[];
  stats: GraphStats;
}

export interface GraphStats {
  documents: number;
  entities: number;
  relations: number;
  communities: number;
  verified_pct: number;
  by_type: Partial<Record<NodeType, number>>;
}

/** What one document yielded (cached by content hash). */
export interface Extraction {
  hash: string;
  entities: { key: string; name: string; type: EntityType; aliases: string[]; description: string; date: string; evidence: Evidence[] }[];
  relations: { from: string; to: string; kind: EdgeKind; label: string; evidence: Evidence[] }[];
  references: { doc: string; label: string; evidence: Evidence[] }[];
  doc_date: string;
  cost: number;
}
