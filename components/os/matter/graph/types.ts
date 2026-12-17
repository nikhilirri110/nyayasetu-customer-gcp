// Client view of the matter knowledge graph (engine/src/graph/types.ts is the source of truth).

export type NodeType = 'document' | 'person' | 'organization' | 'place' | 'event' | 'law' | 'asset' | 'claim' | 'issue';
export type Lens = 'network' | 'documents' | 'timeline';

export interface Evidence { source: string; locator: string; quote: string; start: number; end: number; verified: boolean }
export interface GraphNode {
  id: string; type: NodeType; label: string; aliases: string[]; summary: string; date?: string;
  sources: string[]; evidence: Evidence[]; community: number; centrality: number; degree: number; tag?: string; ref?: string;
}
export interface GraphEdge { id: string; source: string; target: string; kind: string; label: string; weight: number; evidence: Evidence[]; docs: string[] }
export interface Community { id: number; label: string; summary: string; size: number }
export interface Insight { id: string; kind: 'contradiction' | 'bridge' | 'gap' | 'pattern' | 'timeline' | 'perspective'; title: string; detail: string; nodes: string[]; edges: string[]; weight: 'high' | 'medium' | 'low' }
export interface MatterGraph {
  version: 1; built_at: string; headline: string; nodes: GraphNode[]; edges: GraphEdge[]; communities: Community[]; insights: Insight[];
  stats: { documents: number; entities: number; relations: number; communities: number; verified_pct: number; by_type: Partial<Record<NodeType, number>> };
}
export interface GraphRecord {
  id: string; matter: string; status: 'idle' | 'queued' | 'building' | 'ready' | 'failed'; progress: number; note: string;
  graph: MatterGraph | null; stats: MatterGraph['stats'] | null; built_at: string; cost_usd: number; error: string; updated: string;
}

// Theme tokens (globals.css --graph-*): one palette for light, one for dark.
export const TYPE_COLOR: Record<NodeType, string> = {
  document: 'var(--graph-document)',
  person: 'var(--graph-person)',
  organization: 'var(--graph-organization)',
  place: 'var(--graph-place)',
  event: 'var(--graph-event)',
  law: 'var(--graph-law)',
  asset: 'var(--graph-asset)',
  claim: 'var(--graph-claim)',
  issue: 'var(--graph-medium)',
};
export const SEVERITY_COLOR: Record<string, string> = { high: 'var(--graph-high)', medium: 'var(--graph-medium)', low: 'var(--graph-low)' };
/** Same order as the canvas palette's tints (palette.ts). */
export const COMMUNITY_TINT = ['person', 'organization', 'place', 'event', 'law', 'claim', 'asset', 'document'].map((k) => `var(--graph-${k})`);

export const TYPE_LABEL: Record<NodeType, string> = {
  document: 'Documents', person: 'People', organization: 'Organizations', place: 'Places', event: 'Events', law: 'Laws', asset: 'Assets', claim: 'Claims & facts', issue: 'Issues',
};
export const TYPE_SINGULAR: Record<NodeType, string> = {
  document: 'Document', person: 'Person', organization: 'Organization', place: 'Place', event: 'Event', law: 'Law', asset: 'Asset', claim: 'Claim or fact', issue: 'Register issue',
};

export function nodeColor(n: { type: NodeType; tag?: string }) {
  return n.type === 'issue' ? SEVERITY_COLOR[n.tag || 'medium'] || TYPE_COLOR.issue : TYPE_COLOR[n.type];
}
