# Redline conventions

How to make tracked changes that a lawyer can accept clause by clause without guessing
what you meant. Applies to the `open_document_for_editing` → `Edit` →
`save_document_edits` flow, which writes your edits into the .docx as native Word
tracked changes.

## Mechanics of the projection

- Each line is one paragraph: `¶p012 The Licensee shall ...`. The anchor identifies the
  paragraph in the .docx. Change only the text after the anchor; never edit, reorder,
  duplicate, or delete an anchor.
- Deleting a paragraph: leave the anchor and remove the text after it.
- Inserting text: add it inside the nearest existing paragraph (usually at the end of
  the preceding one, or at the start of the following one). New paragraphs cannot be
  created through the projection; if the change genuinely needs a new numbered clause,
  add it to the end of the preceding clause's paragraph as a sentence beginning with the
  new number and say in the summary that it should be split into its own paragraph.
- Formatting (bold, numbering, headers, tables, images) is preserved from the original;
  you edit words, not styling.
- Make all edits, then call `save_document_edits` once. Do not save mid-way and reopen.

## Editing discipline

1. **Minimal footprint.** Change the words that must change. Replace a phrase, not the
   whole sentence, so the tracked change shows the substance. A lawyer rejects a redline
   that turns a paragraph red for a two-word fix.
2. **One idea per change.** If a paragraph needs two unrelated fixes, make two edits to
   two spans rather than rewriting the paragraph.
3. **Conform globally.** A changed defined term, party name, section number, or
   cross-reference is changed everywhere it appears (Grep the projection for it before
   saving).
4. **Preserve voice and register.** Match the document's style — "shall" if it uses
   "shall", British or American spelling as found, its numbering and capitalization
   conventions.
5. **No silent substantive changes.** Every edit that changes rights or obligations is
   listed in the summary. Conforming edits (typos, cross-references, defined-term
   capitalization) can be grouped as "conforming changes".
6. **Do not fix what you were not asked to fix.** Note other defects in the chat
   summary, not in the redline, unless the user asked for a full markup.
7. **Bracketed items.** Where a business input is needed (an amount, a date, a
   party's election), insert `[BRACKETED PLACEHOLDER — describe what is needed]` rather
   than guessing, and list it in the summary.
8. **Replacement language quality.** Use complete, enforceable sentences. Draw
   standard text from the `clause-library` skill and conform the defined terms. Do not
   insert commentary into the document text (no "NTD:" or "Note:" unless the user's
   firm uses that convention — then use it consistently and say so).

## Summary of changes (the `summary` argument and your chat message)

In the tool call, one or two sentences ("Capped liability at 12 months' fees with
carve-outs; mutualized the indemnity; conformed cross-references.").

In chat, a short change list by clause, in document order:

| § | Change | Why |
|---|---|---|
| 8.2 | Cap now mutual and set at fees paid in the prior 12 months; added carve-outs for confidentiality, indemnity, and gross negligence | Prior cap applied to Provider only and had no carve-outs |
| 9.1 | Indemnity limited to third-party claims; added notice and defense procedure | "Any and all claims" would have covered direct losses |
| 14.3 | Cross-references updated to new §8.2 numbering | Conforming |

Then: placeholders inserted (list), items needing business input, and defects noticed
but not changed.

## When not to redline

- The source is a PDF, scan, or plain text: there is no .docx to track changes in.
  Extract, rebuild through `legal-document-drafting` as a clean draft, and say the
  counterparty will receive a clean document rather than a redline — or provide the
  change table only.
- The user asked for advice, not edits. Deliver the issues table; offer the redline.
- The document is an execution version already signed. Propose an amendment instead.

## Comparison output (two versions)

Align by section heading, then diff paragraph text. Report:

| § | Status | v1 language | v2 language | Substantive? |
|---|---|---|---|---|

Status: Added / Removed / Modified / Renumbered. "Substantive?" is yes when rights,
obligations, amounts, dates, or parties change; no for conforming and typographical
edits. Call out separately any change that was not part of the last agreed markup.
