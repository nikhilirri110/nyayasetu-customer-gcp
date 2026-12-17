# Query craft

How to turn a legal question into searches that find the controlling authority on the
first pass. The tools behave differently; write for each.

## 1. Start from the frame, not the topic

Take the framed issue (issue + jurisdiction + posture + date) and extract:

- the **legal concept** (the doctrine, element, or standard in dispute);
- the **fact pattern** that makes it hard (the two or three facts a court would find
  decisive);
- the **procedural hook** (what motion, what stage, what remedy);
- **constraints** (court, date window, statute).

Bad: `non-compete`. Good: "whether a twelve-month nationwide non-compete against a
mid-level sales employee is enforceable where the employer's only claimed interest is
customer goodwill", forum New York, posture opposing a preliminary injunction.

## 2. CourtListener (`case-law-researcher`, semantic search on)

Semantic search rewards natural-language *fact pattern* phrasing. Batch 2–4 phrasings of
the same issue into one `search_case_law` call (they run in parallel and cost one
request each against a tight per-task budget), then refine at most once.

Write the phrasings to cover different angles:

1. **Doctrinal** — the rule stated as a proposition: "employer must show legitimate
   business interest beyond preventing competition to enforce non-compete".
2. **Factual** — the scenario a court would describe: "sales employee left for
   competitor, twelve-month restriction, customer goodwill interest".
3. **Procedural** — the posture: "preliminary injunction denied non-compete overbroad
   geographic scope".
4. **Counter** — the opposing side's best framing, so contrary authority surfaces:
   "non-compete enforced against salesperson trade secrets customer relationships".

Filters:
- `court` — resolve with `find_courts` first ("New York" → the state courts and the
  federal courts sitting there; decide which you want). Pass several ids
  space-separated. Search the binding courts first; widen only if empty.
- `filedAfter` — use a date window when currency matters (a recent doctrinal shift,
  "cases in the last three years"). For "recent cases in X" browsing, set
  `orderBy="dateFiled"` and an empty query.
- `semantic=false` only for an exact phrase, a known case name, or a boolean expression
  ("qualified immunity" AND "excessive force" AND handcuff*).

Then verify: `get_case_law_opinion` on the handful of ids you will actually cite (each
once), `lookup_citations` for any reporter cite you intend to write.

## 3. Indian Kanoon (`case-law-researcher-in`)

Keyword search, not semantic. Write a **short, natural phrase of the decisive legal
terms** as Indian judgments use them — no boolean operators, no long sentences.

- Use the vocabulary of the judgments: "anticipatory bail" not "pre-arrest bail";
  "specific performance agreement to sell" not "forced completion of a sale contract";
  "restraint of trade Section 27" for non-competes.
- Include a section number only when confident it applies. A wrong section skews the
  ranking toward irrelevant cases.
- Include the court name only when you must ("Supreme Court" is often worth adding to
  surface binding authority first).
- One well-chosen query, read the candidates (title, court, date, headline), pick the
  1–3 worth opening, fetch those. Refine wording or page before fetching marginal hits.

Verify statute sections with `verify_indian_statute_section` and act on currency
warnings (see `india-authority-hierarchy.md` §3).

## 4. Web research (`web-researcher`) — non-precedential facts only

Use for agency guidance, fee schedules, effective dates, rule amendments, court notices,
and news of a decision you will then retrieve properly through the case-law tools. Ask
for primary/official sources and dates. Never accept a case citation from a web page as
authority — it is a lead to verify, nothing more.

## 5. Vault research (`case-file-researcher`)

Give the researcher the question, not a keyword: "what does the record show about
when the employee first contacted competitor customers, with document names and
quotes". Ask for file ids so the main agent can re-fetch. For a single known document,
`fetch_file_content` directly.

## 6. Reading the results

- **Too many hits** — add the procedural hook or a distinguishing fact; narrow the
  court; add a date window.
- **Nothing on point** — the issue may be framed too narrowly (drop a fact), the
  vocabulary may be wrong (use the court's terms), or there may genuinely be no
  authority — say so rather than stretching a near-miss.
- **Only old cases** — check for a later statute or higher-court decision before
  treating the doctrine as settled.
- **Only trial-court decisions** — the question may be unsettled at the appellate
  level; say so and weigh accordingly.
- **The snippet looks perfect** — that is exactly when to read the whole opinion. Many
  perfect snippets are the court summarizing the losing argument.

## 7. Budget discipline

CourtListener allows only a handful of requests per task. Plan: one batched search (2–4
queries) → read 2–4 opinions → one citation lookup → at most one refining search. If the
budget or a rate limit is hit, report what was found and what remains unverified; never
loop on retries.

## 8. Record what you did

The final answer or memo should let a reader reconstruct the research: which courts
were searched, what date window, how many candidates were reviewed, which were rejected
and why (briefly). That record is what turns "I found three cases" into a defensible
research product.
