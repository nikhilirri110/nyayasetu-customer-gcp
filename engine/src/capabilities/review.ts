// diligence.review — clause & risk review of each contract against the
// client playbook, producing evidence-linked issues. Every quote the model
// proposes is resolved deterministically against the source before it counts.
import { z } from 'zod';
import { db } from '../pb.js';
import { memoryBrief } from '../memory.js';
import { notesBrief } from '../notes.js';
import { llm, UNTRUSTED_CONTENT_RULE } from '../llm.js';
import { config } from '../config.js';
import { COUNTRY } from '../country.js';
import { renderForModel } from '../extract.js';
import { resolveQuote } from '../evidence.js';
import { loadSources, loadText, loadPlaybook, loadIssues, type Matter, type Source } from '../matter.js';
import { audit } from '../audit.js';
import type { Handler, StepCtx } from './types.js';

export const TOPICS = [
  'change_of_control', 'assignment', 'consent', 'termination', 'termination_fee', 'exclusivity', 'non_compete',
  'ip_ownership', 'indebtedness', 'employment', 'real_estate', 'litigation', 'regulatory', 'mfn', 'liability', 'other',
] as const;

export const TOPIC_LABEL: Record<string, string> = {
  change_of_control: 'Change of control', assignment: 'Assignment', consent: 'Consent', termination: 'Termination rights',
  termination_fee: 'Termination fee', exclusivity: 'Exclusivity', non_compete: 'Non-compete', ip_ownership: 'IP ownership',
  indebtedness: 'Indebtedness', employment: 'Employment / CoC payments', real_estate: 'Real estate', litigation: 'Litigation',
  regulatory: 'Regulatory', mfn: 'MFN', liability: 'Liability', other: 'Other',
};

const Quote = z.object({
  segment_id: z.string().describe('The ⟦sNN …⟧ marker id of the paragraph the quote comes from'),
  locator: z.string().describe('Section address as shown in the marker, e.g. §11.2(a)'),
  quote: z.string().describe('VERBATIM contiguous text copied exactly from that paragraph, 8–70 words, no ellipses'),
});

export const ReviewSchema = z.object({
  document: z.object({
    doc_type: z.string().describe('e.g. "Master Services Agreement", "Credit Agreement", "Office Lease"'),
    counterparty: z.string().describe('The party other than the Target (or the lender/landlord); empty if none'),
    governing_law: z.string(),
    summary: z.string().describe('Two sentences a partner would want'),
  }),
  findings: z.array(z.object({
    topic: z.enum(TOPICS),
    title: z.string().describe('≤ 12 words, lawyer style, e.g. "Consent required on change of control"'),
    severity: z.enum(['high', 'medium', 'low']),
    consent_required: z.enum(['yes', 'no', 'ambiguous', 'n_a']),
    counterparty: z.string(),
    evidence: Quote,
    supporting: z.array(Quote).max(2).describe('Optional: e.g. the definition of "Change of Control" the clause relies on'),
    analysis: z.string().describe('2–4 sentences: what the clause does in THIS deal and why it matters'),
    playbook_topic: z.string().describe('Which playbook topic applies ("" if none)'),
    playbook_quote: z.string().describe('VERBATIM text copied from the playbook position that applies ("" if none)'),
    deviation: z.string().describe('How the clause departs from the preferred/fallback position ("" if within playbook)'),
    recommendation: z.string(),
    action_required: z.string().describe('Concrete next action, e.g. "Obtain the counterparty consent in writing before signing"'),
    needs_judgment: z.boolean().describe('true only when a lawyer must decide: genuine ambiguity, conflict with the fallback position, or a playbook escalate-if rule is triggered'),
    judgment_reason: z.string(),
    readings: z.array(z.object({ label: z.string(), reading: z.string(), consequence: z.string() })).max(3)
      .describe('For ambiguous drafting: exactly two plausible readings; otherwise empty'),
    change: z.enum(['new', 'changed', 'unchanged', '']).describe('Only when prior issues are provided: how this compares'),
    change_note: z.string(),
  })),
  clean_topics: z.array(z.string()).describe('Playbook topics you checked and found no issue for'),
});
export type Review = z.infer<typeof ReviewSchema>;

