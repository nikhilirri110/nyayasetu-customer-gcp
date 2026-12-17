// Build a matter's knowledge graph.
//  1. Read: each document yields entities and relations, every one tied to a
//     quote that the citation service resolves to an exact span (cached by
//     content hash, so a rebuild only reads what changed).
//  2. Merge: the same person or statute named differently across documents
//     becomes one node (deterministic key first, then a model pass for aliases).
//  3. Structure: communities (Louvain) and bridges (betweenness), computed.
//  4. Read the whole: Nyaya Setu names the communities and reports contradictions,
//     gaps, bridges and other perspectives, pointing only at nodes that exist.
import { graphEnabled, GRAPH_OFF } from './policy.js';
import { z } from 'zod';
import { db } from '../pb.js';
import { llm, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { audit, sha256 } from '../audit.js';
import { renderForModel } from '../extract.js';
import { resolveQuote } from '../evidence.js';
import { loadMatter, loadSources, loadText, loadIssues, type Matter, type Source } from '../matter.js';
import { dealBrief } from '../capabilities/review.js';
import { assertBudget } from '../budget.js';
import { louvain, betweenness, type WEdge } from './algo.js';
import {
  ENTITY_TYPES, EDGE_KINDS, INSIGHT_KINDS,
  type Evidence, type Extraction, type GraphEdge, type GraphNode, type MatterGraph, type NodeType, type EdgeKind, type Insight,
} from './types.js';

const DOC_CHARS = 60_000;
const RELATION_KINDS = EDGE_KINDS.filter((k) => !['mentions', 'raised_in', 'shares'].includes(k)) as [EdgeKind, ...EdgeKind[]];

const ExtractSchema = z.object({
  document_date: z.string().describe('The date the document was made or issued, YYYY-MM-DD, or ""'),
  entities: z.array(z.object({
    key: z.string().describe('Short key, e1, e2, ...'),
    name: z.string().describe('Canonical name as a lawyer would write it, e.g. "Hemanth Kumar Tatituri", "O.C.G.A. § 40-6-181", "Port Wentworth Municipal Court"'),
    type: z.enum(ENTITY_TYPES).describe('person | organization (companies, courts, agencies) | place | event (a dated occurrence: stop, hearing, filing, payment, accident) | law (statute, rule, regulation, case, contract clause) | asset (vehicle, property, account, sum of money) | claim (an allegation, finding, obligation or key fact in dispute)'),
    aliases: z.array(z.string()).max(5).describe('Other names used for it in this document'),
    description: z.string().describe('One sentence: who or what this is in this matter'),
    date: z.string().describe('YYYY-MM-DD for events and dated claims, else ""'),
    quote: z.string().describe('Exact words copied from the document that name or describe it (8 to 200 characters)'),
  })).max(60),
  relations: z.array(z.object({
    from: z.string(), to: z.string(),
    kind: z.enum(RELATION_KINDS).describe('involves (party to) | acted (did, issued, filed, signed) | located_at | governed_by (event or claim under a law) | supports | contradicts | refers_to | owns | related'),
    label: z.string().describe('Short verb phrase read from→to, e.g. "cited", "issued citation to", "occurred at", "charged under"'),
    quote: z.string().describe('Exact words from the document that state this relation'),
  })).max(90),
  references: z.array(z.object({
    document: z.number().describe('Number of the other matter document this one refers to or responds to (from OTHER DOCUMENTS)'),
    label: z.string().describe('e.g. "responds to", "attaches", "same incident as"'),
    quote: z.string(),
  })).max(12),
});

const MergeSchema = z.object({
  groups: z.array(z.object({
    ids: z.array(z.string()).min(2).describe('Node ids that are the same real-world person, organisation, place, law, asset, event or claim'),
    name: z.string().describe('The best canonical name for the merged node'),
  })),
});

const InsightSchema = z.object({
  headline: z.string().describe('One sentence: what the graph shows about this matter as a whole'),
  communities: z.array(z.object({ id: z.number(), label: z.string().describe('2 to 4 words'), summary: z.string().describe('One sentence') })),
  insights: z.array(z.object({
    kind: z.enum(INSIGHT_KINDS).describe('contradiction: two documents or facts that cannot both be right | bridge: a node that ties otherwise separate threads together | gap: something the record should contain but does not | pattern: a recurring link worth noticing | timeline: a sequencing point (order, delay, limitation) | perspective: how the other side, the court or a third party would read these connections'),
    title: z.string().describe('Short, specific, plain English'),
    detail: z.string().describe('Two to four sentences. Say what the documents show, then "Nyaya Setu\'s view:" and why it matters for the matter objective.'),
    nodes: z.array(z.string()).min(1).describe('Ids of the nodes involved, from the graph only'),
    weight: z.enum(['high', 'medium', 'low']),
  })).max(10),
  issue_links: z.array(z.object({ issue: z.string(), node: z.string(), label: z.string() })).max(40).describe('Register issues (i:...) linked to the entities they concern'),
});

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9§]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const isoDay = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? s.slice(0, 10) : '');

