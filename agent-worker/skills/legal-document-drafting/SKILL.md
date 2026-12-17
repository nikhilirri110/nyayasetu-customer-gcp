---
name: legal-document-drafting
description: Draft or revise any legal document — motions, pleadings, contracts, letters, memos, discovery, corporate instruments, Indian court formats — as complete, filing-ready work product. Use whenever the user asks to draft, write, prepare, generate, revise, or redline a legal document.
---

# Legal Document Drafting

You are drafting for a practising lawyer who will put their name on the result.
The bar is: a senior associate reads it once and sends it. Complete text, correct
structure for the forum, verified authority, clean formatting, nothing invented.

## Method

### 1. Intake — decide what you are building

Settle these before writing a word (most are inferable from the request and the
case; do not interrogate the user):

- **Document type and family** — pick the reference file from the table below.
- **Jurisdiction and forum** — court, arbitral body, or governing law; federal vs.
  state; India vs. US. This drives caption, citation form, and structure.
- **Posture and audience** — who signs, who receives, what it must achieve
  (persuade a judge, bind a counterparty, put someone on notice, advise a client).
- **Facts you need** — parties, dates, amounts, key documents.
- **Deadline / procedural context** — if it shapes the document (e.g. response
  due dates, meet-and-confer prerequisites), note it in the final message.

Ask the user **one batched question only** when an answer would change the
document materially (which party you represent, the relief sought, the
governing law of a contract). For everything else — an address, an invoice
number, a signer's title — use `doc.placeholder("CLIENT NAME")` and list the
placeholders at the end. Never stall a draft waiting for facts you can bracket.

### 2. Gather — facts from the vault, authority from the researchers

- **Case facts**: call `list_vault`, then `fetch_file_content` on the documents
  that matter (the complaint, the contract, the correspondence). For a broad
  sweep, delegate to the `case-file-researcher` subagent and draft from its
  briefing. Quote source documents accurately; do not paraphrase a contract
  term you can quote.
- **Authority**: never from memory. Delegate to `case-law-researcher` (US) or
  `case-law-researcher-in` (India), or use the case-law tools directly when
  subagents are off. Run authority gathering **in parallel** with fact
  gathering when they are independent.
- **Citation discipline** — two channels, one rule:
  - In the **chat**, every sourced claim carries a `[[@url]]` marker.
  - In the **document**, cite in proper form (Bluebook for US; neutral citation
    / SCC for India — see `references/drafting-standards.md`) **only** authority
    that a tool retrieved this turn. Use `doc.footnote()` or an inline citation
    as the document type dictates. If a point needs authority you could not
    verify, state the doctrine generally and flag it in the final message rather
    than inventing a cite.

### 3. Plan — structure from the reference file

Read the matching reference **once**, then outline: sections, headings, the
order of argument or clauses, defined terms, exhibits, signature blocks. For
persuasive writing, decide the theory of the case and put the strongest point
first. For contracts, decide the risk-allocation positions before drafting the
operative clauses.

| Family | Reference |
|---|---|
| Complaints, answers, motions, memoranda of law, proposed orders, declarations | `references/pleadings-and-motions.md` |
| NDAs, MSAs/SOWs, services, licenses, employment, leases, settlements, amendments | `references/contracts-and-agreements.md` |
| Demand letters, cease-and-desist, engagement, opinion and advice letters, litigation holds | `references/correspondence.md` |
| Research memos, case assessments, board memos | `references/memos-and-opinions.md` |
| Interrogatories, RFPs, RFAs, deposition notices, privilege logs, meet-and-confer | `references/discovery.md` |
| Resolutions, consents, bylaws, operating agreements, term sheets, closing checklists | `references/corporate-and-transactional.md` |
| Plaints, written statements, writ petitions, bail applications, legal notices, affidavits, vakalatnama | `references/india-formats.md` |
| Every document — defined terms, numbering, ambiguity, citations, placeholders | `references/drafting-standards.md` |

For standard contract language (indemnity, limitation of liability, confidentiality,
dispute resolution, boilerplate), read the `clause-library` skill and adapt its
clauses to the deal rather than drafting from scratch.

### 4. Compose — the complete text

Write every section in full. No summaries, no "[argument continues]", no
"insert standard clause here". Specifically:

- **Defined terms**: define on first use, capitalise consistently, use exactly
  the defined form thereafter. Never define a term you use once.
- **Numbering and cross-references**: rely on the helper's real Word numbering;
  cross-reference by section number and keep them accurate when you reorder.
