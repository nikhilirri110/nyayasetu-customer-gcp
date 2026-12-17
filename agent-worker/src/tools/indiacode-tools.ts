/**
 * India Code (indiacode.nic.in) cross-verification tool, exposed as its OWN
 * in-process SDK MCP server (same pattern as courtlistener-tools.ts /
 * indiankanoon-tools.ts) — deliberately separate from the `indiankanoon`
 * server so it can be toggled independently in Settings > Capabilities (the
 * `indiacode` capability) without touching Indian Kanoon search itself.
 *
 * This is NOT an independent discovery tool — India Code's own search
 * endpoints (/simple-search, /discover) are disallowed by its robots.txt, so
 * we never crawl them. It exists purely to let the agent CONFIRM a section
 * Indian Kanoon already surfaced (Act name + section number) against the
 * actual Ministry of Law and Justice repository, before stating it as fact.
 * Two independent sources agreeing is the whole point: it turns "the model
 * is confident" into "two separately-sourced government-adjacent texts match."
 *
 * Scope is intentionally narrow: only the Central Acts bundled in
 * data/india-code-acts.json, whose `actid`/`handle` were looked up manually
 * (via public search engines, not India Code's own disallowed search) and
 * spot-verified against live section fetches while building this. An Act
 * not in that list simply cannot be cross-verified — callers MUST treat a
 * null result as "unverified," never as "confirmed" or "contradicted."
 *
 * Endpoints (undocumented, reverse-engineered from the live site; confirmed
 * working with a plain `fetch()`, no browser User-Agent spoofing needed):
 *  - GET /handle/123456789/<handle>                Act's DSpace page; embeds
 *                                                    every section's sectionId
 *                                                    in its HTML as
 *                                                    `sectionId=N&sectionno=M&...`.
 *  - GET /SectionPageContent?actid=X&sectionID=Y   That section's real text,
 *                                                    as clean JSON ({content,
 *                                                    footnote}).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { createCallBudget, createRateGate, stripHtml } from './research-throttle.js';
import { textResult } from './tool-result.js';

const IC_BASE = 'https://www.indiacode.nic.in';

class IndiaCodeError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

// ---- Process-wide rate-limit gate ----
// India Code publishes no rate limit (it's a government portal built for
// human browsing, not an API), so this is a conservative courtesy default,
// same spirit as the gates in courtlistener-tools.ts / indiankanoon-tools.ts.
const IC_MIN_INTERVAL_MS = Number(process.env.IC_MIN_INTERVAL_MS ?? 2000);
const icRateGate = createRateGate(IC_MIN_INTERVAL_MS);

async function icFetch(url: string, signal?: AbortSignal): Promise<string> {
  await icRateGate();
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (err) {
    throw new IndiaCodeError(`network error contacting India Code: ${(err as Error).message}`);
  }
  if (!res.ok) throw new IndiaCodeError(`India Code returned HTTP ${res.status}`, res.status);
  return res.text();
}

export interface ActRef {
  name: string;
  aliases: string[];
  handle: string;
  actid: string;
  /** Set on an Act that has been replaced — names the Act that replaced it. */
  repealedBy?: string;
  /** Set on a replacement Act — names the Act it replaced. */
  replaces?: string;
  /** Date the changeover took effect, on BOTH sides of a repeal pair. */
  supersededFrom?: string;
}

let actsCache: ActRef[] | null = null;

function loadActs(): ActRef[] {
  if (actsCache) return actsCache;
  const path = fileURLToPath(new URL('./data/india-code-acts.json', import.meta.url));
  actsCache = JSON.parse(readFileSync(path, 'utf8')) as ActRef[];
  return actsCache;
}

/**
 * Resolve a free-text Act name (as the agent knows it from Indian Kanoon,
 * e.g. "The Motor Vehicles Act, 1988" or "BNS") to a bundled ActRef. No
 * network call — matches against the small local list only. Exported for
 * testing.
 */
export function findIndiaCodeAct(nameOrAlias: string): ActRef | undefined {
  const q = (nameOrAlias ?? '').toLowerCase().trim();
  if (!q) return undefined;
  const acts = loadActs();
  return acts.find((a) => a.name.toLowerCase() === q || a.aliases.some((al) => al.toLowerCase() === q))
    ?? acts.find((a) => q.includes(a.name.toLowerCase()) || a.aliases.some((al) => q.includes(al.toLowerCase())));
}

