// (server-only) Nyaya Setu MCP tools. Every tool:
//   1. checks the token's scope,
//   2. enforces the matter boundary (team, ethical walls) like the web app,
//   3. writes an `mcp.<tool>` event to the hash-chained audit trail.
// No tool approves plans, resolves judgment calls, or approves/sends anything:
// those decisions stay in Nyaya Setu with a named lawyer.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { adminPb, audit, HttpError, listIn } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import type {
  ApprovalRecord, DeadlineRecord, EvidenceRecord, IssueRecord, MatterRecord, PlanRecord, PlanStepRecord, WorkProductRecord,
} from '@/lib/os/types';
import { AUTHORITY_LABEL } from '@/lib/os/types';
import { callerMatters, matterFor, via, type Caller } from './access';

const GOVERNANCE = 'Read-only toward decisions: approvals, judgment calls and plan sign-off stay in Nyaya Setu with a named lawyer.';
const SURFACE = 'mcp';

type ToolResult = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

function ok(text: string, structured?: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text }], ...(structured ? { structuredContent: structured } : {}) };
}

const clip = (s: string | undefined | null, n: number) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
const day = (iso?: string) => (iso ? String(iso).slice(0, 10) : '');

/**
 * The matter's brief (matters.summary). Missing on a matter with documents: Nyaya Setu
 * writes it now from the documents, waiting up to 50 s so a voice or phone
 * answer still comes in one turn; a slower one finishes in the background.
 */
async function matterBrief(c: Caller, m: MatterRecord, docs: number): Promise<string> {
  const saved = String((m as any).summary || '').trim();
  if (saved || !docs) return saved;
  const job = quick<{ brief?: string }>('brief', c.user, { matter: m.id, surface: SURFACE }).then((r) => r.brief || '').catch((e) => { console.error('[mcp] brief', e?.message || e); return ''; });
  return Promise.race([job, new Promise<string>((r) => setTimeout(() => r(''), 50_000))]);
}

