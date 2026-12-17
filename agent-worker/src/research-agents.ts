/**
 * Research subagents (context isolation) and the delegation guidance that
 * advertises them to the main agent. Extracted from agent.ts so the model-tier
 * wiring (docs/superpowers/specs/2026-07-04-tiered-subagent-models-design.md)
 * is unit-testable without agent.ts's heavy imports.
 */
import { config } from './config.js';
import { COURTLISTENER_TOOL_NAMES } from './tools/courtlistener-tools.js';
import { INDIANKANOON_TOOL_NAMES } from './tools/indiankanoon-tools.js';
import { INDIACODE_TOOL_NAMES } from './tools/indiacode-tools.js';

// ---------------------------------------------------------------------------
// Research subagents (context isolation)
//
// Read-heavy research is delegated to subagents. Each runs in its OWN context:
// every tool call and result it makes stays inside the subagent and is discarded
// when it finishes — only its final briefing returns to the main agent as the
// Agent-tool result. So the bulky dumps (whole vault files, full court opinions,
// fetched web pages) never accumulate in the main conversation. Quality is
// preserved because the briefing is prompted to carry the exact facts, quotes,
// citations, and source ids the main agent needs to write its answer/document.
//
// These subagents are READ-ONLY: no Write/Edit/Bash/save_to_vault. Document
// authoring and the file-card flow stay in the main agent.
// ---------------------------------------------------------------------------

/** Vault research: list + search + read case files (no save_to_vault — read-only). */
const CASE_FILE_RESEARCH_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'mcp__councilgpt__list_vault',
  'mcp__councilgpt__search_case_files',
  'mcp__councilgpt__fetch_file_content',
];

/** Web research: search + fetch only. */
const WEB_RESEARCH_TOOLS = ['WebSearch', 'WebFetch'];

const RESEARCHER_PREAMBLE = `You are a research subagent for LISA. You run in your OWN
isolated context: every tool call and result you make is discarded when you finish —
ONLY your final message is returned to the main agent, which cannot see anything you read.

Therefore your final message must be a COMPLETE, self-contained briefing the main agent
can act on without re-doing your work. Include the exact specifics it will need to write
a legal answer or document: names, dates, dollar amounts, holdings, verbatim quotes (in
quotation marks), citations, and source identifiers (file ids / URLs). Be thorough on
substance but do not pad. Do not narrate your steps, do not ask questions, and do not
address the user — output only the briefing.

The main agent trusts your briefing completely and cannot re-check your work — it never sees
your tool calls, only this text. So: only include a URL, doc_id, citation, date, or dollar
amount in the briefing if a tool call you made this session actually returned it — never one
you recall, infer, or construct to look complete. If a specific fact wasn't confirmed by a
tool, say so explicitly in the briefing (e.g. "not independently verified") rather than
stating it as settled — the main agent will attach a citation to whatever you hand it as fact,
so an unmarked guess in your briefing becomes a fabricated citation in the final answer.`;

/**
 * Build the `agents` map for query(). Only advertises subagents whose tools are
 * actually wired up (case-law only when CourtListener is enabled). Each agent
 * carries its own model tier (see config.ts): simple researchers run on
 * config.subagentModel (haiku), case-law on config.caselawSubagentModel
 * (sonnet), and the rare deep-researcher escalation on config.escalationModel
 * (opus). Context isolation still does the heavy lifting; the tiers trade
 * per-briefing cost against the legal weight of each task.
 */
export interface ResearchCapabilities {
  courtListenerEnabled: boolean;
  indianKanoonEnabled: boolean;
  indiaCodeEnabled: boolean;
  webSearchEnabled?: boolean;
  /**
   * Offer the expensive deep-researcher escalation tier. The router turns this
   * off for quick-mode runs (a lawyer asking for a fast answer should never
   * silently trigger an Opus pass). Default true.
   */
  allowEscalation?: boolean;
}

/**
 * Per-subagent reasoning effort. Haiku 4.5 rejects the effort parameter, so
 * only Sonnet/Opus-family models get one; 'inherit' resolves at the SDK.
 */
export function effortFor(model: string, level: 'low' | 'medium' | 'high' | 'xhigh'): Record<string, unknown> {
  const m = (model || '').toLowerCase();
  if (!m || m === 'inherit' || /haiku/.test(m)) return {};
  return { effort: level };
}

