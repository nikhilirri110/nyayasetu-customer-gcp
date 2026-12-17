// memo.draft: the buy-side diligence memorandum. Drafted only from verified
// issues + lawyer decisions; every citation token must resolve or it is removed.
import { z } from 'zod';
import { db } from '../pb.js';
import { llm } from '../llm.js';
import { config } from '../config.js';
import { COUNTRY } from '../country.js';
import { CITATION_TOKEN } from '../evidence.js';
import { markdownToDocx, type CitationInfo } from '../docx.js';
import { loadIssues, loadSources, bySeverity } from '../matter.js';
import { dealBrief, TOPIC_LABEL } from './review.js';
import { saveWorkProduct } from './workproduct.js';
import type { Handler } from './types.js';

const MemoSchema = z.object({
  markdown: z.string().describe('The full memorandum in markdown'),
  open_points: z.array(z.string()).describe('Items the memo could not resolve'),
});

const SYSTEM = `You are Nyaya Setu, drafting a buy-side legal due diligence memorandum for partner review at ${COUNTRY.a} law firm. House style: crisp, decisive, no filler, defined terms capitalised, ${COUNTRY.spelling}.

Structure (markdown):
# Memorandum: Legal Due Diligence: <Target>
**To:** <partner> · **From:** Nyaya Setu, for <associate> · **Re:** <matter> · **Date:** <date> · **${COUNTRY.memoPrivilege}**
## 1. Executive summary (5–8 bullets: the few things that change price, structure, conditions or timeline)
## 2. Scope and basis (documents reviewed, playbook applied, what was NOT reviewed)
## 3. Key findings by category (### per category; for each issue: finding, consequence for the deal, recommendation)
## 4. Required third-party consents and notices (table: Counterparty | Agreement | Clause | Requirement | Action)
## 5. Decisions recorded by the deal team (use the lawyer resolutions exactly as given)
## 6. Recommended SPA protections and closing conditions
## 7. Open points

Citations: after every factual statement drawn from a document, append the provided evidence token exactly, e.g. [[E:abc123]]. Use ONLY tokens provided. Never cite unverified material; never invent clauses, parties, amounts or dates. Where a lawyer resolved an issue, reflect the decision and do not re-argue it.`;

export const memoDraft: Handler = async (ctx) => {
  const pb = await db();
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded" && status != "dismissed"')).sort(bySeverity);
  const sources = await loadSources(ctx.matter.id, 'kind != "playbook"');
  const srcMap = new Map(sources.map((s) => [s.id, s]));
  const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m} && verified = true', { m: ctx.matter.id }) });
  const allowed = new Map<string, CitationInfo>();
  const users = await pb.collection('users').getFullList<any>({ filter: pb.filter('firm = {:f}', { f: ctx.matter.firm }) });
  const partner = users.find((u) => u.id === ctx.matter.responsible_partner);
  const associate = users.find((u) => ctx.matter.team.includes(u.id) && u.role === 'associate');

  const lines: string[] = [];
  let excluded = 0;
  for (const i of issues) {
    if (!i.verified) { excluded++; continue; }
    const iev = ev.filter((e) => e.issue === i.id);
    const toks: string[] = [];
    for (const e of iev) {
      const s = srcMap.get(e.source);
      const label = e.authority_type === 'client_document' ? `${s?.title || 'Source'}, ${e.locator}` : e.authority_type === 'firm_precedent' ? `Client playbook, ${e.locator}` : e.citation || 'Authority';
      allowed.set(e.id, { id: e.id, label, quote: e.quote, verified: true });
      toks.push(`[[E:${e.id}]] (${label}: "${e.quote.slice(0, 160).replace(/\s+/g, ' ')}")`);
    }
    lines.push(`- ISSUE ${TOPIC_LABEL[i.topic] || i.topic} | ${i.severity.toUpperCase()} | ${i.title} | doc: ${srcMap.get(i.source)?.title} ${i.section} | consent: ${i.consent_required} | counterparty: ${i.counterparty}\n  analysis: ${i.description}\n  deviation: ${i.deviation || '-'}\n  recommendation: ${i.recommendation}\n  action: ${i.action_required.split('\n')[0]}${i.resolution ? `\n  LAWYER DECISION (${i.status}): ${i.resolution}` : i.status === 'needs_judgment' ? '\n  STATUS: awaiting lawyer judgment, present as open point' : ''}${i.change ? `\n  change: ${i.change} ${i.change_note}` : ''}\n  evidence tokens: ${toks.join(' ; ')}`);
  }
  await ctx.progress(10, `Drafting from ${lines.length} verified issues (${excluded} unverified excluded)`);

  const prompt = `${dealBrief(ctx.matter)}
Partner: ${partner?.name || 'Responsible partner'} · Associate: ${associate?.name || 'Deal associate'} · Date: ${new Date().toISOString().slice(0, 10)}
Documents reviewed (${sources.length}): ${sources.map((s) => s.title).join('; ')}

VERIFIED ISSUES (use only these):
${lines.join('\n')}

${ctx.step.params?.revision_note ? `
PARTNER INSTRUCTIONS FOR THIS REVISION (follow them): ${ctx.step.params.revision_note}
` : ''}
Draft the memorandum now.`;
  const r = await llm({ purpose: 'memo.draft', model: config.models.drafting, system: SYSTEM, prompt, schema: MemoSchema, effort: 'high', signal: ctx.signal });
  await ctx.metered(r, 'Drafted diligence memorandum');
  await ctx.progress(80, 'Checking every citation in the draft');

  // Citation invariant: strip any token that does not resolve.
  let total = 0, kept = 0;
  const markdown = r.data.markdown.replace(CITATION_TOKEN, (tok, id) => { total++; if (allowed.has(id)) { kept++; return tok; } return ''; });
  const bytes = await markdownToDocx(markdown, { title: `Diligence memorandum: ${ctx.matter.name}`, matter: `${ctx.matter.name} (${ctx.matter.number})`, cites: [...allowed.values()] });
  const wp = await saveWorkProduct(ctx, {
    kind: 'diligence_memo', title: `Legal due diligence memorandum: ${ctx.matter.deal?.target || ctx.matter.name}`, content: markdown,
    data: { open_points: r.data.open_points, excluded_unverified: excluded, stripped_citations: total - kept },
    citations_total: total, citations_verified: kept,
    file: { name: `${(ctx.matter.number || 'matter').replace(/[^\w-]+/g, '')}-diligence-memo.docx`, bytes },
  });
  return { output: { work_product: wp.id, citations: kept, stripped: total - kept, excluded_unverified: excluded, words: markdown.split(/\s+/).length }, summary: `Memo drafted · ${kept} citations, all resolving to source · ${excluded} unverified items excluded` };
};
