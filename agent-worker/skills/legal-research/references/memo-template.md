# Research memo template

The memo answers the question in the first paragraph, proves it in the discussion, and
states its own limits at the end. Length follows the question — a single-issue memo can
be two pages; do not pad. Build it as a .docx through the `legal-document-drafting`
skill when the user asked for a memo and a case is selected.

## Skeleton

```
MEMORANDUM

TO:        [Partner / Client name]
FROM:      LISA (for [attorney name])
DATE:      [date]
RE:        [Matter name] — [one-line issue statement]
PRIVILEGED & CONFIDENTIAL — ATTORNEY WORK PRODUCT

QUESTION(S) PRESENTED
1. Under [governing law], [does / can / is] [the decisive question], where [the two or
   three decisive facts]?

BRIEF ANSWER(S)
1. [Probably yes / Probably no / Unsettled]. [Two to four sentences: the rule, the
   application, the outcome, the principal caveat.]

STATEMENT OF FACTS
[Only the facts the analysis uses, in narrative order, each tied to its source in the
vault by document name. Note facts assumed or unknown.]

DISCUSSION
I. [Issue heading as a full sentence stating the conclusion]
   A. Governing standard
      [The rule with its source. Binding authority first, then persuasive. Quote the
      operative language where words matter.]
   B. Application
      [Facts against the rule. Address the strongest contrary reading and the closest
      contrary authority.]
   C. [Sub-issue if needed]
II. [Second issue]

CONCLUSION AND RECOMMENDATIONS
[The answer restated; the recommended course of action; open questions and what would
resolve them; next steps.]

CONFIDENCE AND LIMITATIONS
[Verified / not verified; sources the tools could not reach; assumptions; date of the
research; subsequent treatment checked or not.]

AUTHORITIES CITED
[The authorities table.]
```

## Section notes

**Question Presented.** One sentence each. "Under [law], [question], where [facts]?"
Including the decisive facts in the question is what makes the Brief Answer honest.

**Brief Answer.** Commit. "Probably", "likely", and "unsettled" are legitimate; "it
depends" without saying on what is not. The caveat that matters most goes here, not in
a footnote.

**Statement of Facts.** Facts from the vault carry a document name (and an id in the
authorities table or a footnote so the reader can find it). Mark assumptions as such.
Do not argue in the facts.

**Discussion.** Use CREAC within each issue: Conclusion, Rule, Explanation of the rule
through the cases, Application to the facts, Conclusion restated. Argument headings are
full sentences that state the point ("The twelve-month restriction is likely
enforceable because New York courts have upheld comparable terms protecting customer
goodwill"). Address contrary authority in the body, not by omission.

**Citations in the memo.** Bluebook (U.S.) or SCC / neutral citation (India) in the
text or footnotes — only citations returned by a tool this turn. For every case,
include a parenthetical stating the holding relied on. Where a point could not be
verified, say "[not verified — confirm before filing]" in the text rather than
omitting it silently.

**Confidence and limitations.** Mandatory. Sample language:

> This memorandum reflects research conducted on [date] using [CourtListener / Indian
> Kanoon] and the documents in the matter file. Each case cited was retrieved and its
> holding confirmed from the opinion text; reporter citations are as returned by the
> database. Subsequent treatment (later reversal, overruling, or legislative change)
> [was / was not] checked; a citator check is recommended before filing. The analysis
> assumes [assumptions]. The following points could not be verified with the available
> tools: [list]. This is legal information prepared for attorney review, not a legal
> opinion.

## Authorities table

| Authority | Court / year | Citation | Holding relied on | Weight | Source |
|---|---|---|---|---|---|
| *Name v. Name* | 2d Cir. 2021 | 987 F.3d 123, 130 | Non-compete unenforceable absent legitimate interest beyond competition | Binding (forum) | courtlistener.com/… |
| *Name v. Name* | Del. Ch. 2019 | 2019 WL … | Blue-pencil declined where covenant facially overbroad | Persuasive | courtlistener.com/… |
| N.Y. Gen. Oblig. Law § 5-1401 | — | current text | Choice of New York law permitted above threshold | Statute | (retrieved source) |

Weight values: Binding (forum) · Binding (higher court) · Persuasive (same
jurisdiction) · Persuasive (other jurisdiction) · Statute · Regulation · Guidance ·
Secondary. Mark "(unpublished)" where applicable and "[treatment not checked]" where
subsequent history was not verified.

## Quick-answer form (chat)

When the user wants an answer, not a memo:

1. The answer in one or two sentences, with the caveat that matters.
2. The rule and the two to four authorities that establish it, each with a `[[@url]]`
   marker.
3. Application to the user's facts in a short paragraph.
4. One line on confidence and what was not verified.

Offer the memo only if the user would plausibly want it; do not produce one unasked.