export function dealBrief(m: Matter): string {
  const d = m.deal || {};
  // Non-transactional matters (litigation, immigration, advisory…) carry no deal terms.
  if (!d.buyer && !d.target) {
    const mm = m as any;
    return [
      `Matter: ${m.name} (${m.number}).`,
      (mm.practice || mm.matter_type) && `Practice: ${mm.practice || mm.matter_type}.`,
      d.client && `Our client: ${d.client}.`,
      mm.summary && `Background: ${String(mm.summary).slice(0, 1500)}`,
      m.objective && `Objective: ${m.objective}`,
      memoryBrief(m.memory),
      notesBrief(m.notes),
    ].filter(Boolean).join('\n');
  }
  return [
    `Matter: ${m.name} (${m.number}). Our client: ${d.buyer || 'the Buyer'} (buy-side).`,
    d.target && `Target: ${d.target}. Seller: ${d.seller || 'n/a'}.`,
    d.structure && `Structure: ${d.structure}.`,
    d.price && `Price: ${d.price}.`,
    d.signing_date && `Targeted signing: ${d.signing_date}.`,
    d.governing_law && `Transaction governing law: ${d.governing_law}.`,
    `Objective: ${m.objective}`,
    memoryBrief(m.memory),
    notesBrief(m.notes),
  ].filter(Boolean).join('\n');
}

export function playbookBrief(pb: any): string {
  if (!pb) return 'No client playbook on file, apply conservative market-standard buy-side positions.';
  const pos = (pb.positions || []) as any[];
  if (!pos.length) return pb.content?.slice(0, 20000) || '';
  return pos.map((p) => `• ${p.topic} [default severity ${p.severity}]\n  Preferred: ${p.preferred}\n  Fallback: ${p.fallback}\n  Escalate if: ${p.escalate}`).join('\n');
}

const SYSTEM = `You are Nyaya Setu, a meticulous senior M&A associate performing buy-side due diligence for ${COUNTRY.a} law firm. You review one document at a time against the client's playbook and report only issues that matter to THIS transaction.

Rules:
- Evidence is everything. For each finding copy the supporting text VERBATIM from one paragraph (contiguous words, same punctuation). Never paraphrase inside "quote". Use the paragraph's ⟦sNN §x⟧ marker for segment_id/locator.
- Distinguish carefully: a stock purchase or merger changes control of the Target but is not necessarily an "assignment". Anti-assignment clauses without change-of-control or "by operation of law" language are usually NOT triggered by a stock sale; "by operation of law" language creates genuine ambiguity (flag it with two readings).
- Severity follows the playbook's severity mapping and escalation rules. Termination fees, lender events of default, IP buyout rights, and single-trigger payments are typically high.
- needs_judgment = true only when a LAWYER must decide something before the work can proceed: (a) genuinely ambiguous drafting where two readings lead to different consent strategies, or (b) a term worse than the client's Fallback position that needs a client-level call (accept, seek consent, renegotiate, adjust price). A clear consent requirement is an ACTION ("obtain consent"), not a judgment call. Expect at most one or two per data room section; do not over-flag.
- If the document has nothing relevant, return an empty findings list. Do not invent facts or clauses.
${UNTRUSTED_CONTENT_RULE}`;

