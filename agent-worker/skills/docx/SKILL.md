---
name: docx
description: Build a court-ready or deal-ready Microsoft Word (.docx) file in the workspace with the bundled legal_docx helper (captions, real numbering, footnotes, page numbers, signature blocks, TOC, pleading line numbers), lint it, and save it to the case vault. Use whenever a finished .docx deliverable is needed.
---

# DOCX — professional Word documents

You produce the `.docx` yourself, in Python, with the bundled helper
`scripts/legal_docx.py` (a thin layer over python-docx that already knows how
to do the things legal documents need). You never paste a document into chat
when a case is selected: build the file, lint it, save it with `save_to_vault`.

## Procedure

1. **Content first.** The calling skill (legal-document-drafting, contract-review,
   legal-research) decides the full text and structure. Settle every section
   before you write code. Do not build a document in five edit/run cycles —
   write one complete script, run it once, fix only real errors.
2. **Write the build script** to the workspace with `Write`, e.g. `build_doc.py`:

   ```python
   import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
   from legal_docx import LegalDoc

   doc = LegalDoc(line_spacing=2.0)            # 1.0 for letters/contracts, 2.0 for court filings
   doc.caption(court="SUPERIOR COURT OF THE STATE OF CALIFORNIA\nCOUNTY OF LOS ANGELES",
               plaintiffs=["Jane Doe"], defendants=["Acme Corp."],
               case_no="BC123456", title="Defendant's Motion to Dismiss",
               extra_right=["Hearing Date: " + doc.placeholder("DATE"), "Dept.: " + doc.placeholder("DEPT")])
   doc.line_numbering()                         # pleading paper (California state courts etc.)
   doc.header_footer(footer_text="MOTION TO DISMISS", page_numbers=True)
   doc.heading("MEMORANDUM OF POINTS AND AUTHORITIES", 1)
   doc.heading("I. INTRODUCTION", 2)
   doc.para("Plaintiff's complaint fails because ...")
   doc.footnote("The pleading standard is well settled.", "Bell Atl. Corp. v. Twombly, 550 U.S. 544, 570 (2007).")
   doc.heading("II. ARGUMENT", 2)
   doc.heading("A. The Complaint Does Not Plead Causation", 3)
   doc.numbered("First, ...")                   # 1.   real Word numbering
   doc.numbered("Second, ...")                  # 2.
   doc.numbered("Sub-point.", level=1)          #   (a)
   doc.block_quote("Quoted passage ...")
   doc.table([["Element", "Alleged?", "Where"], ["Duty", "Yes", "¶ 12"]], col_widths_in=[2.5, 1.5, 2.5])
   doc.signature_block(name="A. Lawyer", firm="Lawyer LLP",
                       address_lines=["100 Main St.", "Los Angeles, CA 90001"],
                       email="a@lawyer.com", phone="(213) 555-0100",
                       role_line="Attorneys for Defendant Acme Corp.", dated_text="Dated: " + doc.placeholder("DATE"))
   doc.certificate_of_service(method="electronic service", served_on=["Counsel for Plaintiff"], date=doc.placeholder("DATE"), signer="A. Lawyer")
   doc.save("Motion_to_Dismiss.docx")
   print("placeholders:", doc.placeholders)
   ```

3. **Run it**: `python3 build_doc.py` (use `python` if `python3` is missing). Read any
   traceback, fix the script, re-run until it writes the file.
4. **Lint it**: `python3 .claude/skills/docx/scripts/lint_docx.py Motion_to_Dismiss.docx`.
   Exit code 1 means errors (repeated title, hand-typed numbering, TODO/lorem
   residue, unbalanced brackets, empty or trailing headings, duplicate DocuSign
   anchors, nameless signature lines). Fix them in the script and rebuild. Warnings
   and the FILL-IN list are for the user — carry them into your final message.
5. **Save**: `save_to_vault` with the file path, a descriptive title (the document
   type and the matter, e.g. "Motion to Dismiss — Doe v. Acme"), and a one-sentence
   summary. Never paste the document text into chat.
6. **Final message**: one or two sentences — what you produced, the placeholders to
   fill, and any authority you could not verify. The UI already shows the file card;
   do not repeat the filename, restate the title, or list the sections.

