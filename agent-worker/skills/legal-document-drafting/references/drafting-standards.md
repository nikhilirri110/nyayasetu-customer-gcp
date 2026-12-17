# Drafting Standards (apply to every document)

These rules are the difference between a draft that reads as competent and one a
partner sends back. Apply them silently; do not explain them in the document.

## 1. Defined terms

- Define a term the first time it appears, in parentheses with quotation marks
  and bold in contracts: `Acme Holdings, Inc. (**"Acme"**)`. In court filings
  use plain quotes: `Acme Holdings, Inc. ("Acme")`.
- Capitalise defined terms consistently; never use a lowercase version to mean
  the defined thing.
- A term used once needs no definition. A term used with two meanings needs two
  definitions.
- In contracts, collect definitions in a Definitions section when there are more
  than about eight; otherwise define inline.
- "Agreement" means the whole instrument including schedules; say so once.
- Avoid nested definitions that loop. Check every defined term resolves to
  plain words.

## 2. Numbering and cross-references

- Use the helper's real Word numbering (`doc.numbered`, `doc.clause`). Never
  type "1." at the start of a paragraph.
- Contracts: `1`, `1.1`, `1.1(a)`, `1.1(a)(i)`. Court filings: Roman numeral
  argument headings (`I.`, `II.`), letters for sub-arguments (`A.`, `B.`),
  numbered paragraphs in complaints and declarations.
- Cross-reference by number and, in contracts, by heading in parentheses:
  "subject to Section 9.2 (Limitation of Liability)". After reordering, re-check
  every cross-reference.
- Never cross-reference "above" or "below" without a number.

## 3. Parties, dates, money, and quantities

- Full legal name on first use with entity type and jurisdiction of formation:
  "Beta Corp., a Delaware corporation". Then the defined short form.
- Dates: one format per document. US filings: "September 13, 2026". India:
  "13 September 2026". Never "9/13/26".
- Money: `$1,250,000` (with currency code when ambiguous: `USD 1,250,000`,
  `INR 25,00,000` in Indian lakh grouping or `₹25,00,000`). Write words and
  figures only where the form demands it: "Two Hundred Fifty Thousand Dollars
  ($250,000)". If you do both, they must match.
- Percentages as figures: "twelve percent (12%)" only in promissory instruments;
  otherwise "12%".
- Time periods: state the trigger and the counting rule: "within thirty (30) days
  after receipt of written notice".

## 4. Ambiguity checklist

Search your draft for each of these before building:

| Trap | Rule |
|---|---|
| **and/or** | Never. Write "A or B, or both" or restructure. |
| **shall / will / may / must** | *shall* = obligation on a party; *may* = discretion; *must* = condition; *will* = future fact. Do not use *shall* for non-parties or for statements of fact. |
| **unless / except / provided that** | Put the exception in its own sentence or sub-clause; never stack two provisos. |
| **including** | Write "including, without limitation" once in an interpretation clause, then plain "including". |
| **reasonable / material / promptly** | Acceptable when deliberate; define if a threshold matters ("Material Adverse Effect"). |
| **herein / thereof / aforesaid** | Delete. Say what you mean. |
| **respectively** | Confirm the pairing is unambiguous; usually restructure. |
| **negatives** | "not less than" → "at least"; avoid double negatives. |
| **pronouns** | Replace "it/they" with the defined term where the antecedent could be misread. |
| **dangling modifiers** | "Upon termination, the Licensee shall return…" — check the subject. |
| **lists** | Parallel grammar; state whether "and" or "or" governs; use (a), (b) for anything with more than two items. |

## 5. Plain-language and gender-neutral drafting

- Prefer the active voice and the shortest accurate sentence.
- Use "the Buyer", "the Employee", "Counsel" instead of "he or she". Never
  "he/she". Rewrite rather than pluralise into ambiguity.
- One idea per sentence in operative provisions. Long sentences are acceptable in
  recitals and argument only when the structure stays visible.
- Delete throat-clearing: "It is hereby agreed that", "It should be noted that",
  "In this regard".
- Use headings that describe content ("Payment Terms", not "Article IV").

## 6. Citations

### United States (Bluebook, court-document form)