export async function reviewSource(ctx: Pick<StepCtx, 'matter' | 'metered' | 'signal'> & { stepId?: string; planId?: string }, source: Source, opts: { priorIssues?: any[]; playbook?: any; playbookSource?: { text: string; segments: any[]; id: string } | null } = {}) {
  const pb = await db();
  const { text, segments } = await loadText(source.id);
  const playbook = opts.playbook ?? (await loadPlaybook(ctx.matter));
  const windows: string[] = [];
  const max = Math.min(config.maxDocChars, 160000);
  let from = 0;
  while (from < segments.length) {
    const { rendered } = renderForModel(text, segments.slice(from), max);
    const count = (rendered.match(/^⟦/gm) || []).length || 1;
    windows.push(rendered);
    from += count;
    if (windows.length >= 4) break; // very large exhibits: first ~640k chars
  }

  const prior = (opts.priorIssues || []).map((i) => `- [${i.severity}] ${i.title} (${i.section}; consent: ${i.consent_required}), ${i.description?.slice(0, 200)}`).join('\n');
  const findings: Review['findings'] = [];
  let document: Review['document'] | null = null;
  for (let w = 0; w < windows.length; w++) {
    const prompt = `${dealBrief(ctx.matter)}

CLIENT PLAYBOOK POSITIONS
${playbookBrief(playbook)}
${prior ? `\nPRIOR ISSUES ALREADY ON THE REGISTER FOR THIS COUNTERPARTY (classify each finding's "change" relative to these; a clause that newly creates or tightens a requirement is "changed" or "new"):\n${prior}\n` : ''}
DOCUMENT: "${source.title}" (${source.filename}; folder ${source.folder || '-'}; version ${source.version || '1'})${windows.length > 1 ? `, part ${w + 1} of ${windows.length}` : ''}
<document>
${windows[w]}
</document>

Review this document for the transaction. Return the schema.`;
    const r = await llm({ purpose: `diligence.review:${source.id}`, model: config.models.review, system: SYSTEM, prompt, schema: ReviewSchema, effort: 'medium', signal: ctx.signal });
    await ctx.metered(r, `Reviewed ${source.title}${windows.length > 1 ? ` (part ${w + 1})` : ''}`, { type: 'source', id: source.id });
    document = document || r.data.document;
    findings.push(...r.data.findings);
  }

  // Persist: issues + evidence (resolved deterministically).
  const created: string[] = [];
  let verified = 0, unverified = 0;
  for (const f of findings) {
    const res = resolveQuote(text, segments, f.evidence.quote, f.evidence.locator);
    const key = `${source.id}:${f.topic}:${res.locator || f.evidence.locator}`;
    const existing = await pb.collection('issues').getList(1, 1, { filter: pb.filter('matter = {:m} && key = {:k}', { m: ctx.matter.id, k: key }) });
    if (existing.items.length) continue; // idempotent re-run
    const issue = await pb.collection('issues').create({
      matter: ctx.matter.id,
      source: source.id,
      plan: ctx.planId || '',
      step: ctx.stepId || '',
      key,
      topic: f.topic,
      title: f.title,
      description: f.analysis,
      severity: f.severity,
      status: f.needs_judgment ? 'needs_judgment' : 'open',
      consent_required: f.consent_required,
      counterparty: f.counterparty || document?.counterparty || source.counterparty || '',
      section: res.locator || f.evidence.locator,
      playbook_ref: f.playbook_topic,
      playbook_position: f.playbook_quote,
      deviation: f.deviation,
      recommendation: f.recommendation,
      action_required: f.action_required + (f.needs_judgment && f.judgment_reason ? `\n\nWhy this needs you: ${f.judgment_reason}` : ''),
      readings: f.readings?.length ? f.readings : null,
      change: f.change || (opts.priorIssues ? 'new' : ''),
      change_note: f.change_note || '',
      verified: res.match !== 'unverified',
    });
    created.push(issue.id);
    if (res.match === 'unverified') unverified++; else verified++;
    await pb.collection('evidence').create({
      matter: ctx.matter.id, issue: issue.id, source: source.id, source_hash: source.content_hash, version: source.version || '1',
      locator: res.locator || f.evidence.locator, page: res.page || 0, quote: res.match === 'unverified' ? f.evidence.quote : res.quote,
      start: res.start, end: res.end, match: res.match, authority_type: 'client_document', verified: res.match !== 'unverified',
      note: res.corrected_locator ? `Nyaya Setu cited ${f.evidence.locator}; the quote is actually in ${res.locator}, address corrected by the citation service.` : '',
    });
    for (const s of f.supporting || []) {
      const rs = resolveQuote(text, segments, s.quote, s.locator);
      await pb.collection('evidence').create({
        matter: ctx.matter.id, issue: issue.id, source: source.id, source_hash: source.content_hash, version: source.version || '1',
        locator: rs.locator || s.locator, page: rs.page || 0, quote: rs.match === 'unverified' ? s.quote : rs.quote,
        start: rs.start, end: rs.end, match: rs.match, authority_type: 'client_document', verified: rs.match !== 'unverified', note: 'Supporting provision',
      });
    }
    // Playbook position as firm/client standard evidence.
    if (f.playbook_quote && opts.playbookSource) {
      const rp = resolveQuote(opts.playbookSource.text, opts.playbookSource.segments, f.playbook_quote);
      if (rp.match !== 'unverified') {
        await pb.collection('evidence').create({
          matter: ctx.matter.id, issue: issue.id, source: opts.playbookSource.id, locator: rp.locator, quote: rp.quote,
          start: rp.start, end: rp.end, match: rp.match, authority_type: 'firm_precedent', verified: true, note: 'Client playbook position',
        });
      }
    }
  }

  await pb.collection('sources').update(source.id, {
    status: 'reviewed',
    doc_type: source.doc_type || document?.doc_type || '',
    counterparty: source.counterparty || document?.counterparty || '',
    summary: source.summary || document?.summary || '',
  });
  return { findings: findings.length, created: created.length, verified, unverified, document };
}

export async function playbookSourceFor(matterId: string) {
  const pbs = await loadSources(matterId, 'kind = "playbook"');
  if (!pbs[0]) return null;
  try {
    const t = await loadText(pbs[0].id);
    return { id: pbs[0].id, text: t.text, segments: t.segments };
  } catch { return null; }
}

export const diligenceReview: Handler = async (ctx) => {
  const params = ctx.step.params || {};
  let sources = (await loadSources(ctx.matter.id, 'kind != "playbook" && kind != "correspondence" && status != "failed" && status != "queued"'));
  if (Array.isArray(params.source_ids) && params.source_ids.length) sources = sources.filter((s) => params.source_ids.includes(s.id));
  else if (!params.force) sources = sources.filter((s) => s.status !== 'reviewed');
  if (Array.isArray(params.folders) && params.folders.length) sources = sources.filter((s) => params.folders.some((f: string) => s.folder.includes(f)));

  const playbook = await loadPlaybook(ctx.matter);
  const playbookSource = await playbookSourceFor(ctx.matter.id);
  const total = sources.length;
  let done = 0, issues = 0, verified = 0, unverified = 0;
  const perDoc: any[] = [];
  const pb = await db();
  await ctx.progress(1, total ? `Reviewing ${total} documents against the ${playbook?.name || 'client playbook'}` : 'No documents awaiting review');

  const queue = [...sources];
  const workers = Array.from({ length: Math.min(config.concurrency, queue.length) }, async () => {
    while (queue.length) {
      if (ctx.signal.aborted) return;
      const s = queue.shift()!;
      await pb.collection('sources').update(s.id, { status: 'reviewing' });
      let prior: any[] | undefined;
      if (params.compare_with_prior) {
        const cp = s.counterparty || '';
        const all = await loadIssues(ctx.matter.id, 'status != "superseded"');
        prior = all.filter((i) => i.source !== s.id && cp && i.counterparty && i.counterparty.toLowerCase().includes(cp.toLowerCase().split(' ')[0]));
      }
      try {
        const r = await reviewSource({ ...ctx, stepId: ctx.step.id, planId: ctx.plan.id }, s, { priorIssues: prior, playbook, playbookSource });
        issues += r.created; verified += r.verified; unverified += r.unverified;
        perDoc.push({ source: s.id, title: s.title, findings: r.created });
      } catch (err: any) {
        await pb.collection('sources').update(s.id, { status: 'indexed', error: String(err?.message || err).slice(0, 500) });
        perDoc.push({ source: s.id, title: s.title, error: String(err?.message || err).slice(0, 200) });
      }
      done++;
      await ctx.progress((done / total) * 100, `Reviewed ${done} of ${total} · ${issues} issues · ${s.title}`);
    }
  });
  await Promise.all(workers);

  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'review.completed', summary: `Reviewed ${done} documents; ${issues} issues (${verified} quotes verified, ${unverified} unverified)`, resourceType: 'plan_step', resourceId: ctx.step.id });
  const failedDocs = perDoc.filter((d) => d.error);
  if (failedDocs.length) {
    // Do not report success with documents unread. The runner retries (only the
    // unreviewed documents are picked up again) or pauses on capacity errors.
    throw new Error(`${failedDocs.length} document(s) could not be reviewed: ${failedDocs[0].error}`);
  }
  // After a resume this attempt may only cover the remainder — report plan totals.
  const planIssues = (await loadIssues(ctx.matter.id)).filter((i: any) => i.plan === ctx.plan.id).length;
  const reviewedNow = (await loadSources(ctx.matter.id, 'status = "reviewed"')).filter((s) => !params.source_ids || params.source_ids.includes(s.id)).length;
  return { output: { reviewed: reviewedNow, issues: planIssues, this_attempt: { reviewed: done, issues }, verified_quotes: verified, unverified_quotes: unverified, per_document: perDoc }, summary: `${reviewedNow} documents reviewed · ${planIssues} issues` };
};
