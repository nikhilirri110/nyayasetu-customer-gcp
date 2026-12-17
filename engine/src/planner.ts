// Planner: natural-language objective → typed plan (plan §9.2). The model
// proposes; the registry + policy engine dispose. Risk classes, approvals and
// idempotency keys are assigned deterministically after compilation.
import { z } from 'zod';
import { db } from './pb.js';
import { llm } from './llm.js';
import { config } from './config.js';
import { COUNTRY } from './country.js';
import { CAPABILITIES, CAP } from './registry.js';
import { decide } from './policy.js';
import { audit } from './audit.js';
import { loadMatter, loadFirm, loadSources, loadIssues, setLisa } from './matter.js';
import { dealBrief } from './capabilities/review.js';
import { assertBudget } from './budget.js';

const PlanSchema = z.object({
  summary: z.string().describe('One or two sentences, in a lawyer\'s voice, of how Nyaya Setu will achieve the objective'),
  steps: z.array(z.object({
    key: z.string().describe('short snake_case id, unique'),
    title: z.string().describe('What the lawyer sees, e.g. "Review change-of-control and consent provisions"'),
    description: z.string().describe('One sentence: what and why'),
    capability: z.enum(CAPABILITIES.map((c) => c.id) as [string, ...string[]]),
    params: z.record(z.string(), z.any()).describe('Capability parameters, {} if none'),
    depends_on: z.array(z.string()),
  })).min(2).max(18),
  assumptions: z.array(z.string()).max(6),
  questions: z.array(z.string()).max(4).describe('Only questions whose answer would materially change the plan'),
});

export async function compilePlan(planId: string) {
  const pb = await db();
  const plan = await pb.collection('plans').getOne<any>(planId);
  const matter = await loadMatter(plan.matter);
  const firm = await loadFirm(matter.firm);
  await assertBudget(matter.firm);
  await setLisa(matter.id, 'planning', 'Drafting a plan for your objective');
  const sources = await loadSources(matter.id);
  const issues = await loadIssues(matter.id);
  const byFolder: Record<string, number> = {};
  for (const s of sources) byFolder[s.folder || 'root'] = (byFolder[s.folder || 'root'] || 0) + 1;
  const catalog = CAPABILITIES.map((c) => `- ${c.id} (risk class ${c.risk}): ${c.description}`).join('\n');
  const prompt = `${dealBrief(matter)}
Region: ${matter.region} · Jurisdictions: ${(matter.jurisdictions || []).join(', ')}
Matter state: ${sources.length} sources (${Object.entries(byFolder).map(([k, v]) => `${k}: ${v}`).join(', ') || 'none yet'}); ${sources.filter((s) => s.status === 'reviewed').length} already reviewed; ${issues.length} issues on the register.
Execution policy: class 0–2 automatic, class 3 (external communications) requires ${COUNTRY.lawyer} approval, class 4 blocked.

OBJECTIVE FROM THE LAWYER:
"${plan.objective}"

AVAILABLE CAPABILITIES (compile the plan ONLY from these):
${catalog}

Compile the plan. Order matters: index → classify → review → verify → second opinion → judgment → research (if ambiguity likely) → matrix/register → deadlines → memo → partner sign-off → review pack → correspondence draft → external send (approval) → monitor. Skip what the objective does not need. ${(matter as any).deal?.buyer || (matter as any).deal?.target ? '' : 'This is NOT a transaction (no buyer/target): for status, dates, open items or "get me up to speed" use source.ingest → matter.brief; add email.draft (and email.send_external behind approval) only when correspondence is asked for; do not use M&A-only capabilities (consent.matrix, diligence memo, closing deadlines) unless the objective asks for them. '}Keep titles in plain legal language (no AI jargon).`;
  const r = await llm({
    purpose: 'plan.compile', model: config.models.planner,
    system: 'You are Nyaya Setu, the operator of Nyaya Setu. You turn a lawyer\'s objective on a matter into a concrete, typed execution plan built only from approved capabilities. You never plan anything outside the capability list.',
    prompt, schema: PlanSchema, effort: 'medium',
  });

  // Validate the DAG and repair dangling dependencies.
  const keys = new Set<string>();
  const steps = r.data.steps.filter((s) => CAP[s.capability]).map((s, i) => {
    let key = s.key.replace(/[^a-z0-9_]/gi, '_').toLowerCase() || `step_${i}`;
    while (keys.has(key)) key += '_2';
    keys.add(key);
    return { ...s, key };
  });
  for (const s of steps) s.depends_on = s.depends_on.filter((d) => keys.has(d) && d !== s.key);
  // Hard rule: an external send must depend on a draft.
  for (const s of steps) {
    if (s.capability === 'email.send_external' && !s.depends_on.some((d) => steps.find((x) => x.key === d)?.capability === 'email.draft')) {
      const draft = steps.find((x) => x.capability === 'email.draft');
      if (draft) s.depends_on.push(draft.key);
    }
  }

  // Replace any previous step set (recompile), then create steps with policy.
  const old = await pb.collection('plan_steps').getFullList<any>({ filter: pb.filter('plan = {:p}', { p: plan.id }) });
  for (const o of old) await pb.collection('plan_steps').delete(o.id);
  let seq = 0;
  for (const s of steps) {
    const decision = decide(s.capability, matter, firm);
    await pb.collection('plan_steps').create({
      plan: plan.id, matter: matter.id, key: s.key, seq: seq++, title: s.title, description: s.description, capability: s.capability,
      params: s.params || {}, depends_on: s.depends_on, risk_class: decision.risk_class, policy_decision: decision,
      requires_approval: decision.rule === 'approval', status: decision.rule === 'blocked' ? 'blocked' : 'queued', progress: 0, attempts: 0,
      idempotency_key: `${matter.firm}:${matter.id}:${plan.id}:${s.key}:v1`,
    });
  }
  await pb.collection('plans').update(plan.id, {
    status: 'proposed', summary: r.data.summary, assumptions: r.data.assumptions, questions: r.data.questions, model: r.model,
    cost_usd: (plan.cost_usd || 0) + r.costUsd, version: (plan.version || 0) + 1,
  });
  await setLisa(matter.id, 'waiting', 'Plan ready for your review');
  await audit({
    firm: matter.firm, matter: matter.id, type: 'plan.proposed', summary: `Proposed a ${steps.length}-step plan: ${r.data.summary}`,
    resourceType: 'plan', resourceId: plan.id, model: r.model, costUsd: r.costUsd, tokensIn: r.tokensIn, tokensOut: r.tokensOut, requestHash: r.requestHash, resultHash: r.resultHash,
  });
  return steps.length;
}
