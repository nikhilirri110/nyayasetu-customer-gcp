---
name: legal-research
description: Answer legal questions with verified authority — frame the issue, run parallel research across case law, the vault, and current sources, verify every citation, and deliver a quick answer, research memo, or authorities table with stated confidence. Use whenever the answer depends on what the law is.
---

# Legal Research

The standard is the one a senior litigator applies to an associate's memo: the question
is framed precisely, the authority is real and read, binding is separated from
persuasive, contrary authority is acknowledged, and the answer states its own limits.
Everything below serves that standard.

## 1. Frame the question before searching

Write down, in one or two lines, before any tool call:

- **Issue** — the specific legal question, not the topic ("is a 12-month non-compete
  enforceable against a sales employee", not "non-competes").
- **Jurisdiction and forum** — which law governs, which court would hear it. If the
  user has not said and the case vault does not settle it, ask once; jurisdiction
  changes the answer more than anything else.
- **Posture** — advising, drafting, moving, opposing, appealing. It decides the standard
  of review and how much contrary authority matters.
- **Date of the operative events** — currency matters. India's IPC/CrPC/Evidence Act were
  replaced from 1 July 2024 by the BNS/BNSS/BSA for later offences; U.S. rules and statutes
  are amended; recent decisions overrule older ones.

When a matter is open, read the relevant vault documents (or delegate a sweep to
`case-file-researcher`) so the question is framed on the actual facts.

## 2. Know what binds

Read `references/us-authority-hierarchy.md` for U.S. matters and
`references/india-authority-hierarchy.md` for Indian matters before deciding what to
search and how to weigh what comes back. The short version: identify the court that
would decide, then the courts whose decisions bind it, then the persuasive tier.

## 3. Plan the research and run it in parallel

Fire independent researchers in the same turn:

- `case-law-researcher` (U.S., CourtListener) or `case-law-researcher-in` (India, Indian
  Kanoon, with `verify_indian_statute_section` for statute text) for authority.
- `case-file-researcher` for the facts and documents in the vault.
- `web-researcher` only for current, non-precedential facts — agency guidance, filing
  fees, effective dates, rule amendments. Never for case law.

Write the research question for each researcher precisely: the issue, jurisdiction,
posture, date window, and what a good answer looks like. Query craft is in
`references/query-craft.md` — semantic fact-pattern phrasing for CourtListener, short
keyword phrasing for Indian Kanoon, court filters, and date windows.

Do the case-law work yourself only when subagents are off; then follow the same
search → read → verify discipline with the tools directly.

## 4. Verify before you rely

- A citation exists only when a tool returned it this turn. Reporter cites, docket
  numbers, pin cites, and quotations come from the opinion text or `lookup_citations`,
  never from memory or a search snippet.
- Read the holding. A snippet that looks on point often is not; a case cited for a
  proposition must actually decide it. Distinguish holding from dicta.
- Check treatment where the tools allow (later opinions citing it; a larger bench or
  higher court on the same point). Where they do not, say the treatment is unverified.
- Quote verbatim when the words matter; paraphrase elsewhere and say so.
- Statutes: quote the operative language from a retrieved source and confirm the
  version in force on the operative date.

If a researcher's briefing marks a point unverified, carry that mark through; do not
launder an uncertain fact into a confident sentence.

## 5. Synthesize

Answer first, then the reasoning. Then:

- Separate binding from persuasive authority and say why each is which.
- Note splits and contrary authority; explain why the weight falls where you say it does.
- Apply the law to the facts in the vault, not to hypothetical facts.
- Identify what would change the answer (a fact, a jurisdiction, a date).

Cite in chat with a `[[@url]]` marker after each sourced claim, one marker per source,
only for sources actually retrieved this turn. Do not write bare URLs in prose.

## 6. Choose the output

| The user wants | Deliver |
|---|---|
| A quick answer | Chat: answer, key authority (2–4 cases), the caveat that matters. |
| A research memo | Question Presented / Brief Answer / Facts / Discussion / Conclusion, per `references/memo-template.md`. When a case is selected and the user asked for a memo, build it as a .docx through `legal-document-drafting` and `save_to_vault`; otherwise give it in chat. |
| The authorities | An authorities table: case, court, year, cite, holding, weight (binding / persuasive), url. |

Every memo, and any answer longer than a few paragraphs, ends with **Confidence and
limitations**: what was verified, what was not, what the tools could not reach, and the
assumptions made. This section is not optional.

## 7. When the case-law tools are off

If case search is disabled for the chat or no research key is configured, say so
plainly in the first line of the answer, give the general doctrine without any
specific citations, and tell the user what turning the tools on would add. Never
substitute web search results or remembered citations for case law.

## 8. Escalation

Use `deep-researcher` once per question, and only when a first-pass briefing was
insufficient, conflicting, or low-confidence on a point that decides the work product.
It is never the first call and never a routine second opinion.

## Quality bar

Before sending: every cited case was opened; every statute section quoted was retrieved;
the jurisdiction is stated; binding and persuasive are labeled; contrary authority is
addressed or its absence is stated; the confidence section is honest; nothing in the
answer would embarrass the lawyer if read aloud to the judge.