## The helper API (`LegalDoc`)

| Call | What it does |
|---|---|
| `LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=1.0, justify=True)` | New document with house style applied to Normal and Heading styles |
| `caption(court, plaintiffs, defendants, case_no, title, judge=None, extra_right=[...])` | US two-column caption (parties left, case number + document title right) |
| `title(text)` | Centered bold caps title — at most once; for filings the caption title replaces it |
| `heading(text, level)` | 1 = centered bold caps, 2 = left bold, 3 = bold italic; real Heading styles (TOC works) |
| `para(text, indent=True, justify=None)` | Body paragraph; `**bold**`, `*italic*`, `__underline__` inline. Multi-line text is rendered left-aligned as an address block, never justified |
| `letterhead(firm, lines)` · `letter_opening(date, recipient_lines, re_line, salutation, delivery_line, confidentiality_line)` · `address(text)` | Letters: centered letterhead, then date / delivery line / recipient block / bold "Re:" line / salutation. Always use these for correspondence — a justified address block spreads each line across the page |
| `numbered(text, level=0, restart=False)` | Real multilevel numbering: 1. / (a) / (i) / 1) |
| `restart_numbering()` | Start a fresh 1. 2. 3. sequence |
| `bullet(text)` · `block_quote(text)` · `spacer(n)` · `page_break()` | as named |
| `article("1", "DEFINITIONS")` · `clause("1.1", "Heading", text)` · `definition(term, meaning)` · `recital(text)` | Contract structure with hanging indents |
| `footnote(body_text, note_text)` / `footnote_here(paragraph, note_text)` | Real Word footnotes (numbered, at page foot) |
| `table(rows, header=True, col_widths_in=[...])` | Bordered table, bold header row |
| `header_footer(header_text, footer_text, page_numbers=True, page_number_format="{page}")` | Running header/footer; `"{page} of {pages}"` supported |
| `toc()` | Table of Contents field, auto-updates when opened in Word |
| `line_numbering()` | Pleading-paper line numbers in the margin |
| `signature_block(name, title, firm, address_lines, email, phone, role_line, date_line, dated_text, docusign_anchor, docusign_date_anchor)` | Signature block kept together on one page |
| `certificate_of_service(method, served_on, date, signer)` · `exhibit_list([(letter, description)])` · `verification(declarant, state)` | Closing sections on their own page |
| `placeholder("CLIENT NAME")` | Returns `[CLIENT NAME]` and records it for the report (`doc.placeholders`) |
| `save(path)` | Writes the file (footnotes part included) |

Need something the helper lacks (a landscape section, an image, a custom style)?
`doc.doc` is the underlying python-docx `Document` — use it directly.

## House style (defaults the helper applies)

- Times New Roman 12 pt body; 1" margins; headings in the same font, black, no theme colours.
- Court filings: double-spaced body, single-spaced block quotes, footnotes and captions;
  numbered argument headings; page numbers in the footer; line numbering where the
  court uses pleading paper.
- Contracts and letters: single-spaced, 6 pt after paragraphs, `clause()` numbering,
  defined terms in bold quotes on first definition only.
- Numbered lists always through `numbered()` / `clause()` — never type "1." by hand.
- One title only. Never restate the title as the first heading.
- Placeholders only through `placeholder()`, and only for facts you genuinely cannot
  know (dates of hearing, bar numbers, a party's address). Never a placeholder for
  substance you were asked to draft.

## Editing an existing Word document

To revise a document already in the vault, do **not** rebuild it from scratch:
use `open_document_for_editing` → edit the projection with `Edit` (change only the
text after each `¶` anchor) → `save_document_edits`. The lawyer receives native Word
tracked changes. Rebuild with this skill only when the user wants a new document or
the source is not a .docx.

## DocuSign

If the document will be routed for e-signature, read the **docusign-document** skill
first and follow its stages. In short: signature fields live on a dedicated final
signature page; pass `docusign_anchor="\\s1\\"` (and `docusign_date_anchor="\\d1\\"`)
to `signature_block()` for each signer so the anchors land as white 2 pt text at the
line; declare only the anchors you placed; save with
`requiresReviewBeforeDocusign=true`; self-test with `request_connected_service_action`
(`docusign_create_draft`) before asking the user to approve.
