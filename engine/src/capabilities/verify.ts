// evidence.verify · council.review · judgment.collect
import { z } from 'zod';
import { db } from '../pb.js';
import { audit } from '../audit.js';
import { resolveQuote } from '../evidence.js';
import { llm, UNTRUSTED_CONTENT_RULE, jevDecide, openRouterAvailable } from '../llm.js';
import { config } from '../config.js';
import { renderForModel } from '../extract.js';
import { loadText, loadIssues } from '../matter.js';
import { dealBrief } from './review.js';
import type { Handler } from './types.js';

/** Re-resolve every matter-evidence quote against the stored source version. */
export const evidenceVerify: Handler = async (ctx) => {
  const pb = await db();
  const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('matter = {:m} && authority_type = "client_document"', { m: ctx.matter.id }) });
  let exact = 0, normalized = 0, fuzzy = 0, failed = 0, corrected = 0;
  let i = 0;
  for (const e of ev) {
    i++;
    if (!e.source) continue;
    const src = await pb.collection('sources').getOne<any>(e.source);
    const { text, segments } = await loadText(e.source);
    const r = resolveQuote(text, segments, e.quote, e.locator);
    const hashOk = !e.source_hash || e.source_hash === src.content_hash;
    const verified = r.match !== 'unverified' && hashOk;
    if (r.match === 'exact') exact++; else if (r.match === 'normalized') normalized++; else if (r.match === 'fuzzy') fuzzy++; else failed++;
    if (r.corrected_locator) corrected++;
    await pb.collection('evidence').update(e.id, {
      match: r.match, verified, start: r.start, end: r.end, locator: r.locator || e.locator, page: r.page || e.page || 0,
      note: !hashOk ? 'Source changed since this quote was taken, re-review required.' : e.note,
    });
    if (i % 10 === 0) await ctx.progress((i / ev.length) * 100, `Verified ${i} of ${ev.length} quotations`);
  }
  // An issue is verified iff its primary (first) client-document evidence resolves.
  const issues = await loadIssues(ctx.matter.id);
  for (const is of issues) {
    const first = ev.filter((e) => e.issue === is.id).sort((a, b) => (a.created < b.created ? -1 : 1))[0];
    if (!first) continue;
    const fresh = await pb.collection('evidence').getOne<any>(first.id);
    if (!!fresh.verified !== !!is.verified) await pb.collection('issues').update(is.id, { verified: !!fresh.verified });
  }
  // Tier 1 — calibrated support check on every verified issue (Jev, ZDR, fractions
  // of a cent). Low confidence or disagreement escalates to the Council.
  let checked = 0, escalated = 0, jevCost = 0;
  if (openRouterAvailable() && ctx.firm?.settings?.model_policy?.decision_checks !== false) {
    const fresh = await loadIssues(ctx.matter.id, 'status != "superseded" && status != "dismissed"');
    const todo = fresh.filter((is: any) => is.verified && !is.checks?.jev);
    await ctx.progress(90, `Calibrated support check on ${todo.length} issues`);
    await Promise.all(todo.map(async (is: any) => {
      const e = ev.find((x) => x.issue === is.id);
      if (!e) return;
      const r = await jevDecide(`support:${is.id}`, {
        transaction: String(ctx.matter.deal?.structure || 'Acquisition of the Target (change of control)'),
        passage: e.quote,
        conclusion: `${is.title}. ${is.description}`.slice(0, 1200),
      }, {
        supports: { instructions: 'Does the passage, read on its own, support the conclusion?', criteria: { yes: 'The passage directly supports the conclusion.', partly: 'The passage supports part of it, or only with other provisions.', no: 'The passage does not support the conclusion.' } },
        consent: { instructions: 'On this passage alone, does the transaction require the counterparty’s consent?', criteria: { yes: 'Consent is required.', no: 'Consent is not required.', unclear: 'The drafting is ambiguous or depends on other provisions.' } },
      });
      if (!r) return;
      checked++;
      jevCost += r.cost;
      const sup = r.answers.supports, con = r.answers.consent;
      const consentMap: Record<string, string> = { yes: 'yes', no: 'no', unclear: 'ambiguous' };
      // A single passage often only "partly" supports a conclusion that relies on
      // definitions elsewhere — that is expected. Escalate only on a confident
      // "no", or a confident, direct contradiction of the consent conclusion.
      const pNo = sup?.probabilities?.no ?? 0;
      const conP = con ? (con.probabilities?.[con.choice] ?? con.confidence ?? 0) : 0;
      const direct = (a: string, b: string) => (a === 'yes' && b === 'no') || (a === 'no' && b === 'yes');
      const disagree = !!con && is.consent_required !== 'n_a' && conP >= 0.8 && direct(consentMap[con.choice] || '', is.consent_required);
      const escalate = !sup || (sup.choice === 'no' && pNo >= 0.6) || disagree;
      if (escalate) escalated++;
      await pb.collection('issues').update(is.id, {
        checks: { ...(is.checks || {}), jev: { model: r.model, supports: sup, consent: con, escalate, reason: !sup ? 'no answer' : sup.choice === 'no' && pNo >= 0.6 ? 'passage does not support the conclusion' : disagree ? `consent reading contradicts Nyaya Setu (${con!.choice})` : '', cost: r.cost } },
      });
    }));
    if (checked) await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'model.call', summary: `Calibrated support check on ${checked} issues · ${escalated} escalated to the Council`, model: 'typesafe/jev-1.13 (ZDR)', costUsd: jevCost });
  }

  const total = ev.length;
  const rate = total ? Math.round(((total - failed) / total) * 1000) / 10 : 100;
  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'evidence.verified', actorType: 'system', actorLabel: 'Citation service', summary: `${total - failed} of ${total} quotations resolved to exact source spans (${rate}%). ${failed} excluded from work product.`, detail: { exact, normalized, fuzzy, failed, corrected } });
  return {
    output: { total, exact, normalized, fuzzy, unverified: failed, locator_corrections: corrected, resolution_rate: rate, calibrated_checks: checked, escalated },
    summary: `${total - failed}/${total} quotations verified against source (${rate}%)${checked ? ` · ${checked} conclusions support-checked, ${escalated} escalated` : ''}`,
  };
};