- Cases: *Name v. Name*, Vol. Reporter Page, Pin (Court Year). Example form:
  *Bell Atl. Corp. v. Twombly*, 550 U.S. 544, 570 (2007). Italicise case names in
  court documents; use the reporter and pin cite the tool returned. Short form
  after the first cite: *Twombly*, 550 U.S. at 570.
- Statutes: 28 U.S.C. § 1332(a); Cal. Civ. Proc. Code § 430.10. Rules: Fed. R.
  Civ. P. 12(b)(6); Fed. R. Evid. 408.
- Signals: no signal for direct support; *See* for inferential support; *See
  also*; *Cf.*; *But see*. Italicise signals.
- Parentheticals explain why the authority matters: "(holding that …)".
- Only cite what a tool retrieved this turn. If the tool gave a CourtListener URL
  but no reporter citation, cite as: *Name v. Name*, No. [docket] (Court [date])
  with the docket number the tool returned, and flag that the reporter cite
  should be confirmed. Never reconstruct volume/page numbers.
- In chat, append `[[@url]]` after the sentence the authority supports; in the
  document, use the formal cite (footnote for letters and memos, inline for
  briefs).

### India

- Supreme Court / High Courts: *Name v. Name*, (Year) Vol SCC Page, or the
  neutral citation (e.g. 2024 INSC 123) where the tool provides it; AIR form
  (AIR 2010 SC 1234) when that is what the source gives. Use the citation the
  document text itself carries; if none, cite the Indian Kanoon document as
  "*Name v. Name* (Court, date)" and flag it.
- Statutes: "Section 34 of the Arbitration and Conciliation Act, 1996";
  "Article 226 of the Constitution of India". Post-1 July 2024 criminal matters:
  BNS / BNSS / BSA section numbers, with the IPC/CrPC/IEA equivalent in
  parentheses only when the matter straddles the cut-over date. Confirm the
  successor section with `verify_indian_statute_section` where available.
- Paragraph pin cites: "at para 12".

### Citing local rules and deadlines

State rule numbers only when verified; otherwise write "confirm the current
local rule" or cite the general rule (e.g. "the applicable meet-and-confer
requirement") and flag it in the final message. A wrong rule number in a filing
is worse than a bracket.

## 7. Placeholders

- Format: `[CLIENT NAME]`, `[DATE OF BREACH]`, `[INVOICE NUMBER]` — square
  brackets, capitals, descriptive. Use `doc.placeholder()` so the linter lists
  them.
- Use placeholders only for facts you genuinely cannot know from the request or
  the vault. Never bracket something the vault answers.
- Never leave a placeholder inside a defined term, a signature block name that
  the user supplied, or a dollar amount the user stated.
- List every placeholder in the final chat message.

## 8. Never invent

- Facts not in the request or the vault (dates, amounts, what a witness said,
  what a contract clause says).
- Citations, docket numbers, reporter volumes, holdings, quotations.
- Rule numbers, filing deadlines, fee amounts you did not verify this turn.
- Names of judges, opposing counsel, or court divisions.
- A party's intent or knowledge ("Defendant knew…") without record support —
  plead it "on information and belief" where the form permits and the facts
  justify it.

## 9. Formatting conventions by family (defaults)

| Family | Font/size | Spacing | Indent | Numbering |
|---|---|---|---|---|
| US court filings | Times New Roman 12 (14 where required) | Double; single in caption, block quotes, footnotes | 0.5" first line | Numbered paragraphs (complaints/declarations); I/A/1 headings (briefs) |
| Contracts | Times New Roman or Calibri 11–12 | Single, 6–12pt after | Hanging for clauses | 1 / 1.1 / (a) / (i) |
| Letters | Times New Roman 12 | Single | None; block paragraphs | Rarely; use headings |
| Memos | Times New Roman 12 | Single or 1.15 | None | Headings; numbered issues |
| India court documents | Times New Roman 12–14 | 1.5 or double | 0.5" | Numbered paragraphs; annexure labels |

Always: 1" margins, page numbers in the footer, one title only.

## 10. Before you build — the ten-second pass

1. Read the draft as the recipient. Is anything unclear on first reading?
2. Search for "and/or", "shall" applied to a non-party, "herein", double
   negatives, and every `[`.
3. Check the first and last paragraph — they carry the reader's impression.
4. Confirm every number, name, and date matches its source.