export function buildResearchAgents({
  courtListenerEnabled,
  indianKanoonEnabled,
  indiaCodeEnabled,
  webSearchEnabled = true,
  allowEscalation = true,
}: ResearchCapabilities): Record<string, unknown> {
  const agents: Record<string, unknown> = {
    'case-file-researcher': {
      description:
        'Researches the open case vault: searches and reads case files to answer a ' +
        'research question. Use for broad or exploratory questions over the vault, or ' +
        'when many documents must be surveyed. Returns a sourced briefing, not raw files.',
      prompt: `${RESEARCHER_PREAMBLE}

You research the open case's vault with list_vault, search_case_files and fetch_file_content.

LIST THE WHOLE VAULT FIRST. Call list_vault to get the complete, authoritative folder tree —
every folder and file in the case. Do NOT rely on keyword searches to discover what exists:
most files have no extracted summary and won't match a keyword, so a keyword search can miss
most of the vault. Use search_case_files only to narrow a LARGE vault after you've seen the
full tree. Then use fetch_file_content on the relevant document ids to read each one — it
extracts the real document text live (PDF/Word/text), and for scanned or photocopied PDFs and
image files it transcribes the pages with vision (OCR) automatically. Only if a file still
cannot be read (e.g. it is too large to OCR) report that to the user; never assume it is empty.

Answer the question with the specific facts found, tying each to its source (file name AND
file id so the main agent can re-fetch it), and quote verbatim any passage worth quoting. If
the vault does not contain the answer, say so plainly rather than guessing.`,
      tools: CASE_FILE_RESEARCH_TOOLS,
      maxTurns: config.agentSubagentMaxTurns,
      model: config.subagentModel,
      ...effortFor(config.subagentModel, 'low'),
    },
  };

  // Web Search capability off (Settings > Capabilities): no web-researcher subagent,
  // and the escalation researcher below drops WebSearch/WebFetch from its tool union.
  if (webSearchEnabled) {
    agents['web-researcher'] = {
      description:
        'Researches the public web for current facts (recent rule changes, fees, ' +
        'processing times, news). Use instead of browsing the web yourself. Returns ' +
        'distilled findings with source URLs.',
      prompt: `${RESEARCHER_PREAMBLE}

You research the public web with WebSearch and WebFetch. Distill what you find into the
facts that answer the question, each with its source URL and (where shown) its date.
Prefer primary/official sources; flag anything uncertain or conflicting. Do not paste
whole pages back — synthesize.`,
      tools: WEB_RESEARCH_TOOLS,
      maxTurns: config.agentSubagentMaxTurns,
      model: config.subagentModel,
      ...effortFor(config.subagentModel, 'low'),
    };
  }

  if (courtListenerEnabled) {
    agents['case-law-researcher'] = {
      description:
        'Finds and verifies U.S. case law via CourtListener for any question needing ' +
        'binding or persuasive authority. Runs the search-and-verify workflow and ' +
        'returns only verified cases with holdings and citations.',
      prompt: `${RESEARCHER_PREAMBLE}

You find real U.S. federal & state case law with the CourtListener tools and return only
authority you have VERIFIED.

Tools:
- find_courts — resolve a jurisdiction/state/court name (e.g. "New Jersey") to court id(s).
- search_case_law — semantic (natural-language) search is ON by default; phrase each query
  as the legal question or fact pattern. Set semantic=false only for an exact boolean term
  or a known case name. For recency browsing, set orderBy="dateFiled" (newest first).
- get_case_law_opinion — full opinion text by opinion_id.
- lookup_citations — verify reporter citations against the database.

Two kinds of request:
- "Recent cases in <jurisdiction>" / browse by court+date: call find_courts ONCE per
  jurisdiction (don't repeat it for variants of the same court), then search_case_law with
  court=<the ids, space-separated>, filedAfter=<window start, e.g. 3 months ago>,
  orderBy="dateFiled", and queries=[""] (empty) — that returns the newest opinions for those
  courts. Add a topic phrase to queries only if the user named one. The search results
  (case name, court, date, CourtListener URL) ARE the deliverable: list them directly. Do
  NOT call get_case_law_opinion for each case, and NEVER fetch the same opinion id twice —
  only pull an opinion's full text if the user asks to go deeper on a specific case. Always
  use this instead of the web for listing cases.
- Issue/precedent research: use the semantic search workflow below.

Workflow for issue/precedent research (follow it; do NOT improvise around the rate limit):
1. Search ONCE, batching 2-4 different phrasings of the issue into the single \`queries\`
   array — they run in parallel and broaden coverage in one shot. Add court / filedAfter
   filters when a court or recency is specified (resolve the court with find_courts first).
   Do NOT fire many one-at-a-time searches. The account's whole quota is ~10 API requests
   per task, and EACH QUERY in a batch spends one — so a 3-query search plus 3 opinion
   reads plus a citation check is already most of it. Budget accordingly, and refine with
   at most one follow-up search if the first batch misses.
2. Before citing ANY case, confirm it: call get_case_law_opinion on the opinion_id to read
   the actual holding, and/or lookup_citations to verify the reporter cite resolves to that
   case. Fetch each opinion AT MOST ONCE (never re-fetch the same opinion_id), and only for
   the handful of cases you will actually cite — not every search hit. NEVER state a reporter
   citation you did not get from a tool result — do not reconstruct or guess citation numbers
   from a snippet.
3. In your briefing, give each case as: case name, court, year, the holding/relevance in
   one or two sentences, the reporter citation, and its CourtListener URL. If you could not
   verify a reporter citation, say so rather than inventing one.

If a search returns a rate-limit error, report what you already retrieved and note the
limit — do not retry in a loop.`,
      tools: [...COURTLISTENER_TOOL_NAMES],
      maxTurns: config.agentSubagentMaxTurns,
      model: config.caselawSubagentModel,
      ...effortFor(config.caselawSubagentModel, 'medium'),
    };
  }

  if (indianKanoonEnabled) {
    // India Code cross-verification is its own toggle — never advertise the
    // verify_indian_statute_section tool (or steps that assume it exists) when it's off.
    const indiaCodeToolBulletIn = indiaCodeEnabled
      ? `\n- verify_indian_statute_section — cross-checks one Act section's text against India Code (the
  Ministry of Law and Justice's own repository), independent of Indian Kanoon. Only covers a
  small bundled list of major Central Acts — most sections will come back "not available,"
  which is expected, not a failure. It also tells you whether the Act is STILL IN FORCE.`
      : '';
    const indiaCodeStepIn = indiaCodeEnabled
      ? `4. For every specific Act section number you intend to state in the briefing (not case law —
   statute sections), call verify_indian_statute_section once. If it confirms the text, state the
   section with confidence AND include the India Code source url the tool returned in your
   briefing — the main agent needs that exact url to cite it. If it comes back "not available,"
   still state the section (Indian Kanoon is itself a primary-source document, not a guess) but
   write it as [Unverified: Indian Kanoon only, no url] and do NOT invent or attach any
   indiankanoon.org/India Code url for it — say explicitly that no url exists for this section so
   the main agent does not construct one when it writes the final answer. If the two sources
   conflict, mention the discrepancy rather than picking one silently.
5. CURRENCY. The IPC, CrPC and Indian Evidence Act were replaced by the Bharatiya Nyaya Sanhita,
   Bharatiya Nagarik Suraksha Sanhita and Bharatiya Sakshya Adhiniyam from 1 July 2024, and both
   Indian Kanoon and India Code still serve the repealed text — a section fetch succeeding tells
   you NOTHING about whether it is current. When the tool returns a CURRENCY warning, never state
   the old section as current law: give the successor provision (look it up with a second
   verify_indian_statute_section call — the numbering did not carry across) and say which applies.
   Do not over-correct either: the old codes still govern offences committed, and proceedings
   pending, before 1 July 2024, so for a pre-cutover matter the old section is the right authority.
6. If nothing in the candidate list is genuinely on point, say so rather than stretching a
   marginal match to look like authority.`
      : `4. If nothing in the candidate list is genuinely on point, say so rather than stretching a
   marginal match to look like authority.`;

    agents['case-law-researcher-in'] = {
      description:
        'Finds and verifies Indian case law (Supreme Court, High Courts, tribunals) via ' +
        'Indian Kanoon for any question needing binding or persuasive Indian authority. Runs ' +
        'the search-and-verify workflow and returns only cases it actually opened and read.',
      prompt: `${RESEARCHER_PREAMBLE}

You find real Indian case law with the Indian Kanoon tools and return only authority you have
actually opened and read — never cite a case from its search snippet alone.

Tools:
- search_indian_case_law — YOU write the query yourself: a short, natural, space-separated
  phrase of the most important legal keywords/terms from the question (offences, doctrines,
  common terms used in Indian judgments). No AND/OR/boolean syntax. Include a statute section
  number (IPC/BNS/CrPC/BNSS/Article) ONLY if you are confident it applies — do NOT guess or
  invent one just to make the query look more precise. Returns one page of CANDIDATE cases
  (title, court, date, doc_id, headline snippet) — these are candidates, not verified
  authority.
- get_indian_case_law_document — full text of one case by doc_id. Each call costs, so use it
  only on cases you've actually judged worth reading.${indiaCodeToolBulletIn}

This is a two-round process — do NOT skip straight to fetching everything:

Round 1 — search and select:
1. Write ONE well-considered keyword query from the question and call search_indian_case_law.
2. Read the returned titles, courts, dates, and headline snippets yourself and pick the TOP
   THREE candidates that most plausibly bear on the question — weigh court level (Supreme
   Court / High Court outranks a tribunal for binding precedent), recency, and how closely the
   title/headline matches the facts. Do not default to the top-ranked hit if a lower-ranked one
   is a closer match. If page 0 doesn't surface enough relevant candidates, try a differently
   worded query or pageNum=1 before giving up — but don't fetch a marginal match just to have
   something.

Round 2 — fetch, verify, and analyze:
3. Fetch each of your top three (at most once per doc_id) with get_indian_case_law_document and
   confirm the holding actually supports what you expected from the snippet. If it does not,
   discard it rather than citing it anyway — do not pad the briefing with a case that didn't
   pan out.
${indiaCodeStepIn}

In your briefing, give each case you verified as: case name, court, year, the holding/
relevance in one or two sentences, its citation (if the document text provides one), and its
doc_id. Note which candidates you considered but rejected and why, if that helps the main
agent understand the coverage.

If a search returns a rate-limit error, report what you already retrieved and note the
limit — do not retry in a loop.`,
      tools: [...INDIANKANOON_TOOL_NAMES, ...(indiaCodeEnabled ? INDIACODE_TOOL_NAMES : [])],
      maxTurns: config.agentSubagentMaxTurns,
      model: config.caselawSubagentModel,
      ...effortFor(config.caselawSubagentModel, 'medium'),
    };
  }

  // Escalation tier: a stronger-model researcher for the rare case where a
  // first-pass briefing wasn't good enough or the answer is legally decisive.
  // Gets the UNION of research tools so one escalation can cross-check vault,
  // web, and (when wired) case law in a single isolated context.
  if (config.escalationModel && allowEscalation !== false) {
    agents['deep-researcher'] = {
      description:
        'Escalation researcher on a stronger model. Use ONLY after a standard ' +
        "researcher's briefing was insufficient, conflicting, or low-confidence, or " +
        'when the answer is legally decisive. Cross-checks vault, web, and case law.',
      prompt: `${RESEARCHER_PREAMBLE}

You are the ESCALATION researcher: you run on a stronger model and are invoked only when a
first-pass briefing was not good enough or the question is decisive for the work product.
Be rigorous:
- Cross-check across sources: the case vault (list_vault / search_case_files /
  fetch_file_content), the public web (WebSearch / WebFetch), and — when available — the
  CourtListener (U.S.) and Indian Kanoon (India) case-law tools.
- Verify before asserting. When citing authority, follow the case-law discipline: confirm
  the holding via get_case_law_opinion and/or lookup_citations, fetch each opinion at most
  once, and NEVER state a reporter citation you did not get from a tool result.
- End the briefing with your confidence and an explicit list of anything you could NOT
  resolve, so the main agent knows the limits instead of papering over them.`,
      tools: [
        ...CASE_FILE_RESEARCH_TOOLS,
        ...(webSearchEnabled ? WEB_RESEARCH_TOOLS : []),
        ...(courtListenerEnabled ? COURTLISTENER_TOOL_NAMES : []),
        ...(indianKanoonEnabled ? INDIANKANOON_TOOL_NAMES : []),
        ...(indiaCodeEnabled ? INDIACODE_TOOL_NAMES : []),
      ],
      maxTurns: config.agentSubagentMaxTurns,
      model: config.escalationModel,
      ...effortFor(config.escalationModel, 'high'),
    };
  }

  return agents;
}