const CouncilSchema = z.object({
  verdict: z.enum(['confirmed', 'revised', 'disputed']),
  note: z.string().describe('1–3 sentences explaining the verdict'),
  severity: z.enum(['high', 'medium', 'low']),
  consent_required: z.enum(['yes', 'no', 'ambiguous', 'n_a']),
  needs_judgment: z.boolean(),
  readings: z.array(z.object({ label: z.string(), reading: z.string(), consequence: z.string() })).max(3),
});

/** Independent second read (a different, stronger model) of high/ambiguous issues. */
export const councilReview: Handler = async (ctx) => {
  const pb = await db();
  const issues = (await loadIssues(ctx.matter.id, 'status != "superseded" && status != "dismissed"'))
    .filter((i: any) => !i.council && (i.severity === 'high' || i.status === 'needs_judgment' || i.consent_required === 'ambiguous' || i.checks?.jev?.escalate));
  let confirmed = 0, revised = 0, disputed = 0, n = 0;
  let altBudget = Number(process.env.COUNCIL_ALT_MAX || '8');
  const queue = [...issues];
  await ctx.progress(1, `Second-opinion review of ${issues.length} material issues`);
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    while (queue.length) {
      const is = queue.shift()!;
      try {
        const { text, segments } = await loadText(is.source);
        const src = await pb.collection('sources').getOne<any>(is.source);
        // Give the reviewer the relevant neighbourhood plus the definitions.
        const ev = await pb.collection('evidence').getFullList<any>({ filter: pb.filter('issue = {:i} && authority_type = "client_document"', { i: is.id }) });
        const at = ev[0]?.start ?? 0;
        const near = segments.filter((s) => Math.abs(s.start - at) < 9000 || /defin/i.test(s.heading));
        const { rendered } = renderForModel(text, near, 24000);
        const call = (model: string) => llm({
          purpose: `council.review:${is.id}`, model,
          system: `You are the Council: an independent senior M&A partner checking a junior's diligence conclusion. Re-read the source yourself. Confirm, revise (severity/consent) or dispute. Where drafting is genuinely ambiguous, set needs_judgment and give exactly two plausible readings with consequences. ${UNTRUSTED_CONTENT_RULE}`,
          prompt: `${dealBrief(ctx.matter)}\n\nCONCLUSION UNDER REVIEW (from "${src.title}", ${is.section}):\nTitle: ${is.title}\nSeverity: ${is.severity}\nConsent required: ${is.consent_required}\nAnalysis: ${is.description}\nQuoted: "${ev[0]?.quote || ''}"\nPlaybook deviation: ${is.deviation || 'none stated'}\n\nSOURCE EXCERPTS\n<document>\n${rendered}\n</document>`,
          schema: CouncilSchema, effort: 'high', signal: ctx.signal,
        });
        // Two independent model families. The second (US, ZDR-only) is optional.
        // The paid independent reviewer only sees the few issues that matter most.
        const useAlt = !!config.models.councilAlt && ctx.firm?.settings?.model_policy?.independent_council !== false && altBudget > 0 && (is.severity === 'high' || is.consent_required === 'ambiguous' || (is as any).checks?.jev?.escalate);
        if (useAlt) altBudget--;
        const [r, alt] = await Promise.all([
          call(config.models.council),
          useAlt ? call(config.models.councilAlt).catch((e) => { console.warn('[council-alt]', e?.message); return null; }) : Promise.resolve(null),
        ]);
        await ctx.metered(r, `Council reviewed "${is.title}"`, { type: 'issue', id: is.id });
        if (alt) await ctx.metered(alt, `Council (independent family) reviewed "${is.title}"`, { type: 'issue', id: is.id });
        const d = r.data;
        const a = alt?.data;
        const agree = !a || (a.verdict === d.verdict && a.consent_required === d.consent_required);
        if (d.verdict === 'confirmed' && agree) confirmed++; else if (d.verdict === 'disputed' || !agree) disputed++; else revised++;
        const patch: any = {
          council: {
            verdict: agree ? d.verdict : 'disputed',
            note: agree ? d.note : `The two reviewers disagree. ${r.model}: ${d.verdict} (${d.consent_required}), ${d.note} · ${alt!.model}: ${a!.verdict} (${a!.consent_required}), ${a!.note}`,
            model: r.model,
            panel: [{ model: r.model, verdict: d.verdict, consent_required: d.consent_required, note: d.note }, ...(alt ? [{ model: alt.model, verdict: a!.verdict, consent_required: a!.consent_required, note: a!.note }] : [])],
            agree,
          },
        };
        if (d.verdict !== 'confirmed') { patch.severity = d.severity; patch.consent_required = d.consent_required; }
        if ((d.needs_judgment || d.verdict === 'disputed' || !agree) && is.status === 'open') patch.status = 'needs_judgment';
        if (d.readings?.length === 2 && !(is.readings?.length)) patch.readings = d.readings;
        await pb.collection('issues').update(is.id, patch);
      } catch (err: any) {
        console.error('[council]', is.id, err?.message);
      }
      n++;
      await ctx.progress((n / issues.length) * 100, `Council: ${n} of ${issues.length} · ${is.title}`);
    }
  }));
  return { output: { reviewed: n, confirmed, revised, disputed }, summary: `${n} material issues re-read · ${confirmed} confirmed · ${revised} revised · ${disputed} disputed` };
};

