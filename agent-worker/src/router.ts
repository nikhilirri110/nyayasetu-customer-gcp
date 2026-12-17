/**
 * Model router — decides WHICH Claude model and HOW MUCH effort a run gets.
 *
 * Two inputs drive the decision:
 *   • the user's per-chat / per-message MODE (quick | standard | deep) — the
 *     lawyer's own dial for "how hard should LISA think about this", and
 *   • the task INTENT inferred from the prompt (chat | research | review | draft)
 *     — a cheap, deterministic classifier (no model call) so routing itself
 *     costs nothing and is fully predictable / testable.
 *
 * The matrix (defaults; every cell is env-overridable, see config.ts):
 *
 *                 chat               research           review             draft
 *   quick      sonnet · low       sonnet · medium    sonnet · medium    sonnet · medium
 *   standard   sonnet · medium    sonnet · high      opus · high        opus · high
 *   deep       opus · high        opus · xhigh       opus · xhigh       opus · xhigh
 *
 * Why this shape: Sonnet 5 at low/medium effort is the right default for
 * conversational Q&A (fast, $2/$10). Drafting and document review are where
 * lawyers judge the product — a motion or a redline has to be right the first
 * time — so those go to Opus 5 at high effort in standard mode. "Deep" is the
 * lawyer explicitly asking for maximum rigor (decisive research memo, brief).
 * The frontier tier (Fable 5.1) is opt-in via FRONTIER_MODEL and only used
 * for deep+draft / deep+research when configured — it costs 2x Opus.
 *
 * Prompt-cache note: caches are model-scoped, so a chat that flips models
 * between turns re-warms the prefix. The router therefore also exposes
 * `stickyModel` handling: when a chat's previous run used a different model
 * and the new decision is a *lower* tier, we keep the previous (higher) model
 * unless the mode changed — the cost of a cache re-warm on a long chat
 * usually exceeds the saving of dropping a tier for one turn.
 */
import { config } from './config.js';

export type AssistantMode = 'quick' | 'standard' | 'deep';
export type TaskIntent = 'chat' | 'research' | 'review' | 'draft';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const ASSISTANT_MODES: readonly AssistantMode[] = ['quick', 'standard', 'deep'] as const;

export interface RoutingDecision {
  mode: AssistantMode;
  intent: TaskIntent;
  /** Main (orchestrator) model id or alias. */
  model: string;
  /** Reasoning effort for the orchestrator. Undefined = SDK/model default. */
  effort?: Effort;
  /** Tier label for the UI ("Sonnet 5 · high"). */
  tier: 'sonnet' | 'opus' | 'frontier' | 'custom';
  /** Per-run turn budget (deep runs get more room). */
  maxTurns: number;
  /** Whether the expensive escalation subagent (deep-researcher) is offered. */
  allowEscalation: boolean;
  /** One-line human explanation, logged and stored on the run. */
  reason: string;
}

export interface RouteInput {
  prompt: string;
  /** Per-message override (input_message._mode) or the chat's stored mode. */
  mode?: string | null;
  /** Explicit model override (input_message._model) — bypasses the matrix. */
  explicitModel?: string | null;
  hasAttachments?: boolean;
  planFirst?: boolean;
  executePlan?: boolean;
  /** Model used by this chat's previous run (for cache-aware stickiness). */
  previousModel?: string | null;
  previousMode?: string | null;
}

export function normalizeMode(v: unknown): AssistantMode {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (ASSISTANT_MODES as readonly string[]).includes(s) ? (s as AssistantMode) : 'standard';
}

// ---------------------------------------------------------------------------
// Intent classifier (deterministic).
// ---------------------------------------------------------------------------

const DRAFT_VERBS =
  /\b(draft|write|prepare|generate|create|produce|compose|put together|redraft|rewrite|revise|turn (this|it) into)\b/i;
const DRAFT_NOUNS =
  /\b(motion|brief|memorandum|memo|complaint|petition|answer|counterclaim|reply|opposition|affidavit|declaration|affirmation|notice|subpoena|discovery (requests?|responses?)|interrogator(y|ies)|requests? for (production|admission)|deposition (outline|notice)|contract|agreement|nda|non-disclosure|msa|sow|statement of work|lease|amendment|addendum|term sheet|resolution|bylaws|operating agreement|articles of|power of attorney|will|trust|letter|demand|cease[- ]and[- ]desist|engagement letter|opinion letter|closing (checklist|binder)|settlement agreement|release|waiver|policy|handbook|plaint|written statement|vakalatnama|legal notice|bail application|writ|slp|special leave)\b/i;
