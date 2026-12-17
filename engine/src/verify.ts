// Nyaya Setu checks its own answer before a lawyer sees it.
//
//   1. Every statement that says the record is silent ("the record does not
//      show...") is tested with a fresh search; what that search finds joins
//      the evidence.
//   2. A second model reads the draft claim by claim against the exact text of
//      every passage it cites (and the matter state), recomputes any arithmetic
//      and checks sequence.
//   3. If anything is unsupported, overstated, contradicted or miscalculated,
//      the answer is revised once against the evidence and checked again.
//   4. Whatever still fails is shown to the lawyer as not verified, in the
//      answer itself. Nothing is passed silently, and a check that cannot run
//      says so.
import { z } from 'zod';
import { llm, UNTRUSTED_CONTENT_RULE } from './llm.js';
import { config } from './config.js';

export interface Evidence { key: string; label: string; text: string }

const VERDICTS = ['supported', 'unsupported', 'overstated', 'contradicted', 'miscalculated'] as const;
const CheckSchema = z.object({
  claims: z.array(z.object({
    claim: z.string().describe('The statement as the answer makes it, briefly'),
    keys: z.array(z.string()).describe('Evidence keys it cites or relies on, e.g. ["P2","G1"]'),
    verdict: z.enum(VERDICTS),
    problem: z.string().describe('Empty when supported. Otherwise exactly what is wrong and what the evidence actually says, with its key.'),
  })),
});
export type Check = z.infer<typeof CheckSchema>;

const ReviseSchema = z.object({
  answer: z.string().describe('The corrected answer in Markdown, with the same citation style'),
  used_passages: z.array(z.string()),
});

const SILENCE = /\b(?:record|documents?|passages?|docket|file|materials?)\b[^.\n]{0,60}\b(?:does(?:n't| not)|do(?:n't| not)|is silent|are silent|never (?:state|say|mention|show)s?|contains? no|provides? no|gives? no)\b|\bno (?:document|passage|record|evidence)\b[^.\n]{0,40}\b(?:show|state|say|mention|establish)/i;

/** Sentences in which the answer says the record does not contain something. */
export function silenceClaims(answer: string): string[] {
  return answer.split(/(?<=[.!?])\s+|\n+/).filter((s) => SILENCE.test(s)).map((s) => s.replace(/\[[A-Z]:?[\w-]*\]/g, '').trim()).filter((s) => s.length > 20).slice(0, 4);
}

const CHECK_SYSTEM = `You are the accuracy checker for Nyaya Setu, a legal agent. A lawyer will rely on the draft answer, so a single wrong fact is a failure. Check the draft ONLY against the EVIDENCE given (record passages [Pn], graph quotes [Gn], the MATTER STATE). Your own knowledge of the case does not count as evidence.

List every factual statement in the draft: numbers, times, dates, speeds, percentages, names, roles, who did what, the order of events, what a document or witness said, how something is characterised (for example which camera, which system, which loop), and every statement that the record does not contain something. Statements labelled "Nyaya Setu's view" are analysis: check only that the facts they rest on are supported and that they do not overstate the evidence. Recompute any arithmetic and any "majority", "most" or percentage. Check chronological order.

Verdicts:
- supported: the evidence states it, or it follows directly and exactly.
- unsupported: nothing in the evidence states it (including a claim that the record is silent when the evidence does contain it: then say where).
- overstated: the evidence says something narrower, more hedged, or attributes it differently.
- contradicted: the evidence says otherwise.
- miscalculated: the arithmetic, comparison or ordering is wrong.
Be strict and specific; do not penalise style or omissions of detail the lawyer did not ask for. ${UNTRUSTED_CONTENT_RULE}`;

function renderEvidence(ev: Evidence[], state: string) {
  return `${state ? `MATTER STATE\n${state.slice(0, 6000)}\n\n` : ''}EVIDENCE\n${ev.map((e) => `[${e.key}] ${e.label}\n${e.text}`).join('\n\n')}`;
}