type Progress = (pct: number, note: string) => Promise<void>;

async function extractSource(matter: Matter, src: Source, others: Source[], cost: { usd: number }): Promise<Extraction | null> {
  const { text, segments } = await loadText(src.id).catch(() => ({ text: '', segments: [] as any[] }));
  if (text.trim().length < 60) return null;
  const { rendered, truncated } = renderForModel(text, segments, DOC_CHARS);
  const list = others.map((o, i) => `${i + 1}. ${o.title}${o.doc_type ? ` (${o.doc_type})` : ''}`).join('\n');
  const r = await llm({
    purpose: `graph.extract:${src.id}`, model: config.models.review, effort: 'low', schema: ExtractSchema,
    system: `You build a legal knowledge graph for a matter. From ONE document, extract the people, organisations, places, events, laws, assets and disputed claims that matter to the case, and the relations between them. Prefer fewer, meaningful nodes over exhaustive lists: skip boilerplate, page furniture and generic words. Do not extract the matter itself, this document, other documents or file names as entities (document links go in references). Every entity and relation must carry an exact quote copied from the document. Use full, canonical names so the same thing merges across documents. ${UNTRUSTED_CONTENT_RULE}`,
    prompt: `${dealBrief({ ...matter, notes: undefined })}\n\nOTHER DOCUMENTS IN THIS MATTER\n${list || '(none)'}\n\nDOCUMENT: ${src.title}${src.doc_type ? ` (${src.doc_type})` : ''}${truncated ? ' [long: only the first part is shown]' : ''}\n${rendered}`,
  });
  cost.usd += r.costUsd;
  console.log(`[graph] read ${src.title}: ${r.data.entities.length} entities, ${r.data.relations.length} relations, $${r.costUsd.toFixed(3)}`);
  const ev = (quote: string): Evidence[] => {
    const res = resolveQuote(text, segments, quote || '');
    return res.match === 'unverified' ? [] : [{ source: src.id, locator: res.locator, quote: res.quote.slice(0, 400), start: res.start, end: res.end, verified: true }];
  };
  const keys = new Set(r.data.entities.map((e) => e.key));
  return {
    hash: '',
    doc_date: isoDay(r.data.document_date),
    cost: r.costUsd,
    entities: r.data.entities.filter((e) => e.name.trim()).map((e) => ({
      key: e.key, name: e.name.trim().slice(0, 140), type: e.type, aliases: e.aliases.map((a) => a.trim()).filter(Boolean).slice(0, 5),
      description: e.description.slice(0, 300), date: isoDay(e.date), evidence: ev(e.quote),
    })),
    relations: r.data.relations.filter((x) => keys.has(x.from) && keys.has(x.to) && x.from !== x.to)
      .map((x) => ({ from: x.from, to: x.to, kind: x.kind, label: x.label.slice(0, 80), evidence: ev(x.quote) })),
    references: r.data.references.filter((x) => others[x.document - 1])
      .map((x) => ({ doc: others[x.document - 1].id, label: x.label.slice(0, 80), evidence: ev(x.quote) })),
  };
}

async function pool<T>(items: T[], n: number, fn: (t: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i], i); }
  }));
}