const DRAFT_ARTIFACT = /(\.docx\b|\b(word (doc|document|file)|document|template)\b)/i;

const REVIEW_VERBS =
  /\b(review|redline|mark ?up|compare|diff|proofread|check|audit|analy[sz]e|assess|evaluate|summari[sz]e|flag|spot|identify (the )?(risks?|issues?))\b/i;
const REVIEW_OBJECTS =
  /\b(this (contract|agreement|document|draft|clause|lease|nda|msa|policy|filing|brief|motion)|the (attached|uploaded)|attached|uploaded|clauses?|terms|provisions?|against (our|the) (playbook|standard|template)|deviations?|risk)\b/i;

const RESEARCH_SIGNALS =
  /\b(enforceab\w*|liab\w*|negligen\w*|admissib\w*|actionable|lawful|unlawful|binding|injunction|standard for|test for|federal court|state court|case ?law|precedent|authority|authorities|holding|held that|circuit|supreme court|high court|court of appeals?|appellate|statute|section \d|§|u\.?s\.?c\.?|c\.?f\.?r\.?|rule \d|frcp|fre|ipc|bns|crpc|bnss|cpc|article \d|what (is|does) the law|is it (legal|lawful|permissible|allowed)|can (a|an|the|my|our) .{0,40}\b(sue|be sued|recover|enforce|terminate|claim)|elements? of|standard (of|for) (review|proof)|burden of proof|statute of limitations|limitation period|research|find (me )?(cases|authority|precedent|law)|what do courts|how (have|do) courts|cite|citation|jurisdiction)\b/i;

/**
 * Classify the lawyer's request. Order of precedence when signals overlap:
 * draft > review > research > chat. Drafting wins because a request like
 * "research the standard and draft a motion" produces a document, which is
 * the higher-stakes (and higher-effort) deliverable.
 */
export function classifyIntent(prompt: string, opts: { hasAttachments?: boolean; executePlan?: boolean } = {}): TaskIntent {
  const p = (prompt || '').slice(-4000); // the current ask is at the END of the built prompt
  // The built prompt carries the transcript; classify on the current message
  // when the marker is present so old turns don't dominate.
  const idx = p.lastIndexOf('Current user message:');
  const cur = idx >= 0 ? p.slice(idx) : p;

  if (opts.executePlan) return 'draft';
  // Drafting needs a drafting VERB plus a document noun or artifact: a bare
  // noun ("the same answer", "the contract says") is conversation, not a
  // request to produce a document.
  const draftVerb = DRAFT_VERBS.test(cur);
  const draft = draftVerb && (DRAFT_NOUNS.test(cur) || DRAFT_ARTIFACT.test(cur));
  const reviewScore = (REVIEW_VERBS.test(cur) ? 1 : 0) + (REVIEW_OBJECTS.test(cur) ? 1 : 0) + (opts.hasAttachments ? 1 : 0);
  const research = RESEARCH_SIGNALS.test(cur);
  // Short follow-ups that reshape the previous answer ("as bullet points",
  // "shorter", "for a client") are chat even when they mention legal terms.
  const reformat = /(same answer|reword|rephrase|shorter|summari[sz]e (that|this|the above)|as (bullet|a list|a table)|in plain english|for a client)/i.test(cur);

  if (draft) return 'draft';
  if (reviewScore >= 2) return 'review';
  if (reformat && cur.trim().length < 300) return 'chat';
  if (research) return 'research';
  if (cur.trim().length > 600) return 'research'; // long, detailed asks deserve the research tier
  return 'chat';
}

// ---------------------------------------------------------------------------
// The matrix.
// ---------------------------------------------------------------------------

type Cell = { model: string; effort: Effort; tier: RoutingDecision['tier'] };