async function check(question: string, answer: string, ev: Evidence[], state: string, focus?: string) {
  return llm({
    purpose: focus ? 'chat.recheck' : 'chat.verify', model: config.models.planner, effort: 'medium', schema: CheckSchema,
    system: CHECK_SYSTEM,
    prompt: `${renderEvidence(ev, state)}\n\nQUESTION: ${question}\n\nDRAFT ANSWER\n${answer}${focus ? `\n\nThis is a corrected draft; the rest was already confirmed. List ONLY (a) the statements below as the draft now makes them (skip any it removed) and (b) any statement that is new or reworded:\n${focus}` : ''}`,
  });
}

export interface Verification {
  answer: string;
  used: string[];
  checked: number;
  fixed: number;
  unverified: { claim: string; problem: string }[];
  status: 'verified' | 'corrected' | 'partly_verified' | 'check_failed';
  cost: number;
  ms: number;
}

const bad = (c: Check) => c.claims.filter((x) => x.verdict !== 'supported');

export async function verifyAnswer(o: {
  question: string; answer: string; used: string[]; evidence: Evidence[]; state: string;
  /** Fresh search for a silence claim; returns passages not yet in evidence. */
  search: (q: string) => Promise<Evidence[]>;
}): Promise<{ v: Verification; extra: Evidence[] }> {
  const t = Date.now();
  let cost = 0;
  const extra: Evidence[] = [];
  try {
    for (const s of silenceClaims(o.answer)) {
      for (const e of await o.search(`${o.question} ${s}`)) if (![...o.evidence, ...extra].some((x) => x.key === e.key)) extra.push(e);
    }
    const ev = [...o.evidence, ...extra];
    const c1 = await check(o.question, o.answer, ev, o.state);
    cost += c1.costUsd;
    const problems = bad(c1.data);
    if (!problems.length) return { v: { answer: o.answer, used: o.used, checked: c1.data.claims.length, fixed: 0, unverified: [], status: 'verified', cost, ms: Date.now() - t }, extra };

    const r = await llm({
      purpose: 'chat.revise', model: config.models.chat, effort: 'medium', schema: ReviseSchema,
      system: `You are Nyaya Setu, a legal agent, correcting your draft answer after an accuracy check. Fix every listed problem using only the EVIDENCE: correct the fact, narrow the claim to what the evidence says, cite the right key, or remove the statement. If a statement said the record is silent but the evidence contains the point, state what the evidence says and cite it. Keep everything that was not flagged, the structure and the citation style ([Pn], [Gn], [I:id]). Do not add facts that are not in the evidence. Do not mention the check. ${UNTRUSTED_CONTENT_RULE}`,
      prompt: `${renderEvidence(ev, o.state)}\n\nQUESTION: ${o.question}\n\nDRAFT ANSWER\n${o.answer}\n\nPROBLEMS FOUND\n${problems.map((p, i) => `${i + 1}. ${p.verdict.toUpperCase()}: ${p.claim}\n   ${p.problem}`).join('\n')}`,
    });
    cost += r.costUsd;
    const c2 = await check(o.question, r.data.answer, ev, o.state, problems.map((p) => `- ${p.claim}`).join('\n'));
    cost += c2.costUsd;
    const left = bad(c2.data);
    return {
      v: {
        answer: r.data.answer, used: r.data.used_passages, checked: c1.data.claims.length,
        fixed: Math.max(0, problems.length - left.length), unverified: left.map((x) => ({ claim: x.claim, problem: x.problem })),
        status: left.length ? 'partly_verified' : 'corrected', cost, ms: Date.now() - t,
      },
      extra,
    };
  } catch (e: any) {
    console.error('[verify] check failed:', e?.message || e);
    return { v: { answer: o.answer, used: o.used, checked: 0, fixed: 0, unverified: [], status: 'check_failed', cost, ms: Date.now() - t }, extra };
  }
}

/** The note a lawyer sees in the answer when something could not be verified. */
export function verificationNote(v: Verification): string {
  if (v.status === 'check_failed') return '\n\n---\n**Accuracy check could not run on this answer.** Check every statement against its cited source before relying on it.';
  if (!v.unverified.length) return '';
  return `\n\n---\n**Not verified against the record.** Nyaya Setu's accuracy check could not confirm the following; check them against the sources before relying on them:\n${v.unverified.map((u) => `- ${u.claim}${u.problem ? ` (${u.problem})` : ''}`).join('\n')}`;
}
