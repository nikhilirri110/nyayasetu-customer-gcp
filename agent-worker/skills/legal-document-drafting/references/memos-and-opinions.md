# Memos and Opinions

Internal work product. The reader is a partner, a client, or a board who wants
the answer first and the reasoning second. Single spacing, headings, no caption.
Header "PRIVILEGED & CONFIDENTIAL / ATTORNEY WORK PRODUCT" on anything prepared
in anticipation of litigation or for a client.

## Research memo

```
MEMORANDUM

TO:      [Partner / Client]
FROM:    LISA (draft for [Attorney]) — or the attorney's name if instructed
DATE:    [DATE]
RE:      [Matter] — [Precise question, e.g. "Enforceability of the non-compete in Roe's employment agreement under California law"]
```

Then, in this order:

1. **Question(s) Presented** — one sentence each, framed as "Under [law], does
   [legally significant fact] [legal consequence]?" Number them if more than one.
2. **Brief Answer(s)** — "Probably not." / "Yes." followed by two to four
   sentences of reasoning. Match the numbering of the questions. Give a
   confidence level in words ("likely", "uncertain — the authority is split").
3. **Facts** — the facts the analysis rests on, from the vault, with document
   references. Note assumptions explicitly ("This memo assumes Roe signed the
   agreement in California; the vault does not confirm the place of signing.").
4. **Discussion** — for each question, CREAC:
   - **Conclusion** (one sentence)
   - **Rule** — the governing rule with verified authority; explain the rule's
     elements or factors; note splits.
   - **Explanation** — how courts have applied the rule (1–3 illustrative cases
     from the researcher briefing with parentheticals; quote the key language
     where the tool returned it).
   - **Application** — apply to these facts; address the counter-argument;
     distinguish adverse authority honestly.
   - **Conclusion** restated with any conditions.
   Use `doc.heading(..., level=2)` for each question and `level=3` for the
   sub-parts. Citations via `doc.footnote` (or inline if the firm's style).
5. **Conclusion and Recommendations** — what to do next; open questions;
   further research needed.
6. **Confidence and Limitations** — always include: which sources were verified
   this turn, which points rest on general knowledge, any jurisdictional or
   factual gaps, and the date of the research. Example: "Authorities were
   retrieved from CourtListener on [DATE]; subsequent history was not checked
   beyond what the tool returned. The memo does not address [X]."

Length: as long as needed, no longer. Most questions fit in 3–6 pages.

## Case assessment / early case evaluation memo

For a new matter or a settlement decision:

1. Summary and recommendation (one paragraph).
2. Facts and procedural posture.
3. Claims and defences — element by element, with the evidence for each in a
   `doc.table([["Element", "Evidence for", "Evidence against", "Assessment"]...])`.
4. Key legal issues (brief CREAC each).
5. Damages / exposure — categories, ranges, basis; fee-shifting exposure.
6. Strengths, weaknesses, risks (including procedural: limitations, venue,
   arbitration clause, class-action exposure).
7. Strategy options with cost and timing (motion practice, early mediation,
   discovery plan) and a recommendation.
8. Immediate action items (litigation hold, insurance notice, key witnesses,
   deadlines).
9. Confidence and limitations.

## Client-facing advisory memo

Same as a research memo but written for a non-lawyer: the answer and what it
means for them in the first paragraph; fewer citations (footnoted); options
with practical consequences; clear recommendation; next steps. Avoid Latin and
statute numbers in the body text.

## Board / executive memo

One page if possible. Headings: Purpose; Background; Analysis (bullets);
Options (table: option, benefits, risks, cost); Recommendation; Requested
Action (the resolution the board is asked to pass). Attach the full analysis as
an appendix. Mark privileged if prepared by counsel for legal advice.

## Deal / transaction memo (issues list)

Table-driven: `doc.table([["#", "Section", "Issue", "Client position", "Counterparty position", "Recommendation"]...])`,
preceded by a two-paragraph summary of the state of negotiations and the three
open points that matter. Used for negotiation calls.

## Writing rules for memos

- Answer first, always. If the reader stops after the Brief Answer, they should
  know what to do.
- Distinguish law from facts from assumptions. Label assumptions.
- Cite only what the case-law researcher or a tool returned this turn; use the
  formal cite in the footnote and, in chat, the `[[@url]]` marker.
- Adverse authority must be addressed, not omitted.
- Quantify where possible (ranges, probabilities in words, dollar exposure).
- Do not pad with general legal background the reader already knows.
- Dates and document references for every fact.

## Worked skeleton — research memo

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=1.0)
doc.header_footer(header_text="PRIVILEGED & CONFIDENTIAL — ATTORNEY WORK PRODUCT", page_numbers=True)
doc.title("MEMORANDUM")
doc.table([["TO:", "[PARTNER]"], ["FROM:", "[ATTORNEY]"], ["DATE:", doc.placeholder("DATE")],
           ["RE:", "Roe v. Acme — Enforceability of the Non-Compete Under California Law"]], header=False, col_widths_in=[1.0, 5.5])
doc.heading("Question Presented", level=2)
doc.para("Under California law, is the twelve-month post-employment non-compete in Section 8 of Roe's Employment Agreement enforceable against her?", indent=False)
doc.heading("Brief Answer", level=2)
doc.para("Probably not. ...", indent=False)
doc.heading("Facts", level=2)
doc.para("...", indent=False)
doc.heading("Discussion", level=2)
doc.heading("A. The governing rule", level=3)
doc.footnote("California voids most post-employment restraints on trade.", "Cal. Bus. & Prof. Code § 16600 [verify current text this turn].")
doc.heading("B. Application", level=3)
doc.para("...", indent=False)
doc.heading("Conclusion and Recommendations", level=2)
doc.para("...", indent=False)
doc.heading("Confidence and Limitations", level=2)
doc.para("Authorities were retrieved on [DATE] via CourtListener; ...", indent=False)
doc.save("Memo_Roe_NonCompete_Enforceability.docx")
```

## Common defects

- Brief Answer that restates the question instead of answering it.
- Facts section that argues; discussion that introduces new facts.
- Rule stated without authority, or authority cited from memory.
- Adverse cases ignored.
- No limitations section; no date of research.
- Recommendations that are not actionable.