function cell(mode: AssistantMode, intent: TaskIntent): Cell {
  const sonnet = config.modelStandard;
  const opus = config.modelDrafting;
  const frontier = config.modelFrontier;
  const S = (effort: Effort): Cell => ({ model: sonnet, effort, tier: tierOf(sonnet) });
  const O = (effort: Effort): Cell => ({ model: opus, effort, tier: tierOf(opus) });
  const F = (effort: Effort): Cell => (frontier ? { model: frontier, effort, tier: 'frontier' } : O(effort));

  switch (mode) {
    case 'quick':
      return intent === 'chat' ? S('low') : S('medium');
    case 'deep':
      if (intent === 'chat') return O('high');
      return F('xhigh');
    case 'standard':
    default:
      switch (intent) {
        case 'chat':
          return S('medium');
        case 'research':
          return S('high');
        case 'review':
        case 'draft':
          return O('high');
      }
  }
}

function tierOf(model: string): RoutingDecision['tier'] {
  const m = model.toLowerCase();
  if (/fable|mythos/.test(m)) return 'frontier';
  if (/opus/.test(m)) return 'opus';
  if (/sonnet|haiku/.test(m)) return 'sonnet';
  return 'custom';
}

const TIER_RANK: Record<RoutingDecision['tier'], number> = { sonnet: 1, custom: 1, opus: 2, frontier: 3 };

export function routeRun(input: RouteInput): RoutingDecision {
  const mode = normalizeMode(input.mode);
  const intent = classifyIntent(input.prompt, { hasAttachments: input.hasAttachments, executePlan: input.executePlan });

  // Plan-first turns are read-only scoping: never spend Opus on them.
  if (input.planFirst && !input.executePlan) {
    return {
      mode,
      intent,
      model: config.modelStandard,
      effort: 'medium',
      tier: tierOf(config.modelStandard),
      maxTurns: config.agentMaxTurns,
      allowEscalation: false,
      reason: 'plan-first turn: scoping only, standard model at medium effort',
    };
  }

  if (input.explicitModel && /^claude/i.test(input.explicitModel)) {
    const eff = mode === 'deep' ? 'xhigh' : mode === 'quick' ? 'low' : 'high';
    return {
      mode,
      intent,
      model: input.explicitModel,
      effort: eff,
      tier: tierOf(input.explicitModel),
      maxTurns: mode === 'deep' ? config.agentMaxTurnsDeep : config.agentMaxTurns,
      allowEscalation: mode !== 'quick',
      reason: `explicit model override (${input.explicitModel}), effort from mode=${mode}`,
    };
  }

  if (!config.agentRouter) {
    return {
      mode,
      intent,
      model: config.orchestratorModel,
      effort: config.agentEffort,
      tier: tierOf(config.orchestratorModel),
      maxTurns: config.agentMaxTurns,
      allowEscalation: true,
      reason: 'router disabled (AGENT_ROUTER=0): ORCHESTRATOR_MODEL',
    };
  }

  let c = cell(mode, intent);
  let reason = `mode=${mode} intent=${intent}`;

  // Cache-aware stickiness: don't drop a tier mid-chat for a single turn.
  if (
    input.previousModel &&
    input.previousModel !== c.model &&
    (!input.previousMode || normalizeMode(input.previousMode) === mode) &&
    TIER_RANK[tierOf(input.previousModel)] > TIER_RANK[c.tier]
  ) {
    c = { model: input.previousModel, effort: c.effort, tier: tierOf(input.previousModel) };
    reason += ` (kept previous ${c.tier} model for prompt-cache continuity)`;
  }

  return {
    mode,
    intent,
    model: c.model,
    effort: c.effort,
    tier: c.tier,
    maxTurns: mode === 'deep' ? config.agentMaxTurnsDeep : config.agentMaxTurns,
    allowEscalation: mode !== 'quick',
    reason,
  };
}

/** Short label for the UI, e.g. "Opus 5 · high effort". */
export function describeRouting(d: Pick<RoutingDecision, 'model' | 'effort'>): string {
  const m = d.model.toLowerCase();
  const name = /fable/.test(m)
    ? 'Fable 5.1'
    : /opus/.test(m)
      ? 'Opus 5'
      : /sonnet/.test(m)
        ? 'Sonnet 5'
        : /haiku/.test(m)
          ? 'Haiku 4.5'
          : d.model;
  return d.effort ? `${name} · ${d.effort} effort` : name;
}
