/**
 * Semantic citation-grounding verification — the second, deeper safety net.
 *
 * chat.ts's stripUnverifiedCitations (the deterministic backstop) only proves
 * "a tool actually returned this url this run." It does NOT prove "this url's
 * content actually supports the specific claim it's attached to." A model can
 * cite a REAL, tool-fetched url — the right case, the right section — next to
 * the WRONG claim (misattribution, or a claim the source doesn't actually
 * back), and the deterministic check has no way to catch that; only reading
 * comprehension can.
 *
 * This module runs a single isolated query() call — the same pattern as
 * compaction.ts's summarizeChunk() — over the (already Layer-B-stripped)
 * final answer, comparing each surviving [[@url]] marker's nearby claim
 * against the actual source text the run retrieved for that url. Anything
 * flagged unsupported is removed by the SAME stripUnverifiedCitations
 * mechanism the caller (server.ts) already uses for the deterministic pass —
 * one code path for "remove this marker," fed by two different verdicts.
 *
 * Fails OPEN by design: any error here (model failure, malformed JSON, empty
 * result) returns "nothing flagged" rather than blocking the run or stripping
 * citations the deterministic pass already confirmed exist. The deterministic
 * backstop already ran by the time this is called, so a failed semantic check
 * degrades to "not semantically audited," never to "unprotected."
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { config } from './config.js';
import { computeRunCostUsd, type RawUsage, type ModelUsageLite } from './pricing.js';
import { extractSourceUrls, extractWebToolUrls } from './chat.js';

/**
 * Model for the citation-grounding verifier. Like compaction, this is a
 * top-level query() (not an agent turn), so the SDK's agent-level 'inherit'
 * alias doesn't apply — resolve it to the run's own model instead, keeping
 * 'inherit' consistent across every model-tier var (see config.ts).
 */
export function resolveCitationVerifierModel(runModel: string): string {
  const m = config.citationVerifierModel;
  return !m || m === 'inherit' ? runModel : m;
}

const CITATION_MARKER = /\[\[@(https?:\/\/[^\s\]]+)\]\]/g;

export interface CitationWithContext {
  url: string;
  /** The paragraph/bullet the marker sits in, with the marker itself stripped out. */
  claimExcerpt: string;
}

/**
 * Extract each surviving [[@url]] marker plus the paragraph it backs (markers
 * sit at the end of the claim per the prompt convention, so the enclosing
 * paragraph — split on blank lines — is a reasonable proxy for "the claim").
 * A paragraph with multiple markers assigns the same paragraph text to each;
 * imprecise for multi-citation paragraphs but still lets the verifier
 * localize the relevant sentence far better than checking nothing at all.
 * Exported for testing.
 */
export function extractCitationsWithContext(text: string): CitationWithContext[] {
  if (!text || !text.includes('[[@')) return [];
  const paragraphs = text.split(/\n\s*\n/);
  const out: CitationWithContext[] = [];
  for (const para of paragraphs) {
    if (!para.includes('[[@')) continue;
    const claimExcerpt = para.replace(CITATION_MARKER, '').replace(/\s+/g, ' ').trim();
    CITATION_MARKER.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CITATION_MARKER.exec(para)) !== null) {
      out.push({ url: m[1], claimExcerpt });
    }
  }
  return out;
}

/**
 * Build url -> retrieved source text by re-scanning this run's tool_end
 * events with the SAME extraction functions chat.ts's collectVerifiedSourceUrls
 * uses. Keeps the ACTUAL (possibly truncated) text the model read — checking
 * against a live re-fetch would verify against content that may have changed
 * since, or that the model never actually saw. Exported for testing.
 */
export function buildSourceTextByUrl(events: Array<any>): Map<string, string> {
  const map = new Map<string, string>();
  const started = new Map<string, any>();
  for (const ev of events) {
    if (ev?.kind === 'tool_start') {
      started.set(ev.id, ev);
    } else if (ev?.kind === 'tool_end') {
      const s = started.get(ev.id);
      if (typeof ev.output === 'string') {
        const urls = [...extractSourceUrls(s?.name, ev.output), ...extractWebToolUrls(s?.name, s?.input, ev.output)];
        for (const url of urls) {
          if (!map.has(url)) map.set(url, ev.output);
        }
      }
      started.delete(ev.id);
    }
  }
  return map;
}

