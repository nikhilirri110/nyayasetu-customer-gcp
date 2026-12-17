---
name: contract-review
description: Review, redline, and compare contracts — issue-spotting by clause family, an issues table with risk ratings and fixes, native Word tracked-change redlines of vault .docx files, version comparison, and playbook conformance. Use when asked to review, mark up, compare, or assess an agreement.
---

# Contract Review

A good review tells the lawyer the five things that matter, proves each with the clause
text, proposes language that fixes it, and changes nothing that was not asked about.
The method below produces that.

## 1. Intake — settle the frame once

Before reading in depth, establish:

- **Whose side.** Which party the user represents. It changes every risk rating.
- **Deal type and stage.** NDA, MSA/SaaS, services, license, employment, lease, M&A
  ancillary; first draft, counterparty's turn, or final review.
- **Leverage and appetite.** A large customer reviewing a vendor form reads differently
  from a startup reviewing an enterprise paper. If unstated, assume balanced market
  terms and say so.
- **The user's playbook.** Any stated positions, fallbacks, or must-haves. If none,
  use `references/review-checklist.md` market positions as the baseline.

Ask these in ONE batched question only if the answers would change the review
materially and cannot be inferred from the document or the vault. Otherwise proceed on
stated assumptions.

## 2. Read the whole document

- Use `fetch_file_content` for the full text; use `materialize_document` when you need
  the original file (to check formatting, defined-term consistency with python, or to
  compare versions).
- For long or multi-document reviews, delegate a first pass to `case-file-researcher`
  with the checklist families you care about, then read the flagged clauses yourself.
- Build the defined-terms map first (term → definition → where used). Most drafting
  defects are definitional.
- Note the structure: recitals, definitions, operative terms, risk allocation,
  boilerplate, schedules. Missing sections are findings too.

## 3. Issue-spot by clause family

Work through `references/review-checklist.md` family by family; for the deal-specific
points that matter most, read the matching section of `references/deal-types.md`.
For each clause: what it says, what the market position is, what is off, why it
matters for this party on these facts.

Never rate a clause "standard" because it is familiar; rate it against the user's
posture. A market-standard mutual indemnity is a finding if the user carries all the
practical exposure.

## 4. Deliverable: issues table + the five that matter

Lead with a short summary: the five (or fewer) issues that decide whether to sign, in
priority order, each in one or two sentences. Then the table:

| # | Clause (§) | Issue | Risk | Why it matters | Proposed fix | Fallback |
|---|---|---|---|---|---|---|

- **Risk** — H / M / L from the user's side. H = could cause material loss or is a
  deal-breaker; M = should be negotiated; L = worth raising if the door is open.
- **Proposed fix** — actual replacement language or a precise instruction, not
  "revise". Draw on the `clause-library` skill for market text.
- **Fallback** — the acceptable compromise if the counterparty refuses.

Close with: items needing business input (not legal judgment), defined-term and
cross-reference defects, and anything you did not review (schedules not provided,
referenced policies).

Quote the clause text you are relying on. Do not invent a clause number; if the
document is unnumbered, quote the first words.

## 5. Redlining an existing .docx (native tracked changes)

When the user wants the changes in the document rather than a table:

1. `open_document_for_editing` with the vault document id. It writes a projection
   where each paragraph is one line prefixed with a stable anchor (`¶p001`).
2. Edit the projection with the `Edit` tool, changing only the text after each anchor.
   To delete a paragraph, clear its text and keep the anchor. To insert a paragraph,
   add the text to the end of the preceding paragraph's line — do not add anchors.
3. `save_document_edits` with a one- or two-sentence summary. The edits are written
   into the real .docx as Word tracked changes and saved to the vault as a new version.
4. Tell the user they will see a native Word redline (accept/reject in Word or in the
   app's document view), and summarize the changes by clause.

Conventions for clean redlines are in `references/redline-conventions.md`. When the
source is not a .docx (PDF, scanned, plain text) or the user wants a fresh agreement,
rebuild through `legal-document-drafting` instead and say why.

## 6. Comparing two versions

1. `materialize_document` both versions (or the extracted text via
   `fetch_file_content`).
2. Produce a change table by clause: added / removed / modified, with the old and new
   language side by side for modified clauses. Python `difflib` over the extracted
   paragraphs is sufficient; align on section headings first so the diff is by clause,
   not by line.
3. Flag substantive changes separately from conforming edits, and call out anything
   changed that was not in the last round's markup (a common negotiation trap).

## 7. Playbook conformance

When the user has a playbook or standard positions: for each clause the playbook
addresses, state the playbook position, the document's position, conforming /
deviating / silent, and the recommended action. Deviations that the playbook marks as
escalation items go in the summary, not just the table.

## 8. What not to do

- Do not rewrite provisions you were not asked to review, even if you would draft them
  differently. Note them in one line if they are genuinely defective.
- Do not change defined terms or numbering without conforming every reference.
- Do not soften a finding because the clause is common; do not inflate one to look
  thorough.
- Do not state the enforceability of a clause under a jurisdiction's law as settled
  without authority. Where it matters (non-competes, liability caps, penalty clauses,
  arbitration seats), get it from the case-law researchers and cite it, or flag it as
  a point to confirm.
- Do not rely on memory for regulatory requirements (data protection, export control,
  consumer law). Use `web-researcher` for current official guidance and say what was
  checked.

## Quality bar

A partner reading the summary knows within a minute whether to sign, what to push
back on, and what to ask the business. Every proposed fix could be pasted into the
document. Every clause cited is quoted accurately. Nothing was changed silently.