/**
 * The currency warning for an Act, or null when it is neither repealed nor a
 * replacement. India Code still serves the full text of the repealed codes, so
 * a section fetch succeeds and reads as "verified" — which is exactly how a run
 * can end up citing Indian Evidence Act s.67 as current law. This note is the
 * only signal the agent gets that a successful fetch is not the same as current
 * law, so it is deliberately blunt.
 *
 * It cuts BOTH ways on purpose. Over-correcting is as wrong as under-correcting:
 * the old codes still govern offences committed, and proceedings pending, before
 * the cutover, so a 2019 matter belongs under the IPC and must not be silently
 * moved onto the BNS. We also refuse to encode a section-number mapping —
 * renumbering was not 1:1 (IPC 302 -> BNS 103), and a guessed table would launder
 * a hallucination into something that looks verified. Tell the agent to look the
 * successor provision up instead. Exported for testing.
 */
export function actStatusNote(act: ActRef): string | null {
  const from = act.supersededFrom ?? 'the commencement date';
  if (act.repealedBy) {
    return (
      `⚠️ CURRENCY: ${act.name} was REPEALED and replaced by ${act.repealedBy} with effect from ` +
      `${from}. India Code still serves the old text, so a successful fetch here does NOT mean the ` +
      `provision is current law — never present it as current without saying it was replaced. ` +
      `The old Act still applies to offences committed, and proceedings pending, before ${from}: ` +
      `for a pre-cutover matter it remains the correct authority and must NOT be "corrected" to the ` +
      `new one. For anything on or after ${from}, cite ${act.repealedBy} instead — call ` +
      `verify_indian_statute_section again with act "${act.repealedBy}" to get the corresponding ` +
      `provision. Numbering was NOT carried across unchanged, so look it up rather than assuming ` +
      `the same number.`
    );
  }
  if (act.replaces) {
    return (
      `NOTE: ${act.name} replaced ${act.replaces} with effect from ${from}. It governs matters ` +
      `arising on or after that date; ${act.replaces} still governs offences committed, and ` +
      `proceedings pending, before ${from}. Confirm which side of ${from} the facts fall on before ` +
      `citing this section.`
    );
  }
  return null;
}

interface SectionRef {
  sectionId: string;
  orderno: string;
}

// Per-process cache of an Act's section-number -> {sectionId, orderno} map,
// keyed by handle. The handle page rarely changes, and re-parsing it on every
// lookup would be wasteful (500+ sections per Act).
const sectionIndexCache = new Map<string, Map<string, SectionRef>>();