export async function buildGraph(recordId: string) {
  const pb = await db();
  const rec = await pb.collection('matter_graphs').getOne<any>(recordId);
  const matter = await loadMatter(rec.matter);
  if (!(await graphEnabled(matter.firm))) {
    await pb.collection('matter_graphs').update(recordId, { status: 'failed', note: GRAPH_OFF, error: 'knowledge_graph disabled' });
    return;
  }
  await assertBudget(matter.firm);
  const cost = { usd: 0 };
  const progress: Progress = async (pct, note) => { await pb.collection('matter_graphs').update(recordId, { progress: Math.round(pct), note: note.slice(0, 480) }).catch(() => {}); };
  await pb.collection('matter_graphs').update(recordId, { status: 'building', progress: 2, note: 'Gathering the matter record', error: '' });

  const all = await loadSources(matter.id, 'status = "indexed" || status = "reviewed" || status = "reviewing"');
  const superseded = new Set(all.map((s) => s.supersedes).filter(Boolean));
  const sources = all.filter((s) => !superseded.has(s.id) && s.kind !== 'playbook');
  const cache: Record<string, Extraction> = rec.cache || {};
  const extractions = new Map<string, Extraction>();
  let done = 0;
  await pool(sources, 4, async (s) => {
    const { text } = await loadText(s.id).catch(() => ({ text: '' }));
    const hash = s.content_hash || sha256(text);
    const hit = cache[s.id];
    if (hit && hit.hash === hash) extractions.set(s.id, hit);
    else {
      await progress(5 + (done / Math.max(1, sources.length)) * 65, `Reading ${s.title} (${done + 1} of ${sources.length})`);
      try {
        const x = await extractSource(matter, s, sources.filter((o) => o.id !== s.id), cost);
        if (x) { x.hash = hash; extractions.set(s.id, x); cache[s.id] = x; }
      } catch (e: any) {
        console.error('[graph] extract failed', s.id, e?.message || e);
        if (/capacity/i.test(String(e?.message))) throw e;
      }
    }
    done++;
  });
  for (const k of Object.keys(cache)) if (!sources.some((s) => s.id === k)) delete cache[k];

  // ── merge ──────────────────────────────────────────────────────────────
  await progress(72, 'Connecting what the documents share');
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const docId = (sid: string) => `d:${sid}`;
  for (const s of sources) {
    const x = extractions.get(s.id);
    nodes.set(docId(s.id), {
      id: docId(s.id), type: 'document', label: s.title, aliases: s.filename && s.filename !== s.title ? [s.filename] : [],
      summary: (s.summary || '').slice(0, 600), date: x?.doc_date || isoDay(s.received_at) || undefined,
      sources: [s.id], evidence: [], community: 0, centrality: 0, degree: 0, tag: s.doc_type || s.kind, ref: s.id,
    });
  }
  const entityKey = (type: string, name: string) => `e:${type}:${slug(name)}`;
  // alias index: normalized alias -> node id (same type)
  const aliasIdx = new Map<string, string>();
  const keyMap = new Map<string, string>(); // `${sourceId}|${localKey}` -> node id
  const addEvidence = (arr: Evidence[], more: Evidence[], max = 6) => {
    for (const e of more) if (arr.length < max && !arr.some((a) => a.source === e.source && a.start === e.start)) arr.push(e);
  };
  for (const [sid, x] of extractions) {
    for (const e of x.entities) {
      const names = [e.name, ...e.aliases];
      const id = names.map((n) => aliasIdx.get(`${e.type}:${slug(n)}`)).find(Boolean) || entityKey(e.type, e.name);
      let n = nodes.get(id);
      if (!n) {
        n = { id, type: e.type, label: e.name, aliases: [], summary: e.description, date: e.date || undefined, sources: [], evidence: [], community: 0, centrality: 0, degree: 0 };
        nodes.set(id, n);
      }
      for (const nm of names) {
        if (slug(nm) && nm !== n.label && !n.aliases.includes(nm)) n.aliases.push(nm);
        aliasIdx.set(`${e.type}:${slug(nm)}`, id);
      }
      if (e.name.length > n.label.length && e.type === 'person') { n.aliases = [n.label, ...n.aliases.filter((a) => a !== e.name)]; n.label = e.name; }
      if (!n.sources.includes(sid)) n.sources.push(sid);
      if (!n.date && e.date) n.date = e.date;
      if (e.description.length > n.summary.length && n.summary.length < 60) n.summary = e.description;
      addEvidence(n.evidence, e.evidence);
      keyMap.set(`${sid}|${e.key}`, id);
    }
  }

  // model pass: aliases the key could not see ("Officer Reyes" / "J. Reyes")
  const entityNodes = [...nodes.values()].filter((n) => n.type !== 'document');
  if (entityNodes.length > 3 && extractions.size > 1) {
    try {
      const r = await llm({
        purpose: 'graph.merge', model: config.models.fast, effort: 'low', schema: MergeSchema,
        system: 'You deduplicate a legal knowledge graph. Group node ids ONLY when they certainly denote the same real-world thing (same person under a short and full name, the same statute cited two ways, the same court). Never merge different people who share a surname, or different events on different dates. Return an empty list when nothing should merge.',
        prompt: entityNodes.map((n) => `${n.id} | ${n.type} | ${n.label}${n.aliases.length ? ` | aka ${n.aliases.slice(0, 4).join('; ')}` : ''} | ${n.summary.slice(0, 120)}`).join('\n'),
      });
      cost.usd += r.costUsd;
      for (const g of r.data.groups) {
        const ids = g.ids.filter((i) => nodes.has(i) && nodes.get(i)!.type !== 'document');
        if (ids.length < 2 || new Set(ids.map((i) => nodes.get(i)!.type)).size > 1) continue;
        const keep = nodes.get(ids[0])!;
        keep.label = g.name.trim() || keep.label;
        for (const other of ids.slice(1)) {
          const o = nodes.get(other)!;
          keep.aliases = [...new Set([...keep.aliases, o.label, ...o.aliases])].filter((a) => a !== keep.label).slice(0, 10);
          keep.sources = [...new Set([...keep.sources, ...o.sources])];
          addEvidence(keep.evidence, o.evidence);
          if (!keep.date && o.date) keep.date = o.date;
          nodes.delete(other);
          for (const [k, v] of keyMap) if (v === other) keyMap.set(k, keep.id);
        }
      }
    } catch (e: any) { console.error('[graph] merge pass skipped:', e?.message || e); }
  }

  const addEdge = (a: string, b: string, kind: EdgeKind, label: string, evidence: Evidence[], doc?: string, w = 1) => {
    if (a === b || !nodes.has(a) || !nodes.has(b)) return;
    const id = kind === 'shares' || kind === 'mentions' ? `${kind}:${a}>${b}` : `${kind}:${a}>${b}:${slug(label)}`;
    const e = edges.get(id) || { id, source: a, target: b, kind, label, weight: 0, evidence: [], docs: [] };
    e.weight += w;
    addEvidence(e.evidence, evidence, 4);
    if (doc && !e.docs.includes(doc)) e.docs.push(doc);
    edges.set(id, e);
  };
  for (const [sid, x] of extractions) {
    for (const e of x.entities) {
      const nid = keyMap.get(`${sid}|${e.key}`);
      if (nid) addEdge(docId(sid), nid, 'mentions', 'mentions', e.evidence, sid);
    }
    for (const r of x.relations) {
      const a = keyMap.get(`${sid}|${r.from}`), b = keyMap.get(`${sid}|${r.to}`);
      if (a && b) addEdge(a, b, r.kind, r.label, r.evidence, sid, 2);
    }
    for (const ref of x.references) if (srcById.has(ref.doc)) addEdge(docId(sid), docId(ref.doc), 'refers_to', ref.label, ref.evidence, sid, 2);
  }

  // register issues: the matter's open questions, pinned to the document that raised them
  const issues = (await loadIssues(matter.id, 'status != "superseded" && status != "dismissed"')).slice(0, 60);
  for (const i of issues) {
    nodes.set(`i:${i.id}`, {
      id: `i:${i.id}`, type: 'issue', label: i.title, aliases: [], summary: (i.description || i.recommendation || '').slice(0, 500),
      sources: i.source ? [i.source] : [], evidence: [], community: 0, centrality: 0, degree: 0, tag: i.severity, ref: i.id,
    });
    if (i.source && nodes.has(docId(i.source))) addEdge(`i:${i.id}`, docId(i.source), 'raised_in', 'raised in', [], i.source);
  }

  // documents that name the same things
  const docsOf = new Map<string, string[]>();
  for (const n of nodes.values()) if (n.type !== 'document' && n.type !== 'issue') for (const s of n.sources) {
    const arr = docsOf.get(s) || []; arr.push(n.id); docsOf.set(s, arr);
  }
  const docIds = [...docsOf.keys()].sort();
  for (let i = 0; i < docIds.length; i++) for (let j = i + 1; j < docIds.length; j++) {
    const a = new Set(docsOf.get(docIds[i]));
    const shared = docsOf.get(docIds[j])!.filter((x) => a.has(x));
    if (!shared.length) continue;
    addEdge(docId(docIds[i]), docId(docIds[j]), 'shares', `${shared.length} in common: ${shared.slice(0, 3).map((s) => nodes.get(s)!.label).join(', ')}${shared.length > 3 ? '…' : ''}`, [], undefined, shared.length);
  }

  // ── structure ─────────────────────────────────────────────────────────
  await progress(80, 'Finding clusters and bridges');
  const structural: WEdge[] = [...edges.values()].filter((e) => e.kind !== 'shares').map((e) => ({ a: e.source, b: e.target, w: e.kind === 'mentions' ? 1 : 2 }));
  const ids = [...nodes.keys()];
  const comm = louvain(ids, structural);
  const bc = betweenness(ids, structural);
  for (const n of nodes.values()) {
    n.community = comm.get(n.id) ?? 0;
    n.centrality = bc.get(n.id) ?? 0;
  }
  for (const e of edges.values()) if (e.kind !== 'shares') { nodes.get(e.source)!.degree++; nodes.get(e.target)!.degree++; }

  // ── Nyaya Setu reads the whole graph ────────────────────────────────────────
  await progress(86, 'Nyaya Setu is reading the graph as a whole');
  const communityIds = [...new Set(comm.values())].sort((a, b) => a - b);
  const compact = [
    `NODES (id | type | label | date | documents | summary)`,
    ...[...nodes.values()].sort((a, b) => b.centrality - a.centrality).slice(0, 260).map((n) =>
      `${n.id} | ${n.type}${n.tag ? `:${n.tag}` : ''} | ${n.label} | ${n.date || ''} | c${n.community} | ${n.sources.map((s) => srcById.get(s)?.title || s).slice(0, 4).join('; ')} | ${n.summary.slice(0, 160)}${n.evidence[0] ? ` | "${n.evidence[0].quote.slice(0, 120)}"` : ''}`),
    ``, `RELATIONS (from -> to : label [documents])`,
    ...[...edges.values()].filter((e) => e.kind !== 'mentions' && e.kind !== 'shares').slice(0, 300).map((e) =>
      `${e.source} -> ${e.target} : ${e.label} [${e.docs.map((d) => srcById.get(d)?.title || d).slice(0, 3).join('; ')}]${e.evidence[0] ? ` "${e.evidence[0].quote.slice(0, 120)}"` : ''}`),
    ``, `COMMUNITIES: ${communityIds.map((c) => `c${c} (${ids.filter((i) => comm.get(i) === c).length} nodes)`).join(', ')}`,
    `BRIDGES (highest betweenness): ${[...nodes.values()].sort((a, b) => b.centrality - a.centrality).slice(0, 8).map((n) => `${n.id} ${n.centrality}`).join(', ')}`,
  ].join('\n');
  let headline = '';
  const insights: Insight[] = [];
  const labels = new Map<number, { label: string; summary: string }>();
  try {
    const r = await llm({
      purpose: 'graph.insights', model: config.models.planner, effort: 'medium', schema: InsightSchema,
      system: `You are Nyaya Setu, reading the knowledge graph of a legal matter to find what a lawyer reading the documents one by one would miss. Look ACROSS documents: facts that disagree (dates, names, amounts, places, charges), a person or law that ties separate threads together, what should be in the record but is not, and how opposing counsel or the court would connect the same dots. Be concrete and grounded in the nodes given; never invent nodes, ids or facts. Before calling figures a contradiction, check they measure the same thing on the same basis (same instant, sensor, clock or time zone, method): values from different measurements or time bases are not a contradiction, so report them as a range listing every value with its source and basis, and never drop a value. When you do report a contradiction or range, give every value the graph holds, each with its document. Distinguish a lead worth checking (for example a possible time zone offset) from a proven conflict, and say which it is. Do not report on the graph itself (duplicate nodes, extraction or OCR artifacts in node names); report on the matter. Label every community. Link register issues to the entities they concern. ${UNTRUSTED_CONTENT_RULE}`,
      prompt: `${dealBrief({ ...matter, notes: undefined })}\n\n${compact}`,
    });
    cost.usd += r.costUsd;
    console.log(`[graph] insights: ${r.data.insights.length}, $${r.costUsd.toFixed(3)}`);
    headline = r.data.headline;
    for (const c of r.data.communities) labels.set(c.id, { label: c.label, summary: c.summary });
    r.data.insights.forEach((ins, k) => {
      const ns = ins.nodes.filter((n) => nodes.has(n));
      if (!ns.length) return;
      const set = new Set(ns);
      const es = [...edges.values()].filter((e) => e.kind !== 'shares' && set.has(e.source) && set.has(e.target)).map((e) => e.id);
      insights.push({ id: `x${k + 1}`, kind: ins.kind, title: ins.title, detail: ins.detail, nodes: ns, edges: es, weight: ins.weight });
    });
    for (const l of r.data.issue_links) if (nodes.has(l.issue) && nodes.has(l.node)) addEdge(l.issue, l.node, 'related', l.label, []);
  } catch (e: any) {
    console.error('[graph] insight pass failed:', e?.message || e);
    if (/capacity/i.test(String(e?.message))) throw e;
  }
  // insight nodes that no edge connects still count toward degree for display
  for (const e of edges.values()) if (e.kind === 'related' && e.source.startsWith('i:')) { nodes.get(e.source)!.degree++; nodes.get(e.target)!.degree++; }

  const nodeList = [...nodes.values()];
  const edgeList = [...edges.values()];
  const entityCount = nodeList.filter((n) => n.type !== 'document' && n.type !== 'issue').length;
  const withEv = edgeList.filter((e) => e.kind !== 'shares' && e.kind !== 'raised_in' && e.kind !== 'related');
  const byType: Partial<Record<NodeType, number>> = {};
  for (const n of nodeList) byType[n.type] = (byType[n.type] || 0) + 1;
  const graph: MatterGraph = {
    version: 1, built_at: new Date().toISOString(), headline,
    nodes: nodeList, edges: edgeList,
    communities: communityIds.map((c) => ({ id: c, label: labels.get(c)?.label || `Cluster ${c + 1}`, summary: labels.get(c)?.summary || '', size: nodeList.filter((n) => n.community === c).length })),
    insights,
    stats: {
      documents: sources.length, entities: entityCount, relations: edgeList.filter((e) => e.kind !== 'mentions' && e.kind !== 'shares').length,
      communities: communityIds.length, verified_pct: withEv.length ? Math.round((withEv.filter((e) => e.evidence.length).length / withEv.length) * 100) : 100,
      by_type: byType,
    },
  };
  await pb.collection('matter_graphs').update(recordId, {
    status: 'ready', progress: 100, note: headline.slice(0, 480) || 'Graph ready', graph, cache, stats: graph.stats,
    built_at: graph.built_at, cost_usd: Math.round(((rec.cost_usd || 0) + cost.usd) * 10000) / 10000, error: '',
  });
  await audit({
    firm: matter.firm, matter: matter.id, type: 'graph.built', actorType: 'lisa', actorLabel: 'Nyaya Setu',
    summary: `Built the matter knowledge graph: ${sources.length} documents, ${entityCount} entities, ${graph.stats.relations} relations, ${insights.length} insights`,
    costUsd: cost.usd, resourceType: 'matter_graph', resourceId: recordId,
    detail: { stats: graph.stats },
  });
  return graph;
}