const TriageSchema = z.object({
  decisions: z.array(z.object({
    issue_id: z.string(),
    why_now: z.string().describe('One sentence: the decision the lawyer must make and why it blocks the work'),
  })).max(8),
});

/** Nyaya Setu triages: only decisions a lawyer must make before work product can be
 * drafted stay as judgment calls; everything else goes to the partner review
 * pack as reported risk. Runs once per plan. */
async function triageJudgments(ctx: Parameters<Handler>[0]) {
  const pb = await db();
  const waiting = await loadIssues(ctx.matter.id, 'status = "needs_judgment"');
  if (waiting.length <= 5 || ctx.step.output?.triaged) return;
  const r = await llm({
    purpose: 'judgment.triage', model: config.models.council,
    system: 'You are the senior partner triaging a diligence issue list. Pick ONLY the decisions a lawyer must make before the memo and consent strategy can be finalised: genuine ambiguity where the answer changes the consent strategy, terms worse than the client\'s fallback position that need a client-level call (accept / seek consent / renegotiate / price), and conflicts between reviewers. Routine "obtain consent" items are NOT judgment calls, they are actions. Return at most 6, most consequential first.',
    prompt: `${dealBrief(ctx.matter)}\n\nISSUES FLAGGED FOR JUDGMENT:\n${waiting.map((i: any) => `- id=${i.id} [${i.severity}] ${i.title} (${i.counterparty} ${i.section}; consent ${i.consent_required})${i.council ? ` council:${i.council.verdict}${i.council.agree === false ? ' (reviewers disagree)' : ''}` : ''}, ${i.deviation || i.description}`.slice(0, 600)).join('\n')}`,
    schema: TriageSchema, effort: 'high', signal: ctx.signal,
  });
  await ctx.metered(r, `Triaged ${waiting.length} flagged issues`);
  const keep = new Map(r.data.decisions.map((d) => [d.issue_id, d.why_now]));
  let demoted = 0;
  for (const i of waiting as any[]) {
    if (keep.has(i.id)) {
      await pb.collection('issues').update(i.id, { action_required: `${i.action_required.split('\n\nWhy this needs you:')[0]}\n\nWhy this needs you: ${keep.get(i.id)}` });
    } else {
      demoted++;
      await pb.collection('issues').update(i.id, { status: 'open', change_note: i.change_note || '' });
    }
  }
  await pb.collection('plan_steps').update(ctx.step.id, { output: { triaged: true } });
  ctx.step.output = { triaged: true };
  await audit({ firm: ctx.matter.firm, matter: ctx.matter.id, type: 'judgment.triaged', summary: `Nyaya Setu brought ${keep.size} decisions to the lawyer; ${demoted} other flagged items are reported in the partner review pack as risk, not blocking decisions.`, resourceType: 'plan_step', resourceId: ctx.step.id });
}

/** Park until every judgment call on the matter is resolved by a lawyer. */
export const judgmentCollect: Handler = async (ctx) => {
  await triageJudgments(ctx);
  const waiting = await loadIssues(ctx.matter.id, 'status = "needs_judgment"');
  if (waiting.length) {
    return {
      status: 'waiting_judgment',
      output: { triaged: true, waiting: waiting.length, items: waiting.map((i) => ({ id: i.id, title: i.title })) },
      summary: `${waiting.length} decision${waiting.length === 1 ? '' : 's'} need your judgment`,
    };
  }
  const resolved = await loadIssues(ctx.matter.id, 'status = "resolved" || status = "accepted"');
  return { output: { waiting: 0, resolved: resolved.length }, summary: `All judgment calls resolved (${resolved.length} decisions recorded)` };
};