async function loadSectionIndex(act: ActRef, signal?: AbortSignal): Promise<Map<string, SectionRef>> {
  const cached = sectionIndexCache.get(act.handle);
  if (cached) return cached;
  const html = await icFetch(`${IC_BASE}/handle/123456789/${act.handle}`, signal);
  const index = new Map<string, SectionRef>();
  const re = /sectionId=(\d+)&sectionno=([^&"']+)&orderno=(\d+)&orgactid=/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) index.set(m[2], { sectionId: m[1], orderno: m[3] });
  sectionIndexCache.set(act.handle, index);
  return index;
}

export interface IndiaCodeSection {
  actName: string;
  sectionNo: string;
  text: string;
  sourceUrl: string;
  /** Repeal/replacement warning for this Act, or null when it is current. */
  statusNote: string | null;
}

/**
 * Fetch a specific section's official text from India Code, for
 * cross-verification against what Indian Kanoon returned. Returns null when
 * the Act isn't in our bundled list or the section number isn't found —
 * callers must treat that as "could not verify," not as a negative result.
 * Exported for testing.
 */
export async function getIndiaCodeSection(
  actNameOrAlias: string,
  sectionNo: string,
  signal?: AbortSignal,
): Promise<IndiaCodeSection | null> {
  const act = findIndiaCodeAct(actNameOrAlias);
  if (!act) return null;
  const index = await loadSectionIndex(act, signal);
  const ref = index.get(sectionNo.trim());
  if (!ref) return null;
  const raw = await icFetch(`${IC_BASE}/SectionPageContent?actid=${act.actid}&sectionID=${ref.sectionId}`, signal);
  let content = '';
  try {
    content = (JSON.parse(raw) as { content?: string }).content ?? '';
  } catch {
    throw new IndiaCodeError('India Code returned an unexpected (non-JSON) response for this section.');
  }
  const text = stripHtml(content);
  if (!text) return null;
  return {
    actName: act.name,
    sectionNo,
    text,
    sourceUrl: `${IC_BASE}/show-data?actid=${act.actid}&orderno=${ref.orderno}`,
    statusNote: actStatusNote(act),
  };
}

/** Act names/aliases this cross-check can currently verify. Exported for testing. */
export function listVerifiableActs(): string[] {
  return loadActs().map((a) => a.name);
}

// ---- Per-(sub)run loop guard ----
// Own budget, independent of Indian Kanoon's — this is a different external
// system with its own latency profile (a cold Act's section index takes
// several seconds to fetch and parse). Same mechanism as
// courtlistener-tools.ts / indiankanoon-tools.ts.
const IC_CALL_BUDGET = 20;
const BUDGET_MSG =
  "You have reached this task's India Code verification budget — do NOT call " +
  'verify_indian_statute_section again. Write your final answer/briefing NOW, tagging any ' +
  'remaining sections as [Unverified: Indian Kanoon only] rather than skipping the budget.';

const overBudget = createCallBudget(IC_CALL_BUDGET);

export function buildIndiaCodeMcpServer() {
  const verify = tool(
    'verify_indian_statute_section',
    "Cross-verify a specific Act section's text against India Code (indiacode.nic.in), the " +
      'Ministry of Law and Justice\'s own repository — a SECOND, independent source from Indian ' +
      'Kanoon. Use this before stating any section number in a final answer: it either confirms ' +
      'the text you already have or tells you this Act is not in the verifiable set (in which ' +
      'case say the section is sourced from Indian Kanoon only and not independently verified — ' +
      "do NOT silently treat an unverifiable section as confirmed). Only covers a small bundled " +
      `list of major Central Acts (currently: ${listVerifiableActs().join(', ')}) — most Acts ` +
      'will return "not available," which is expected, not an error. It ALSO reports whether the ' +
      'Act is still in force: the IPC, CrPC and Indian Evidence Act were replaced by the BNS, BNSS ' +
      'and BSA from 1 July 2024, and India Code still serves the repealed text, so run this check ' +
      'before citing any section of those codes as current law.',
    {
      act: z
        .string()
        .min(2)
        .describe('The Act name as it appears in the Indian Kanoon result, e.g. "The Motor Vehicles Act, 1988" or "Bharatiya Nyaya Sanhita, 2023".'),
      sectionNo: z.string().min(1).describe('The section number only, e.g. "149" or "2A" — no "Section" prefix.'),
    },
    async (args, extra) => {
      if (overBudget(extra)) return textResult(BUDGET_MSG, true);
      try {
        // Resolved separately so a repealed Act still gets its currency warning
        // even when the section lookup misses — otherwise the agent would fall
        // back to the Indian Kanoon text of a replaced code with no signal at all.
        const resolved = findIndiaCodeAct(args.act);
        const note = resolved ? actStatusNote(resolved) : null;
        const suffix = note ? `\n\n${note}` : '';

        const result = await getIndiaCodeSection(args.act, args.sectionNo, (extra as any)?.signal);
        if (!result) {
          return textResult(
            `Not available for cross-check: "${args.act}" Section ${args.sectionNo} is not in the ` +
              `verifiable set (or that section number wasn't found). Tag this section ` +
              `[Unverified: Indian Kanoon only] rather than presenting it as confirmed. This call ` +
              `returned no url — do NOT attach a [[@url]] citation marker to this section, and do ` +
              `not construct or guess an indiankanoon.org url for it; state the section number in ` +
              `prose with no marker.${suffix}`,
          );
        }
        return textResult(
          `India Code (official, ${result.sourceUrl}) text of Section ${result.sectionNo}, ${result.actName}:\n\n` +
            `${result.text}\n\nCompare this against what Indian Kanoon gave you. If they substantively match, tag ` +
            `the section [Verified: India Code]. If they conflict, tag it [Discrepancy — see note] and report ` +
            `the conflict rather than picking one silently.${suffix}`,
        );
      } catch (err) {
        return textResult(`India Code cross-check failed: ${(err as Error).message}`, true);
      }
    },
    { annotations: { readOnlyHint: true } },
  );

  return createSdkMcpServer({
    name: 'indiacode',
    version: '0.1.0',
    tools: [verify],
  });
}

/** Fully-qualified tool names for the allowlist (mcp__<server>__<tool>). */
export const INDIACODE_TOOL_NAMES = ['mcp__indiacode__verify_indian_statute_section'];
