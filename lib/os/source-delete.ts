// Deleting a document: the record listed is the latest version, so the
// earlier versions it supersedes go with it. Pure, for the route and tests.

/** `id` then each earlier version it supersedes, newest first (cycle safe, same matter only). */
export function versionChain(all: { id: string; supersedes?: string }[], id: string): string[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  const out: string[] = [];
  for (let s = byId.get(id); s && !out.includes(s.id) && out.length < 50; s = s.supersedes ? byId.get(s.supersedes) : undefined) out.push(s.id);
  return out;
}

/** Document nodes in a built graph whose document no longer exists. */
export function removedGraphDocs(nodes: { type: string; ref?: string }[], sourceIds: Set<string>): number {
  return nodes.filter((n) => n.type === 'document' && n.ref && !sourceIds.has(n.ref)).length;
}