export function buildServer(c: Caller, origin: string) {
  const server = new McpServer(
    { name: 'councilgpt', title: 'Nyaya Setu', version: '5.0.0', websiteUrl: origin } as any,
    {
      instructions:
        'Nyaya Setu is a matter-native legal work system. Start with list_matters, then get_matter. Use explore_graph to see how documents, people, events and laws connect across a matter. Cite documents with their § locators. ' +
        'Quotes marked verified resolve character-for-character to the stored source. You can propose an objective, but only a lawyer can approve the plan, resolve judgment calls or approve outgoing work in Nyaya Setu.',
    },
  );

  /** Wrap a tool: scope check, error shaping, audit. */
  const tool = <A extends Record<string, unknown>>(
    name: string,
    scope: string,
    fn: (args: A) => Promise<{ result: ToolResult; matter?: string; summary: string; resourceType?: string; resourceId?: string }>,
  ) => async (args: A): Promise<ToolResult> => {
    if (!c.scopes.includes(scope)) {
      return { isError: true, content: [{ type: 'text', text: `This connection is not allowed to ${scope === 'lisa:objective' ? 'propose objectives' : scope === 'lisa:ask' ? 'ask Nyaya Setu' : 'read matters'} (missing scope ${scope}). Reconnect Nyaya Setu to grant it.` }] };
    }
    try {
      const out = await fn(args);
      await audit({
        firm: c.user.firm, matter: out.matter, actor: c.user, actorType: 'integration', actorLabel: via(c),
        type: `mcp.${name}`, summary: `${out.summary} · ${c.client}`,
        detail: { tool: name, client: c.client, token: c.tokenId }, resourceType: out.resourceType, resourceId: out.resourceId,
      }).catch((e) => console.error('[mcp] audit failed', e));
      return out.result;
    } catch (err: any) {
      const status = err instanceof HttpError ? err.status : err?.status;
      if (!status || status >= 500) console.error(`[mcp] ${name}`, err);
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Nyaya Setu could not complete this request' }] };
    }
  };

  const matterArg = z.string().min(1).describe('Matter id (from list_matters) or matter number, e.g. "23-0412"');
  const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

  // ── list_matters ─────────────────────────────────────────────────────────
  server.registerTool('list_matters', {
    title: 'List my matters',
    description: 'Lists the matters you are staffed on (ethical walls respected), active first: name, number, client, phase, status, what Nyaya Setu is doing, and health (open/high issues, judgment calls, pending approvals, next deadline). Archived matters are left out unless include_archived is true; set it only when the lawyer asks about archived or old matters. ' + GOVERNANCE,
    inputSchema: { include_archived: z.boolean().optional().describe('Also list archived matters (only when the lawyer asks for them)') },
    annotations: read,
  }, tool<{ include_archived?: boolean }>('list_matters', 'matters:read', async (a) => {
    const list = await callerMatters(c, { includeArchived: a?.include_archived === true });
    const rows = list.map((m) => ({
      id: m.id, name: m.name, number: m.number, client: m.expand?.client?.name || '', phase: m.phase, status: m.status,
      lisa: { state: m.lisa_state, note: m.lisa_note }, about: clip((m as any).summary, 160),
      health: {
        open_issues: m.health?.open_issues ?? 0, high_issues: m.health?.high_issues ?? 0, judgments: m.health?.judgments ?? 0,
        approvals_pending: m.health?.approvals_pending ?? 0, sources: m.health?.sources_total ?? 0,
        next_deadline: m.health?.next_deadline || null,
      },
      url: `${origin}/matters/${m.id}`,
    }));
    const text = rows.length
      ? rows.map((r) => `• ${r.name} (#${r.number}) · ${r.client || 'no client'} · ${r.status === 'archived' ? 'archived' : r.phase || r.status}${r.about ? `\n  ${r.about}` : ''}\n  id ${r.id} · Nyaya Setu ${r.lisa.state}${r.lisa.note ? `: ${clip(r.lisa.note, 90)}` : ''}\n  ${r.health.open_issues} open issues (${r.health.high_issues} high) · ${r.health.judgments} judgment calls · ${r.health.approvals_pending} approvals pending${r.health.next_deadline ? ` · next: ${r.health.next_deadline.title} ${day(r.health.next_deadline.due)}` : ''}`).join('\n')
      : a?.include_archived ? 'You are not staffed on any matters.' : 'You are not staffed on any matters that are not archived.';
    return { result: ok(text, { matters: rows }), summary: `Listed ${rows.length} matters` };
  }));

  // ── get_matter ───────────────────────────────────────────────────────────
  server.registerTool('get_matter', {
    title: 'Get a matter',
    description: 'One matter in full: objective, deal facts, health, the current plan with each step\'s status, open judgment calls (with the competing readings), pending approvals and the next deadlines. ' + GOVERNANCE,
    inputSchema: { matter: matterArg },
    annotations: read,
  }, tool<{ matter: string }>('get_matter', 'matters:read', async ({ matter: ref }) => {
    const m = await matterFor(c, ref);
    const pb = await adminPb();
    const f = (q: string, p: Record<string, unknown> = {}) => pb.filter(q, { m: m.id, ...p });
    const [plans, judgments, approvals, deadlines] = await Promise.all([
      pb.collection('plans').getList<PlanRecord>(1, 1, { filter: f('matter = {:m} && status != "cancelled"'), sort: '-created' }),
      pb.collection('issues').getFullList<IssueRecord>({ filter: f('matter = {:m} && status = "needs_judgment"'), sort: 'severity,-created' }),
      pb.collection('approvals').getFullList<ApprovalRecord>({ filter: f('matter = {:m} && status = "pending"'), sort: '-created' }),
      pb.collection('deadlines').getList<DeadlineRecord>(1, 6, { filter: f('matter = {:m} && status = "open"'), sort: 'due' }),
    ]);
    const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
    judgments.sort((x, y) => (rank[x.severity] ?? 3) - (rank[y.severity] ?? 3));
    const plan = plans.items[0] || null;
    // What the documents say, for matters with no plan yet (every imported matter):
    // the saved brief, written now if missing, and the newest documents.
    const docs = await pb.collection('sources').getList<any>(1, 12, { filter: f('matter = {:m} && status != "failed"'), sort: '-received_at,-created', fields: 'id,title,filename,doc_type,kind,received_at,created' });
    const brief = await matterBrief(c, m, docs.totalItems);
    const steps = plan ? await pb.collection('plan_steps').getFullList<PlanStepRecord>({ filter: pb.filter('plan = {:p}', { p: plan.id }), sort: 'seq' }) : [];
    const data = {
      id: m.id, name: m.name, number: m.number, client: m.expand?.client?.name || '', practice: m.practice, matter_type: m.matter_type,
      phase: m.phase, status: m.status, jurisdictions: m.jurisdictions, classification: m.classification,
      objective: m.objective, deal: m.deal, health: m.health, lisa: { state: m.lisa_state, note: m.lisa_note },
      brief, documents: { total: docs.totalItems, newest: docs.items.map((d: any) => ({ id: d.id, title: d.title || d.filename, date: day(d.received_at || d.created), kind: d.doc_type || d.kind })) },
      plan: plan ? {
        id: plan.id, objective: plan.objective, status: plan.status, summary: plan.summary,
        steps: steps.map((s) => ({ seq: s.seq, title: s.title, capability: s.capability, status: s.status, progress: s.progress, note: s.progress_note, risk_class: s.risk_class, requires_approval: s.requires_approval })),
      } : null,
      judgment_calls: judgments.map((i) => ({ id: i.id, title: i.title, severity: i.severity, section: i.section, counterparty: i.counterparty, question: i.action_required || i.description, readings: (i.readings || []).map((r) => ({ label: r.label, reading: r.reading, consequence: r.consequence })) })),
      pending_approvals: approvals.map((a) => ({ id: a.id, title: a.title, action: a.action, risk_class: a.risk_class, required_role: a.required_role, reason: a.reason })),
      deadlines: deadlines.items.map((d) => ({ title: d.title, due: day(d.due) || d.due_text, kind: d.kind })),
      url: `${origin}/matters/${m.id}`,
    };
    const deal = m.deal || {};
    const lines = [
      `# ${m.name} (#${m.number})`,
      ...(m.status === 'archived' ? ['ARCHIVED: this matter is archived. Nyaya Setu does no new work on it until a partner restores it.'] : []),
      `${data.client} · ${m.phase || m.status} · Nyaya Setu ${m.lisa_state}${m.lisa_note ? `: ${m.lisa_note}` : ''}`,
      m.objective ? `Objective: ${m.objective}` : 'No objective set.',
      '',
      brief ? `## Brief (from the documents)\n${brief}` : docs.totalItems ? '## Brief\nNot written yet. Ask Nyaya Setu (ask_lisa) for anything in the documents.' : '## Brief\nNo documents on this matter yet.',
      '',
      `## Documents (${docs.totalItems}${docs.totalItems > docs.items.length ? `, newest ${docs.items.length}` : ''})`,
      ...(docs.items.length ? docs.items.map((d: any) => `- ${day(d.received_at || d.created)} ${d.title || d.filename}${d.doc_type || d.kind ? ` (${d.doc_type || d.kind})` : ''}`) : ['None.']),
      [deal.buyer && `Buyer ${deal.buyer}`, deal.target && `Target ${deal.target}`, deal.seller && `Seller ${deal.seller}`, deal.price && `Price ${deal.price}`, deal.structure && `Structure ${deal.structure}`, deal.signing_date && `Signing ${deal.signing_date}`].filter(Boolean).join(' · '),
      `Health: ${m.health?.open_issues ?? 0} open issues (${m.health?.high_issues ?? 0} high), ${judgments.length} judgment calls, ${approvals.length} approvals pending, ${m.health?.sources_reviewed ?? 0}/${m.health?.sources_total ?? 0} sources reviewed.`,
      '',
      plan ? `## Plan (${plan.status})\n${steps.map((s) => `${s.seq}. ${s.title}: ${s.status.replace('_', ' ')}${s.status === 'running' ? ` ${s.progress}%` : ''}`).join('\n')}` : '## Plan\nNo plan yet.',
      '',
      `## Judgment calls (${judgments.length})`,
      ...(judgments.length ? judgments.map((i) => `- [${i.severity}] ${i.title}${i.section ? ` (${i.section})` : ''} · id ${i.id}\n  ${clip(i.action_required || i.description, 240)}${(i.readings || []).length ? '\n  Readings: ' + (i.readings || []).map((r) => `${r.label}: ${clip(r.reading, 120)}`).join(' | ') : ''}`) : ['None open.']),
      '',
      `## Pending approvals (${approvals.length})`,
      ...(approvals.length ? approvals.map((a) => `- ${a.title}, needs ${a.required_role === 'any' ? 'a lawyer' : a.required_role}`) : ['None.']),
      '',
      `## Next deadlines`,
      ...(data.deadlines.length ? data.deadlines.map((d) => `- ${d.due}: ${d.title}`) : ['None open.']),
      '',
      `Decisions on judgment calls and approvals are made in Nyaya Setu: ${data.url}`,
    ].filter((l) => l !== undefined);
    return { result: ok(lines.join('\n'), data), matter: m.id, summary: `Read matter ${m.name}`, resourceType: 'matter', resourceId: m.id };
  }));

  // ── search_matter ────────────────────────────────────────────────────────
  server.registerTool('search_matter', {
    title: 'Search the matter record',
    description: 'Searches the matter\'s indexed documents and returns matching passages with document title and § locator. Use to find clauses (e.g. "change of control consent", "termination fee").',
    inputSchema: { matter: matterArg, query: z.string().min(2).max(500).describe('What to look for'), limit: z.number().int().min(1).max(20).optional().describe('Max passages (default 8)') },
    annotations: read,
  }, tool<{ matter: string; query: string; limit?: number }>('search_matter', 'lisa:ask', async ({ matter: ref, query, limit }) => {
    const m = await matterFor(c, ref);
    const r = await quick<{ results: { source: string; document: string; locator: string; text: string; start: number; end: number }[] }>('search', c.user, { matter: m.id, query, limit: limit || 8, surface: SURFACE });
    const results = r.results || [];
    const text = results.length
      ? results.map((p, i) => `[${i + 1}] ${p.document} ${p.locator}\n${clip(p.text, 700)}`).join('\n\n')
      : `No passages in ${m.name} match "${query}".`;
    return { result: ok(text, { matter: m.id, query, results }), matter: m.id, summary: `Searched "${clip(query, 80)}"` };
  }));

  // ── explore_graph ────────────────────────────────────────────────────────
  // The matter knowledge graph: documents, the entities they name, verified
  // links between them, and Nyaya Setu's cross-document findings. Read-only.
  server.registerTool('explore_graph', {
    title: 'Explore the matter knowledge graph',
    description: 'Explores the matter\'s knowledge graph (documents, people, organisations, events, laws, assets and claims, joined by relations that each carry a verified quote). ' +
      'op: "overview" (clusters, bridge nodes, Nyaya Setu\'s contradictions, gaps and other-side view), "search" (args.query), "node" (args.node: id or name), "neighbors" (args.node, args.depth 1-3), ' +
      '"path" (args.from, args.to: the chain of relations connecting two things), "timeline" (every dated node in order). Start with overview.',
    inputSchema: {
      matter: matterArg,
      op: z.enum(['overview', 'search', 'node', 'neighbors', 'path', 'timeline']).describe('What to read'),
      query: z.string().max(300).optional().describe('op=search: name or words to find'),
      node: z.string().max(300).optional().describe('op=node|neighbors: node id or name'),
      from: z.string().max(300).optional().describe('op=path: start node id or name'),
      to: z.string().max(300).optional().describe('op=path: end node id or name'),
      depth: z.number().int().min(1).max(3).optional(),
    },
    annotations: read,
  }, tool<{ matter: string; op: string; query?: string; node?: string; from?: string; to?: string; depth?: number }>('explore_graph', 'matters:read', async ({ matter: ref, op, ...args }) => {
    const m = await matterFor(c, ref);
    const r = await quick<{ text: string; evidence: { source: string; locator: string; quote: string; verified: boolean }[]; nodes: string[]; ready: boolean; titles: Record<string, string> }>('graph', c.user, { matter: m.id, op, args });
    const quotes = (r.evidence || []).slice(0, 12).map((e, i) => `[Q${i + 1}] "${clip(e.quote, 260)}" (${r.titles?.[e.source] || 'document'} ${e.locator}${e.verified ? ', verified' : ''}) ${origin}/matters/${m.id}?tab=documents&doc=${e.source}`);
    const text = [r.text, quotes.length ? `Quotes:\n${quotes.join('\n')}` : '', r.ready ? `Open the graph: ${origin}/matters/${m.id}?tab=graph` : ''].filter(Boolean).join('\n\n');
    return { result: ok(text, { matter: m.id, op, nodes: r.nodes || [], ready: r.ready }), matter: m.id, summary: `Explored the knowledge graph (${op})` };
  }));

  // ── list_issues ──────────────────────────────────────────────────────────
  server.registerTool('list_issues', {
    title: 'List issues',
    description: 'Issues Nyaya Setu found on a matter with severity, status, section and verified quotes as evidence. Filter by severity, status or topic (e.g. change_of_control, assignment, consent, termination, termination_fee, exclusivity, non_compete, ip_ownership, indebtedness, employment, regulatory, litigation, mfn, liability). Default: open and needs_judgment. ' + GOVERNANCE,
    inputSchema: {
      matter: matterArg,
      severity: z.enum(['high', 'medium', 'low']).optional(),
      status: z.enum(['open', 'needs_judgment', 'resolved', 'accepted', 'dismissed', 'all']).optional().describe('Default: open + needs_judgment'),
      topic: z.string().max(60).optional(),
      limit: z.number().int().min(1).max(100).optional().describe('Default 25'),
    },
    annotations: read,
  }, tool<{ matter: string; severity?: string; status?: string; topic?: string; limit?: number }>('list_issues', 'matters:read', async (a) => {
    const m = await matterFor(c, a.matter);
    const pb = await adminPb();
    const parts = ['matter = {:m}', 'status != "superseded"'];
    if (!a.status) parts.push('(status = "open" || status = "needs_judgment")');
    else if (a.status !== 'all') parts.push('status = {:st}');
    if (a.severity) parts.push('severity = {:sev}');
    if (a.topic) parts.push('topic = {:t}');
    const all = await pb.collection('issues').getFullList<IssueRecord>({
      filter: pb.filter(parts.join(' && '), Object.fromEntries(Object.entries({ m: m.id, st: a.status, sev: a.severity, t: a.topic }).filter(([, v]) => v !== undefined))), sort: '-created',
    });
    const sevRank: Record<string, number> = { high: 0, medium: 1, low: 2 };
    all.sort((x, y) => (sevRank[x.severity] ?? 3) - (sevRank[y.severity] ?? 3));
    const issues = all.slice(0, a.limit || 25);
    const res = { totalItems: all.length };
    const ev = await listIn<EvidenceRecord>(pb, 'evidence', 'issue', issues.map((i) => i.id), { expand: 'source', fields: 'id,issue,locator,quote,verified,match,authority_type,expand.source.title' });
    const rows = issues.map((i) => ({
      id: i.id, title: i.title, severity: i.severity, status: i.status, topic: i.topic, section: i.section, counterparty: i.counterparty,
      consent_required: i.consent_required, recommendation: i.recommendation, action_required: i.action_required,
      evidence: ev.filter((e) => e.issue === i.id && e.verified).slice(0, 3).map((e) => ({ id: e.id, document: e.expand?.source?.title || '', locator: e.locator, quote: clip(e.quote, 400), match: e.match })),
      evidence_total: ev.filter((e) => e.issue === i.id).length,
    }));
    const text = rows.length
      ? `${m.name}: ${res.totalItems} issue${res.totalItems === 1 ? '' : 's'}${res.totalItems > rows.length ? ` (showing ${rows.length})` : ''}\n\n` + rows.map((r) => `• [${r.severity}] ${r.title} — ${r.status.replace('_', ' ')}${r.section ? ` · ${r.section}` : ''}${r.counterparty ? ` · ${r.counterparty}` : ''}\n  id ${r.id}${r.recommendation ? `\n  Recommendation: ${clip(r.recommendation, 200)}` : ''}${r.evidence.map((e) => `\n  ✓ "${clip(e.quote, 220)}" — ${e.document} ${e.locator}`).join('')}`).join('\n\n')
      : `No issues on ${m.name} match those filters.`;
    return { result: ok(text, { matter: m.id, total: res.totalItems, issues: rows }), matter: m.id, summary: `Listed ${rows.length} issues` };
  }));

  // ── get_evidence ─────────────────────────────────────────────────────────
  server.registerTool('get_evidence', {
    title: 'Get evidence for an issue',
    description: 'All evidence behind one issue: verbatim quotes, verification (exact / normalized / fuzzy / unverified), document, § locator, page, authority type and whether a lawyer has reviewed it.',
    inputSchema: { issue: z.string().min(1).describe('Issue id from list_issues or get_matter') },
    annotations: read,
  }, tool<{ issue: string }>('get_evidence', 'matters:read', async ({ issue: id }) => {
    const pb = await adminPb();
    const issue = await pb.collection('issues').getOne<IssueRecord>(id).catch(() => null);
    if (!issue) throw new HttpError(404, 'Issue not found');
    const m = await matterFor(c, issue.matter);
    const ev = await pb.collection('evidence').getFullList<EvidenceRecord>({ filter: pb.filter('issue = {:i}', { i: issue.id }), expand: 'source', sort: '-verified,created' });
    const rows = ev.map((e) => ({
      id: e.id, document: e.expand?.source?.title || '', source: e.source, locator: e.locator, page: e.page || null, quote: e.quote,
      verified: e.verified, match: e.match, authority_type: e.authority_type, authority: AUTHORITY_LABEL[e.authority_type] || e.authority_type,
      citation: e.citation || null, url: e.url || null, human_reviewed: e.human_reviewed,
    }));
    const text = [
      `${issue.title} [${issue.severity}, ${issue.status.replace('_', ' ')}]${issue.section ? ` — ${issue.section}` : ''}`,
      issue.description ? clip(issue.description, 500) : '',
      '',
      ...(rows.length ? rows.map((e, i) => `[${i + 1}] ${e.verified ? `✓ verified (${e.match})` : '⚠ unverified'} · ${e.authority}${e.human_reviewed ? ' · lawyer-reviewed' : ''}\n${e.document} ${e.locator}${e.page ? ` p.${e.page}` : ''}${e.citation ? ` · ${e.citation}` : ''}\n"${clip(e.quote, 900)}"`) : ['No evidence recorded for this issue.']),
    ].join('\n');
    return { result: ok(text, { matter: m.id, issue: { id: issue.id, title: issue.title, severity: issue.severity, status: issue.status, section: issue.section }, evidence: rows }), matter: m.id, summary: `Read evidence for "${clip(issue.title, 80)}"`, resourceType: 'issue', resourceId: issue.id };
  }));

  // ── ask_lisa ─────────────────────────────────────────────────────────────
  server.registerTool('ask_lisa', {
    title: 'Ask Nyaya Setu about a matter',
    description: 'Asks Nyaya Setu a question grounded in the matter record (documents, issues, deal facts, and the matter knowledge graph when the firm has it on). Every statement is checked against its sources before the answer returns; anything that could not be confirmed is marked. Returns an answer with [P1]-style citations to passages (document + § locator), and the exchange is added to the matter\'s Nyaya Setu conversation. Takes 1 to 3 minutes. The matter\'s client AI policy and residency rules apply.',
    inputSchema: { matter: matterArg, question: z.string().min(3).max(4000) },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, tool<{ matter: string; question: string }>('ask_lisa', 'lisa:ask', async ({ matter: ref, question }) => {
    const m = await matterFor(c, ref);
    const r = await quick<{ answer: string; status: string; citations: { key: string; source: string; label: string; quote: string }[] }>('chat', c.user, { matter: m.id, question, surface: SURFACE });
    if (r.status === 'failed') throw new Error(r.answer || 'Nyaya Setu could not complete that answer.');
    const cites = r.citations || [];
    const text = `${r.answer}${cites.length ? '\n\nSources\n' + cites.map((x) => `[${x.key}] ${x.label}\n    "${clip(x.quote, 300)}"`).join('\n') : ''}`;
    return { result: ok(text, { matter: m.id, answer: r.answer, citations: cites }), matter: m.id, summary: `Asked Nyaya Setu: "${clip(question, 100)}"` };
  }));

  // ── review_text ──────────────────────────────────────────────────────────
  server.registerTool('review_text', {
    title: 'Review a document',
    description: 'Nyaya Setu reviews contract text against the matter\'s playbook (or a firm playbook id) and returns findings with severity, analysis, recommendation and the supporting quote — each quote verified against the text you sent. Optionally link a matter for deal context. Takes 20–90 s.',
    inputSchema: {
      text: z.string().min(40).max(400000).describe('The document text'),
      title: z.string().max(300).optional(),
      matter: matterArg.optional(),
      playbook: z.string().max(40).optional().describe('Firm playbook id (defaults to the matter\'s playbook)'),
      focus: z.string().max(500).optional().describe('e.g. "change of control and assignment"'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, tool<{ text: string; title?: string; matter?: string; playbook?: string; focus?: string }>('review_text', 'lisa:ask', async (a) => {
    const m = a.matter ? await matterFor(c, a.matter) : null;
    if (a.playbook) {
      const pb = await adminPb();
      const p = await pb.collection('playbooks').getOne(a.playbook).catch(() => null);
      if (!p || (p as any).firm !== c.user.firm) throw new HttpError(404, 'Playbook not found');
    }
    const r = await quick<{ document: any; findings: any[]; truncated: boolean; playbook: string | null }>('review', c.user, {
      matter: m?.id, title: a.title || 'Document', text: a.text, playbook: a.playbook, focus: a.focus, surface: SURFACE,
    });
    const findings = r.findings || [];
    const text = [
      `Review of "${a.title || 'Document'}"${r.playbook ? ` against ${r.playbook}` : ''}${m ? ` · ${m.name}` : ''}: ${findings.length} finding${findings.length === 1 ? '' : 's'}${r.truncated ? ' (document truncated)' : ''}`,
      '',
      ...findings.map((f, i) => `${i + 1}. [${f.severity}] ${f.title}${f.locator ? ` (${f.locator})` : ''}${f.needs_judgment ? ' — needs lawyer judgment' : ''}\n   ${clip(f.analysis, 500)}${f.recommendation ? `\n   Recommendation: ${clip(f.recommendation, 300)}` : ''}${f.quote ? `\n   ${f.verified ? '✓' : '⚠ unverified'} "${clip(f.quote, 300)}"` : ''}`),
    ].join('\n');
    return { result: ok(text, { matter: m?.id || null, playbook: r.playbook, truncated: r.truncated, findings }), matter: m?.id, summary: `Reviewed "${clip(a.title || 'document', 80)}" (${findings.length} findings)` };
  }));

  // ── draft ────────────────────────────────────────────────────────────────
  server.registerTool('draft', {
    title: 'Draft with Nyaya Setu',
    description: 'Nyaya Setu drafts a clause, email, memo section or document from an instruction, using the matter\'s deal facts when a matter is given. Returns the draft with Nyaya Setu\'s notes. Nothing is sent or filed: the lawyer reviews and uses it.',
    inputSchema: {
      instruction: z.string().min(5).max(8000),
      matter: matterArg.optional(),
      context: z.string().max(60000).optional().describe('Facts or text to draft from'),
      template: z.string().max(60000).optional().describe('Precedent or template to follow'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, tool<{ instruction: string; matter?: string; context?: string; template?: string }>('draft', 'lisa:ask', async (a) => {
    const m = a.matter ? await matterFor(c, a.matter) : null;
    const r = await quick<{ title: string; text: string; notes: string[] }>('draft', c.user, { matter: m?.id, instruction: a.instruction, context: a.context, template: a.template, surface: SURFACE });
    const text = `# ${r.title}\n\n${r.text}${(r.notes || []).length ? `\n\n---\nLisa's notes\n${r.notes.map((n) => `- ${n}`).join('\n')}` : ''}`;
    return { result: ok(text, { matter: m?.id || null, title: r.title, text: r.text, notes: r.notes || [] }), matter: m?.id, summary: `Drafted "${clip(r.title, 80)}"` };
  }));

  // ── propose_objective ────────────────────────────────────────────────────
  server.registerTool('propose_objective', {
    title: 'Propose an objective',
    description: 'Gives Nyaya Setu a new objective for a matter (e.g. "Change-of-control consents across the data room"). Nyaya Setu compiles a typed, policy-checked plan within about a minute, but nothing runs until a lawyer approves the plan in Nyaya Setu. This tool cannot approve plans, resolve judgment calls or approve/send anything. Partners, associates and admins only.',
    inputSchema: { matter: matterArg, objective: z.string().min(8).max(4000) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, tool<{ matter: string; objective: string }>('propose_objective', 'lisa:objective', async ({ matter: ref, objective }) => {
    const m = await matterFor(c, ref, { roles: ['partner', 'associate', 'admin'] });
    if (m.status === 'archived') throw new HttpError(409, 'This matter is archived. A partner can restore it in Nyaya Setu before Nyaya Setu takes on new work.');
    const pb = await adminPb();
    const busy = await pb.collection('plans').getList(1, 1, { filter: pb.filter('matter = {:m} && kind = "objective" && (status = "compiling" || status = "running" || status = "approved")', { m: m.id }) });
    if (busy.items.length) throw new HttpError(409, 'Nyaya Setu is already working on a plan for this matter. Pause or finish it in Nyaya Setu first.');
    const proposed = await pb.collection('plans').getFullList({ filter: pb.filter('matter = {:m} && status = "proposed"', { m: m.id }) });
    for (const p of proposed) await pb.collection('plans').update(p.id, { status: 'cancelled' });
    const plan = await pb.collection('plans').create({ matter: m.id, kind: 'objective', objective, status: 'compiling', requested_by: c.user.id, version: 0 });
    await pb.collection('matters').update(m.id, { objective, lisa_state: 'planning', lisa_note: 'Drafting a plan for your objective', last_activity: new Date().toISOString() });
    await audit({ firm: c.user.firm, matter: m.id, actor: c.user, actorType: 'integration', actorLabel: via(c), type: 'objective.set', summary: `Objective: ${objective}`, resourceType: 'plan', resourceId: plan.id });
    const url = `${origin}/matters/${m.id}`;
    return {
      result: ok(`Objective set on ${m.name}. Nyaya Setu is compiling a plan (about a minute). It will not run until a lawyer approves it in Nyaya Setu: ${url}`, { matter: m.id, plan: plan.id, status: 'compiling', approve_at: url }),
      matter: m.id, summary: `Proposed objective "${clip(objective, 100)}"`, resourceType: 'plan', resourceId: plan.id,
    };
  }));

  // ── list_work_product ────────────────────────────────────────────────────
  server.registerTool('list_work_product', {
    title: 'List work product',
    description: 'Work product Nyaya Setu and the team produced (diligence memos, consent matrices, issue registers, review packs, email drafts, change reports) with status and citation verification counts. Filter by matter, kind or status.',
    inputSchema: {
      matter: matterArg.optional(),
      kind: z.string().max(40).optional().describe('e.g. diligence_memo, consent_matrix, issue_register, review_pack, email_draft, change_report'),
      status: z.enum(['draft', 'in_review', 'approved', 'delivered', 'superseded']).optional(),
    },
    annotations: read,
  }, tool<{ matter?: string; kind?: string; status?: string }>('list_work_product', 'matters:read', async (a) => {
    const pb = await adminPb();
    const matters: MatterRecord[] = a.matter ? [await matterFor(c, a.matter)] : await callerMatters(c);
    if (!matters.length) return { result: ok('You are not staffed on any matters.', { work_product: [] }), summary: 'Listed work product (none)' };
    const names = Object.fromEntries(matters.map((m) => [m.id, m.name]));
    // One clause per matter is too long a filter for PocketBase past ~100 matters: ask by team, trim to `names` below.
    const parts = [a.matter ? pb.filter('matter = {:m}', { m: matters[0].id }) : pb.filter('matter.firm = {:f} && matter.team.id ?= {:u}', { f: c.user.firm, u: c.user.id })];
    if (a.kind) parts.push(pb.filter('kind = {:k}', { k: a.kind }));
    parts.push(a.status ? pb.filter('status = {:s}', { s: a.status }) : 'status != "superseded"');
    const list = await pb.collection('work_products').getList<WorkProductRecord>(1, 50, { filter: parts.join(' && '), sort: '-updated', fields: 'id,matter,kind,title,status,version,citations_total,citations_verified,updated' });
    const rows = list.items.filter((w) => w.matter in names).map((w) => ({ id: w.id, matter: w.matter, matter_name: names[w.matter] || '', kind: w.kind, title: w.title, status: w.status, version: w.version, citations_total: w.citations_total, citations_verified: w.citations_verified, updated: day(w.updated), url: `${origin}/work/${w.id}` }));
    const text = rows.length
      ? rows.map((r) => `• ${r.title} — ${r.kind.replace(/_/g, ' ')} · ${r.status.replace('_', ' ')} · v${r.version}\n  ${r.matter_name} · ${r.citations_verified}/${r.citations_total} citations verified · id ${r.id}`).join('\n')
      : 'No work product matches.';
    return { result: ok(text, { work_product: rows }), matter: a.matter ? matters[0].id : undefined, summary: `Listed ${rows.length} work products` };
  }));

  // ── get_work_product ─────────────────────────────────────────────────────
  server.registerTool('get_work_product', {
    title: 'Get work product',
    description: 'The full text of a work product as markdown, with numbered citations and the list of cited evidence (document, § locator, verification).',
    inputSchema: { id: z.string().min(1).describe('Work product id from list_work_product') },
    annotations: read,
  }, tool<{ id: string }>('get_work_product', 'matters:read', async ({ id }) => {
    const pb = await adminPb();
    const w = await pb.collection('work_products').getOne<WorkProductRecord>(id).catch(() => null);
    if (!w) throw new HttpError(404, 'Work product not found');
    const m = await matterFor(c, w.matter);
    const ids: string[] = [];
    const body = String(w.content || '').replace(/\[\[E:([a-z0-9]+)\]\]/g, (_, e: string) => {
      let n = ids.indexOf(e);
      if (n < 0) { ids.push(e); n = ids.length - 1; }
      return `[${n + 1}]`;
    });
    // A long memo cites hundreds of ids: asked in chunks of 50.
    const ev = await listIn<EvidenceRecord>(pb, 'evidence', 'id', ids, { where: pb.filter('matter = {:m}', { m: m.id }), expand: 'source' });
    const cites = ids.map((e, i) => {
      const x = ev.find((r) => r.id === e);
      return { n: i + 1, evidence: e, document: x?.expand?.source?.title || '', locator: x?.locator || '', verified: !!x?.verified, match: x?.match || 'unverified', quote: clip(x?.quote, 300) };
    });
    const text = `# ${w.title}\n${m.name} · ${w.kind.replace(/_/g, ' ')} · ${w.status.replace('_', ' ')} · v${w.version}\n\n${body || (w.data?.rows ? '```json\n' + JSON.stringify(w.data.rows.slice(0, 50), null, 1) + '\n```' : '(no text content)')}${cites.length ? '\n\n---\nCitations\n' + cites.map((x) => `[${x.n}] ${x.document} ${x.locator} — ${x.verified ? `verified (${x.match})` : 'unverified'}`).join('\n') : ''}`;
    return {
      result: ok(text, { id: w.id, matter: m.id, title: w.title, kind: w.kind, status: w.status, version: w.version, content: body, citations: cites, url: `${origin}/work/${w.id}` }),
      matter: m.id, summary: `Read work product "${clip(w.title, 80)}"`, resourceType: 'work_product', resourceId: w.id,
    };
  }));

  // ── search / fetch (OpenAI deep-research connector contract) ─────────────
  const docUrl = (matter: string, source: string) => `${origin}/matters/${matter}?tab=documents&doc=${source}`;
  const issueUrl = (matter: string, issue: string) => `${origin}/matters/${matter}?tab=issues&issue=${issue}`;
  const asJson = (obj: Record<string, unknown>): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], structuredContent: obj });

  server.registerTool('search', {
    title: 'Search Nyaya Setu',
    description: 'Searches every matter you are staffed on: document passages (ids "src:<sourceId>#<start>-<end>") and issues Nyaya Setu found (ids "issue:<id>"). Returns {results:[{id,title,url}]}. Use fetch(id) for the full text with verified quotes.',
    inputSchema: { query: z.string().min(1).max(500).describe('What to look for') },
    annotations: read,
  }, tool<{ query: string }>('search', 'matters:read', async ({ query }) => {
    const matters = await callerMatters(c);
    const pb = await adminPb();
    const results: { id: string; title: string; url: string }[] = [];
    const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2).slice(0, 6);
    for (const m of matters) {
      // Issues: title/description/section match on any meaningful word.
      if (words.length) {
        const issues = await pb.collection('issues').getList<IssueRecord>(1, 8, {
          filter: pb.filter('matter = {:m} && status != "superseded" && status != "dismissed"', { m: m.id }) + ' && (' +
            words.map((w) => pb.filter('(title ~ {:w} || description ~ {:w} || section ~ {:w} || counterparty ~ {:w})', { w })).join(' || ') + ')',
          sort: '-created', fields: 'id,title,severity,section',
        });
        for (const i of issues.items) results.push({ id: `issue:${i.id}`, title: `[${m.name}] Issue (${i.severity}): ${i.title}${i.section ? ` ${i.section}` : ''}`, url: issueUrl(m.id, i.id) });
      }
      // Passages: the engine's retrieval (only when the caller may ask Nyaya Setu).
      if (c.scopes.includes('lisa:ask')) {
        const r = await quick<{ results: { source: string; document: string; locator: string; start: number; end: number }[] }>('search', c.user, { matter: m.id, query, limit: 6, surface: SURFACE }).catch(() => ({ results: [] }));
        for (const p of r.results || []) results.push({ id: `src:${p.source}#${p.start}-${p.end}`, title: `[${m.name}] ${p.document} ${p.locator}`, url: docUrl(m.id, p.source) });
      }
    }
    return { result: asJson({ results }), summary: `Searched "${clip(query, 80)}" (${results.length} results)` };
  }));

  server.registerTool('fetch', {
    title: 'Fetch a Nyaya Setu result',
    description: 'Fetches one search result by id: a document passage ("src:<sourceId>#<start>-<end>") with its § locator, or an issue ("issue:<id>") with analysis, recommendation and verified quotes. Returns {id,title,text,url,metadata}.',
    inputSchema: { id: z.string().min(3).max(200).describe('An id returned by search') },
    annotations: read,
  }, tool<{ id: string }>('fetch', 'matters:read', async ({ id }) => {
    const pb = await adminPb();
    const src = /^src:([a-z0-9]{15})#(\d+)-(\d+)$/.exec(id);
    const iss = /^issue:([a-z0-9]{15})$/.exec(id);
    if (src) {
      const [, sourceId, s, e] = src;
      const source = await pb.collection('sources').getOne<any>(sourceId).catch(() => null);
      if (!source) throw new HttpError(404, 'Source not found');
      const m = await matterFor(c, source.matter);
      const st = await pb.collection('source_texts').getFirstListItem<any>(pb.filter('source = {:s}', { s: sourceId })).catch(() => null);
      if (!st) throw new HttpError(404, 'Source text not available');
      const full: string = st.text || '';
      const start = Math.max(0, Math.min(Number(s), full.length));
      const end = Math.max(start, Math.min(Number(e), full.length));
      const segs: any[] = st.segments || [];
      const seg = segs.find((g) => g.start <= start && g.end >= start) || null;
      // Widen to the surrounding segments for context (≤ ~6k chars).
      const from = Math.max(0, Math.min(start, seg?.start ?? start) - 1500);
      const to = Math.min(full.length, Math.max(end, seg?.end ?? end) + 1500);
      const text = `${source.title}${seg?.locator ? ` ${seg.locator}` : ''}\n\n${from > 0 ? '…' : ''}${full.slice(from, to)}${to < full.length ? '…' : ''}`;
      const obj = {
        id, title: `${source.title}${seg?.locator ? ` ${seg.locator}` : ''}`, text, url: docUrl(m.id, sourceId),
        metadata: { matter: m.name, matter_id: m.id, source: sourceId, document: source.title, doc_type: source.doc_type || null, locator: seg?.locator || null, page: seg?.page ?? null, start, end, content_hash: source.content_hash || null, version: source.version || null },
      };
      return { result: asJson(obj), matter: m.id, summary: `Fetched passage from "${clip(source.title, 80)}"`, resourceType: 'source', resourceId: sourceId };
    }
    if (iss) {
      const issue = await pb.collection('issues').getOne<IssueRecord>(iss[1]).catch(() => null);
      if (!issue) throw new HttpError(404, 'Issue not found');
      const m = await matterFor(c, issue.matter);
      const ev = await pb.collection('evidence').getFullList<EvidenceRecord>({ filter: pb.filter('issue = {:i}', { i: issue.id }), expand: 'source', sort: '-verified,created' });
      const text = [
        `${issue.title} [${issue.severity}, ${issue.status.replace('_', ' ')}]${issue.section ? ` ${issue.section}` : ''}${issue.counterparty ? ` · ${issue.counterparty}` : ''}`,
        issue.description && `\n${issue.description}`,
        issue.deviation && `\nDeviation from playbook: ${issue.deviation}`,
        issue.recommendation && `\nRecommendation: ${issue.recommendation}`,
        issue.action_required && `\nAction required: ${issue.action_required}`,
        (issue.readings || []).length ? '\nCompeting readings (a lawyer decides in Nyaya Setu):\n' + (issue.readings || []).map((r) => `- ${r.label}: ${r.reading} Consequence: ${r.consequence}`).join('\n') : '',
        ev.length ? '\nEvidence:\n' + ev.map((x, n) => `[${n + 1}] ${x.verified ? `verified (${x.match})` : 'UNVERIFIED'} · ${x.expand?.source?.title || ''} ${x.locator}${x.page ? ` p.${x.page}` : ''}\n"${x.quote}"`).join('\n') : '',
      ].filter(Boolean).join('\n');
      const obj = {
        id, title: `${issue.title}${issue.section ? ` (${issue.section})` : ''}`, text, url: issueUrl(m.id, issue.id),
        metadata: {
          matter: m.name, matter_id: m.id, severity: issue.severity, status: issue.status, topic: issue.topic, section: issue.section, counterparty: issue.counterparty, consent_required: issue.consent_required,
          evidence: ev.map((x) => ({ document: x.expand?.source?.title || '', locator: x.locator, page: x.page || null, quote: x.quote, verified: x.verified, match: x.match, authority_type: x.authority_type })),
        },
      };
      return { result: asJson(obj), matter: m.id, summary: `Fetched issue "${clip(issue.title, 80)}"`, resourceType: 'issue', resourceId: issue.id };
    }
    throw new HttpError(400, 'Unknown id. Use an id returned by search ("src:…#start-end" or "issue:…").');
  }));

  return server;
}