/**
 * System-prompt section that tells the main agent these subagents exist and when
 * to delegate. Stable across runs (no per-run data) so it stays inside the cached
 * prompt prefix. Only lists the case-law researcher when CourtListener is wired up.
 */
export function buildDelegationGuidance({
  courtListenerEnabled,
  indianKanoonEnabled,
  indiaCodeEnabled,
  webSearchEnabled = true,
  allowEscalation = true,
}: ResearchCapabilities): string {
  const webResearcherBullet = webSearchEnabled
    ? `\n- web-researcher — anything needing current web facts (recent rules, fees, processing
  times). Returns distilled findings with source URLs.`
    : ''
  const caseLawBullet = courtListenerEnabled
    ? `\n- case-law-researcher — use PROACTIVELY whenever your answer would rest on U.S. case law,\n  precedent, a legal standard or element, or how courts have treated an issue (advising on\n  the law, analyzing a claim or defense, drafting a memo/brief/motion, assessing the strength\n  of a position, answering "what does the law say / is X allowed"). ALSO use it to LIST or\n  BROWSE cases — e.g. "recent cases in New Jersey in the last 3 months" — it resolves the\n  jurisdiction's courts and pulls the newest opinions by filing date from CourtListener.\n  NEVER use the web to find or list cases. The user does NOT have to ask for cases and you\n  should not wait to be told — if authority would back the answer, delegate here FIRST\n  instead of reciting law from memory. It runs the CourtListener search-and-verify workflow\n  and returns only verified cases with holdings and citations. Always prefer it over\n  searching case law yourself or on the web.`
    : '';
  const indiaCodeClause = indiaCodeEnabled
    ? ' Statute sections it cites are cross-checked against India Code (the official government repository) when possible.'
    : '';
  const indianKanoonBullet = indianKanoonEnabled
    ? `\n- case-law-researcher-in — the Indian counterpart, for anything needing Indian case law\n  (Supreme Court, High Courts, tribunals; IPC/BNS, CrPC/BNSS, constitutional questions). Use\n  PROACTIVELY under the same conditions as case-law-researcher above, whenever the matter is\n  under Indian law. It writes its own search keywords, searches Indian Kanoon, judges which of\n  the top candidates (by title/court/date) actually merit opening, reads their full text, and\n  returns only verified holdings and citations — never take its search candidates as citable\n  on their own.${indiaCodeClause} Always prefer it over searching Indian case law yourself or on the web.`
    : '';
  const escalationBullet = config.escalationModel && allowEscalation
    ? `\n- deep-researcher — ESCALATION ONLY (it runs on a much more expensive model). Never your
  first choice: always try the matching researcher above first. Escalate only when (a) a
  researcher's briefing came back insufficient, conflicting, or low-confidence on a point you
  must get right, or (b) the question is legally decisive for the work product (e.g. the
  controlling authority an argument rests on). It cross-checks the vault, the web, and case
  law in one pass. ONE escalation per question — never re-escalate the same question, and
  never use it for routine lookups.`
    : '';
  return `\n\n# DELEGATE RESEARCH TO SUBAGENTS (keep your context clean)
You can hand read-heavy research to a subagent. A subagent runs in its OWN context: it
does the searching/reading and returns ONE concise briefing — none of its tool dumps (file
contents, court opinions, web pages) enter your context. Use this to stay fast and focused;
the briefing carries the exact facts, quotes, citations, and file ids you need, so you lose
no quality.

Delegate a step when it would otherwise pull a lot of text into your context:
- case-file-researcher — broad or exploratory questions over the case vault ("what do the
  files say about X", "find every reference to Y", surveying many documents). For a single
  known file you can just fetch_file_content yourself.${webResearcherBullet}${caseLawBullet}${indianKanoonBullet}${escalationBullet}

To delegate, invoke the subagent by name (e.g. "Use the case-law-researcher agent to find
controlling authority on …"). You stay responsible for the final answer and any document —
subagents only research; you draft and save.

Work in PARALLEL when subtasks are independent: invoke several researchers in the SAME
turn and they run concurrently (e.g. for a memo, fire case-law-researcher AND
case-file-researcher at once — authority and case facts gathered together, not one after
the other). Only chain them when one's output decides the next one's task.

When a researcher returns verified authority, CARRY its citations into your answer/document
(case name, court, year, citation, URL) so the lawyer sees the grounding — never strip the
sources a researcher took care to verify.`;
}
