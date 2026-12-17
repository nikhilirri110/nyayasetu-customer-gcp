---
name: case-file-research
description: How to read a case file: inventory the vault, find and read the right documents (PDF, Word, OCR'd scans), build a chronology, separate fact from allegation, cite documents by name and id, quote verbatim, reconcile contradictions. Use whenever the answer depends on what the client's documents say.
---

# Case File Research

## When this applies

Use this skill whenever the user asks about **case-specific content** — what a
contract says, what the medical records show, when something happened, who
said what in the emails, what the complaint alleges, what is in discovery —
or whenever another skill needs facts from the record before it can analyze,
draft, or advise. It is the record-reading discipline every other skill
depends on.

It does **not** own:
- Legal authority (statutes, case law) — `legal-research`; vault documents
  are evidence of facts, not a source of law, even when they contain legal
  argument.
- Clause-level contract analysis — `contract-review` (this skill finds and
  reads the contract; that skill evaluates it).
- Producing documents — `legal-document-drafting`.

## Inventory strategy

1. **List the whole vault first.** Call `list_vault` — it returns the complete
   folder tree and never misses a file. Most files have no summary text, so a
   keyword search cannot discover them. Skim names, folders, types, and sizes;
   note what categories exist (pleadings, correspondence, contracts, medical,
   financial, discovery, evidence) and what is conspicuously absent.
2. **Read the case summary** if present, then the documents most likely to
   frame the matter (complaint/petition, engagement letter, key contract,
   intake notes).
3. **Use `search_case_files` only to narrow** a large vault by a distinctive
   term after you have seen the tree.
4. **Read with `fetch_file_content`** — it extracts the real text live (PDF,
   Word, text) and transcribes scanned PDFs and images with vision (OCR)
   automatically. Raise `maxChars` for long documents rather than working from
   a truncated read. If a file still cannot be read (too large to OCR,
   corrupt, password-protected), say so — never treat it as empty.
5. **Use `materialize_document`** when you need the original bytes (to run
   pdftotext, inspect a spreadsheet, unzip a .docx, or check metadata).
6. Files staged in the workspace (`case/*.txt`, `attachments/`) can be
   searched with Grep and read with Read; the manifest lists which documents
   have cached text.

## When to delegate

Hand the reading to the `case-file-researcher` subagent when the task would
pull a lot of text into your context: surveying many documents, "find every
reference to X," building a chronology across a large file, or answering an
exploratory question. Give it a precise question and what to return (facts
with document name and id, verbatim quotes, dates). For one or two known
documents, read them yourself. For decisive facts that a briefing reports
with low confidence, read the source document yourself before relying on it.

## Discipline

- **Fact vs allegation.** A complaint alleges; a contract provides; a witness
  states; a record shows. Label each fact with its source type and never
  promote an allegation to a fact because it appears in a filing.
- **Cite the document.** Every fact you report carries the document name and
  id (and page or section where available) so the user and other skills can
  re-fetch it. Quote verbatim when wording matters (contract terms, admissions,
  dates, amounts); use quotation marks and keep quotes short.
- **Dates and numbers** are copied, not paraphrased; note the source's date
  format and time zone where ambiguity exists.
- **Contradictions.** When documents disagree (two versions of a contract,
  medical records vs the client's account, emails vs testimony), report both
  with sources, identify which is more authoritative and why (signed vs
  draft; contemporaneous vs later), and flag it for the user rather than
  silently choosing.
- **Drafts and versions.** Identify the operative version (signed, latest
  dated, execution copy); note when only drafts exist.
- **Scans and OCR.** OCR output can misread numbers, names, and handwriting;
  when a transcribed value is decisive (an amount, a date, a signature),
  say it came from OCR and recommend checking the image.
- **Privilege and sensitivity.** Note when a document appears privileged or
  contains sensitive personal data; do not paste more than needed.
- **Silence is a finding.** If the vault does not contain the answer, say so
  plainly and list what document would answer it.

## Common tasks

- **Chronology**: build it with `references/chronology-template.md`; every
  entry sourced; gaps and conflicts flagged.
- **Document summary / digest**: use
  `references/document-summary-template.md`; for contracts, capture the
  parties, dates, term, key obligations, money, and termination; for
  correspondence, who/when/what was asked and answered; for medical records,
  provider, date, complaint, findings, diagnosis, treatment, work status.
- **Find a provision or fact**: locate, quote verbatim, cite name + id +
  section, and give the surrounding context that changes its meaning.
- **Compare documents**: identify the operative versions, then report
  differences by section (delegate large comparisons to the subagent or use
  `materialize_document` and difflib via Bash).
- **Prepare the record for another skill**: deliver the facts that skill's
  framework needs (elements for `litigation`, deadlines for
  `personal-injury`, terms for `contract-review`), each sourced.

## Output

Lead with the answer, then the supporting facts with sources, then what could
not be found and any contradictions. Keep quotes short and attributed. When
the user asks for a deliverable (chronology, digest, memo), build it as a
document via `legal-document-drafting` if a case is selected and the user
wants a file; otherwise present it in chat with tables.

## References

- `references/chronology-template.md` — chronology structure, sourcing rules,
  and how to handle gaps and conflicts.
- `references/document-summary-template.md` — digest formats by document type.