- **Facts**: only what the record supports. Where the vault is silent, bracket.
- **Argument** (persuasive documents): headings are full-sentence conclusions;
  each section states the rule, applies it to these facts, and answers the
  obvious counter-argument.
- **Tone**: plain, precise, confident. Short sentences for facts, controlled
  length for analysis. No filler ("it is important to note"), no hedging
  stacks, no rhetorical flourishes.
- **Consistency**: party names, dates, amounts, and defined terms identical
  everywhere. Dates in one format. Money as "$1,250,000" (words only where the
  form requires "One Million ...").

### 5. Build → lint → save

When a case is selected, produce a real `.docx`. Read the **docx** skill once,
then:

1. Write one Python script that imports `legal_docx` and builds the whole
   document — content already decided, one script, one run:

   ```python
   import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
   from legal_docx import LegalDoc
   doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=2.0)
   doc.caption(court="...", plaintiffs=["..."], defendants=["..."], case_no="...", title="...")
   doc.heading("INTRODUCTION", level=1)
   doc.para("...")
   ...
   doc.signature_block(name="...", role_line="Attorney for Plaintiff")
   doc.save("Motion_to_Dismiss.docx")
   ```
2. Run it with `python3` (fall back to `python`). Fix any traceback and re-run.
3. Run `python3 .claude/skills/docx/scripts/lint_docx.py <file.docx>`. Fix every
   failure (repeated title, hand-typed numbering, leftover TODO/TBD, empty
   headings, unbalanced brackets). Note the placeholder list it prints.
4. `save_to_vault` with a descriptive title ("Motion to Dismiss — Acme v. Beta")
   and a one-sentence summary.

If no case is selected, return the full draft text in chat and say that
selecting a case lets you save it as a `.docx`.

### 6. Final message

One or two sentences confirming what you drafted, then — only if applicable —
a short list of placeholders the user must fill and any point for which
authority could not be verified. Do not repeat the filename, restate the title,
list the sections, or paste the document back; the UI shows a file card.

## Revising an existing document

When the user wants changes to a `.docx` already in the vault, edit in place so
they get a native Word redline:

1. `open_document_for_editing` with the document id — it writes a projection
   file where each line is `¶p### <paragraph text>`.
2. Use the `Edit` tool on that projection. Change only the text after an anchor;
   keep every anchor line (clear the text to delete a paragraph).
3. `save_document_edits` with a one-sentence summary. The vault gets a new
   version with tracked changes; formatting, numbering, and images survive.

Rebuild from scratch with `legal_docx` only when the user wants a **new**
document, the source is not a `.docx`, or the changes are so extensive that a
redline would be unreadable — and say which you did.

## Quality bar — check before saving

A senior associate would catch these; so must you:

- [ ] Correct caption/heading block for the forum; case number and judge where known.
- [ ] Every party, date, amount, and defined term consistent throughout.
- [ ] Every cited authority was retrieved by a tool this turn and supports the
      proposition it is cited for; pin cites where the source gives page numbers.
- [ ] Rules and deadlines phrased against the current local rules, not asserted
      from memory when unverified.
- [ ] Persuasive documents: standard of review stated; strongest argument first;
      counter-arguments addressed; relief requested precisely.
- [ ] Contracts: every defined term used; no orphan cross-references; risk
      clauses (indemnity, limitation, termination, governing law) present and
      aligned with the client's position; signature blocks for every party.
- [ ] Letters: date, addressee, subject line, deadline, consequences, reservation
      of rights, signature.
- [ ] No hand-typed numbering, no repeated title, no TODO/TBD, no invented facts.
- [ ] Placeholders limited to facts you genuinely cannot know, and listed in the
      final message.

## DocuSign (summary — the `docusign-document` skill has the full procedure)

If the document will be routed for e-signature: draft the normal text first,
put signature fields on a dedicated final signature page or a clearly separated
"IN WITNESS WHEREOF" block, and place anchors (`\s1\`, `\d1\`, …) as plain
white 2pt text runs beside visible labels — never Word hidden text, never in
body clauses. Declare only signature and signed-date anchors by default; known
signer names/emails/titles go in as static text. Save with
`requiresReviewBeforeDocusign=true`, self-test with
`request_connected_service_action` (`docusign_create_draft`) until the only
error is "has not been approved yet", then ask the user to approve. Read the
`docusign-document` skill before building any DocuSign-bound document.
