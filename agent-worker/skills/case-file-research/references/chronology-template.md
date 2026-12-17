# Chronology template — structure, sourcing rules, gaps and conflicts

A chronology is the backbone of every litigation, injury, and investigation
matter. It is only useful if every entry can be traced to a document and the
reader can tell facts from allegations at a glance.

## 1. Table structure

| # | Date (and time) | Event | Source (document name, id, page/§) | Type | Parties involved | Significance / issue tag | Notes / conflicts |
|---|---|---|---|---|---|---|---|

Column rules:
- **Date**: ISO format (2025-03-14) for sorting; include time and time zone when
  it matters; use ranges for continuing events (2024-01 to 2024-06). If the
  date is approximate or inferred, say so ("~" or "inferred from email
  header").
- **Event**: one sentence, past tense, neutral wording; the actor first
  ("Buyer sent notice of termination to Seller").
- **Source**: exact document name and vault id; page, section, paragraph, or
  Bates number when available; for OCR'd scans add "(OCR)".
- **Type**: `fact` (contemporaneous document: contract, invoice, email,
  medical record, photo), `allegation` (pleading, demand letter, unsworn
  statement), `testimony` (deposition, declaration, affidavit — note the
  witness), `inference` (yours — explain in Notes).
- **Parties**: named individuals and entities; use defined short names
  consistently.
- **Significance**: which claim, element, defense, or deadline the event
  bears on (e.g., "notice — breach element", "accrual date — SOL").
- **Notes / conflicts**: cross-reference contradicting entries by #; explain
  why one source may be more reliable (signed vs draft, contemporaneous vs
  recollection).

## 2. Building it

1. Inventory the vault (`list_vault`); identify every document type that
   carries dates (contracts, correspondence, invoices, medical records,
   pleadings, calendars, logs, photos with metadata).
2. Read the framing documents first (complaint/petition, key contract) to
   know which dates matter.
3. Extract events document by document — do not skim; each document gets a
   pass, and every dated statement becomes a candidate entry.
4. Delegate volume to `case-file-researcher` with instructions to return
   entries in this exact table format with sources; then spot-check decisive
   entries against the source yourself.
5. Merge, sort, de-duplicate (keep both sources when two documents evidence
   the same event — corroboration is valuable).
6. Add deadline-driven entries: accrual candidates, notice dates, cure
   periods, limitation computations (flag them as computations, not facts).
7. Mark gaps: periods with no documents where activity is expected
   (treatment gaps, silence after a demand, missing signed version).

## 3. Sourcing rules

- No entry without a source. If the only source is the client's account,
  record it as `allegation` with "client interview, [date]" and flag for
  corroboration.
- Quote verbatim where the wording will be argued (notice language, scope
  of release, warranty text, the exact complaint in a medical record).
- Preserve the document's own date even when it seems wrong; add a note
  rather than silently correcting.
- For emails and messages: sender, recipients (cc), subject, sent time;
  attachments as separate entries if they matter.
- For medical records: provider, encounter date, chief complaint, findings,
  diagnosis, treatment, work-status statement, next appointment.

## 4. Handling conflicts

When entries contradict: keep both, cross-reference them, state which is
more authoritative and why (execution copy over draft; contemporaneous
record over later recollection; primary document over a summary of it), and
list what would resolve the conflict (a missing version, a witness, metadata
via `materialize_document`). Do not resolve conflicts by omission.

## 5. Views

From the master table produce, as needed:
- **Short chronology** (the 10–25 events that decide the case) for a memo or
  demand letter.
- **Issue chronologies** filtered by significance tag (notice, damages,
  causation).
- **Party timelines** for deposition preparation.
- **Deadline sheet**: accrual date candidates, notice deadlines, limitation
  dates with the rule to confirm (`personal-injury/references/deadlines-and-notice.md`).

## 6. Output

In chat: the table (short view first, then the full table if asked), then
gaps and conflicts as bullet lists. As a document: build via
`legal-document-drafting` (landscape table, repeated header row, source
column intact) and save to the vault with a title that includes the
as-of date; update rather than duplicate when new documents arrive.