const VERIFY_SYSTEM = `You are a strict citation-grounding auditor for a legal AI assistant. You will
be given several numbered (CLAIM, SOURCE TEXT) pairs. For EACH pair, decide: does the source
text actually support the specific claim — not just the same general topic?

Be strict:
- A source about a different case, a different statute section, or a different specific fact
  does NOT support the claim, even if closely related or from the same document.
- A source that is merely on-topic without confirming the specific number, date, amount, or
  holding stated in the claim does NOT support the claim.
- A source that supports part of the claim but contradicts or omits another specific part
  counts as NOT supported.
- If the claim is a general/summary statement the source text is plainly consistent with,
  that counts as supported — you are catching misattribution and fabrication, not demanding
  word-for-word restatement.

Return ONLY valid JSON, no other text, in exactly this shape:
{"verifications":[{"index":0,"supported":true,"reason":"one short sentence"},...]}
One entry per input pair, in the same order, using the same index given in the prompt.`;

const VerificationResultSchema = z.object({
  verifications: z.array(
    z.object({
      index: z.number().int(),
      supported: z.boolean(),
      reason: z.string().optional(),
    }),
  ),
});

export interface GroundingCheckResult {
  /** Urls whose surviving citation was flagged as not actually supported by its claim. */
  unsupportedUrls: Set<string>;
  costUsd: number;
}

const EMPTY_RESULT: GroundingCheckResult = { unsupportedUrls: new Set(), costUsd: 0 };

function bridgeAbort(signal: AbortSignal): AbortController {
  const ctrl = new AbortController();
  if (signal.aborted) ctrl.abort();
  else signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  return ctrl;
}

/**
 * Semantically check each surviving citation's retrieved source text against
 * its claim. Call this AFTER the deterministic stripUnverifiedCitations pass
 * (server.ts), on the already-stripped text — only citations whose url this
 * run actually fetched reach here at all, so a fabricated url never gets this
 * far (it was already removed).
 */
export async function checkCitationGrounding(
  text: string,
  events: Array<any>,
  runModel: string,
  signal?: AbortSignal,
): Promise<GroundingCheckResult> {
  if (!config.citationGroundingEnabled) return EMPTY_RESULT;

  const citations = extractCitationsWithContext(text).slice(0, config.citationGroundingMaxChecks);
  if (!citations.length) return EMPTY_RESULT;

  const sourceTextByUrl = buildSourceTextByUrl(events);
  // Only a citation whose source text we still have on hand this run is
  // checkable — one with no matching tool_end output already failed the
  // deterministic pass upstream and never reaches here.
  const checkable = citations
    .map((c) => ({ ...c, sourceText: sourceTextByUrl.get(c.url) }))
    .filter((c): c is CitationWithContext & { sourceText: string } => typeof c.sourceText === 'string');
  if (!checkable.length) return EMPTY_RESULT;

  const prompt = checkable
    .map((c, i) => `Pair ${i}:\nCLAIM: ${c.claimExcerpt}\nSOURCE TEXT: ${c.sourceText.slice(0, 4000)}`)
    .join('\n\n---\n\n');

  const model = resolveCitationVerifierModel(runModel);
  const abortController = signal ? bridgeAbort(signal) : undefined;

  try {
    const iterator = query({
      prompt,
      options: {
        model,
        systemPrompt: { type: 'text', text: VERIFY_SYSTEM },
        // No tools, no skills — a pure judgment call, isolated from the run's
        // working configuration, same as compaction's summarizer.
        allowedTools: [],
        maxTurns: 1,
        permissionMode: 'dontAsk',
        ...(abortController ? { abortController } : {}),
      } as any,
    });

    let result = '';
    let streamed = '';
    let usage: RawUsage | undefined;
    let modelUsage: Record<string, ModelUsageLite> | undefined;
    for await (const message of iterator as AsyncIterable<any>) {
      if (signal?.aborted) break;
      if (message?.type === 'assistant') {
        const blocks = message?.message?.content ?? [];
        for (const b of Array.isArray(blocks) ? blocks : []) {
          if (b?.type === 'text' && typeof b.text === 'string') streamed += b.text;
        }
      } else if (message?.type === 'result') {
        if (message.subtype === 'success' && typeof message.result === 'string') result = message.result;
        usage = (message.usage as RawUsage) ?? usage;
        modelUsage = (message.modelUsage as Record<string, ModelUsageLite>) ?? modelUsage;
      }
    }

    const raw = (result || streamed).trim();
    if (!raw) throw new Error('citation verifier returned empty text');
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = VerificationResultSchema.parse(JSON.parse(jsonMatch ? jsonMatch[0] : raw));
    const costUsd = computeRunCostUsd({ usage, modelUsage, model }) ?? 0;

    const unsupportedUrls = new Set<string>();
    for (const v of parsed.verifications) {
      if (!v.supported) {
        const c = checkable[v.index];
        if (c) unsupportedUrls.add(c.url);
      }
    }
    return { unsupportedUrls, costUsd };
  } catch (err) {
    console.warn('[citation-grounding] verification failed, failing open:', (err as Error).message);
    return EMPTY_RESULT;
  }
}
