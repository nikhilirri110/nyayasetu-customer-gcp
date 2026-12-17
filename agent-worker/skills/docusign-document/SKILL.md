---
name: docusign-document
description: Prepare legal documents for DocuSign signing, including creating new DocuSign-ready DOCX or searchable PDF documents, converting existing documents, deciding which fields DocuSign should collect, self-testing anchor validity, and validating anchor placement before routing.
---

# DocuSign Document Preparation

Use this skill whenever the user asks to prepare, create, convert, or send a
document through DocuSign or electronic signature.

DocuSign work has two separate products:

1. A clean legal document that reads correctly before signing.
2. A DocuSign envelope whose tabs are physically anchored to the correct visible
   fields.

Do not treat raw anchor tokens as the document design. The visible document must
look professional without DocuSign.

Follow the seven stages below **in order**. Do not ask for approval before
Stage 4 passes, and do not build (Stage 3) before Stage 2 is fully answered.
Most DocuSign failures come from skipping ahead: building anchors before
knowing which fields are needed, or asking a human to approve before
confirming the anchors are actually valid.

DocuSign is a **two-step send**: Stage 6 only ever creates a draft — nothing
reaches a signer at that point — and Stage 7 is the one moment the envelope
actually goes out. Never call `docusign_send_envelope`; it is a disabled
single-shot operation this skill does not use.

## Stage 1 — Get the document into the vault

Either the user supplies an existing document (materialize/read it) or you
draft one from scratch and save it with `save_to_vault`. The routable DocuSign
artifact can be DOCX or searchable PDF. Prefer DOCX when the source is
Word-authored or you generated a Word document; do not force a LISA-side PDF
conversion just to route through DocuSign.

- If the user provides an existing document: inspect its visible layout.
  Identify existing signature/date/name/title/email lines. If none exist, plan
  to add a final signature page rather than placing anchors in the body.
- If you are drafting a new document: write the normal legal text first, free
  of any DocuSign anchors. Anchors only get added in Stage 3.

## Stage 2 — Gather every field the envelope needs, once

Before touching anchors or layout, work out exactly what the finished document
needs and ask for all of it in **one batched question**, not one round-trip
per field discovered mid-build.

Enumerate every party/signer field the document references or will need:
names, emails, addresses, dates, titles, companies, initials, checkboxes,
custom text. Sort each one into exactly one of:

- **Known facts** — already given by the user or present in the routing
  request (e.g. signer name/email supplied when asking for DocuSign routing).
  These go into the document as static visible text. Do not leave bracketed
  placeholders for known facts.
- **Signer-collected fields** — the user explicitly wants DocuSign to capture
  this value from the signer during signing. These need a visible label *and*
  a real anchor tab (Stage 3).
- **Explicitly skipped** — the user said to leave it blank (e.g. "this is a
  test, just do signature and initials, leave the rest blank"). Leave the
  visible label blank with no anchor — do not invent a tab for a field the
  user didn't ask for.
- **Missing and undecided** — the document has a slot for it, but the user
  hasn't said whether it's known, signer-collected, or skipped. Ask, in the
  same batched question as everything else that's unresolved. Never guess.

If the document will be sent outside LISA through DocuSign, do not leave
square-bracket placeholders like `[CLIENT NAME]` or `[VENDOR EMAIL]` unless the
user explicitly asked for a test/template document with visible placeholders.

In the same batched question, also gather the two envelope-level fields the
connector requires regardless of document content:

- **Envelope subject** (required) — the line the signer sees in the DocuSign
  notification email. Ask for it even on a quick test send.
- **Every signer's name and email** (required) — this is independent of what
  the *document* shows. Even when the user wants the printed Name/Title lines
  left blank for a test run, DocuSign still needs a real name and email per
  signer to route the envelope to and to notify. Don't let "leave the document
  blank" be read as "the signer object can be blank too" — ask for real
  name/email regardless.

Do not proceed to Stage 3 until every field is classified. Re-litigating "wait,
should this be a DocuSign tab?" while placing anchors is what causes
undeclared/missing anchor churn later.

**Before building anything (Stage 3), show the user the resolved field list**
— every field and which bucket it landed in (known/signer-collected/skipped)
— and get one explicit go-ahead. This is a real confirmation, not a rhetorical
question: if the user corrects something here, re-classify and show the list
again before building. Skipping this is what causes "wait, I didn't want that
blank" complaints after the document is already built.

## Stage 3 — Build the document and self-place every anchor correctly

With the field list settled, build (or edit) the document:

1. Fill known-fact values directly into the body as static text.
2. Add a dedicated final page titled `SIGNATURE PAGE`, or a clearly separated
   final section beginning with `IN WITNESS WHEREOF`, unless the source
   document already has a clean signature section with enough room.
3. Create one signature block per signer with visible labels and blank lines
   only for the fields Stage 2 marked signer-collected or skipped:
   - `Signature:`, `Date Signed:` — required.
   - `Printed Name:`, `Email:`, `Title:`, `Company / Organization:` — static
     text if known, a visible label with no anchor if skipped, or a labeled
     tab only if Stage 2 marked it signer-collected.
4. Place DocuSign anchors as plain machine-readable white 2pt text in the writable field area,
   never on top of the visible labels:
   - For DOCX, do not use Word Hidden/vanish formatting, field codes, images,
     text boxes, comments, or other metadata for anchors. The anchor must be a
     normal text run that DocuSign's converter can carry into its internal PDF.
     Style the run white or background-colored to make it visually invisible.
   - Put the anchor **immediately after the label's run** — e.g. right after
     `Signature: `, before the blank-line underscores begin — or in the white
     space immediately above the line. Never after the underscores. DocuSign
     stamps a fixed-size box starting at wherever the anchor lands, with no
     knowledge of table-cell widths; an anchor left at the far end of a long
     blank-line run renders past that point and can overflow into an adjacent
     signer's column when blocks sit side by side (this is the single most
     common placement bug — check for it explicitly).
   - If signer blocks sit side by side (e.g. Party A / Party B columns in a
     table), each column is narrow. Keep the anchor immediately after the
     label and keep each blank line short (roughly 15-20 underscores, not
     30+) in these layouts.
   - Never put hidden signing anchors in clauses, party recitals, definitions,
     term sections, or other body text. Do not place anchors near the first
     mention of a party name/email in the body — party-identification text is
     not a signing field.
   - Keep each signer block together; do not let it split across a page
     break. Leave enough vertical space above and below signature/date fields
     for DocuSign stamps and handwritten-style signatures.
5. Declare only the tabs the envelope actually needs, matching Stage 2 exactly:
   - Signature anchor per signer, defaulting to `\s1\`, `\s2\`, etc.
   - `\d1\`/`\d2\` signed-date anchors only beside a visible `Date Signed:`
     label.
   - `\name1\`, `\email1\`, `\title1\`, `\company1\` only for fields Stage 2
     marked signer-collected — never by default, and never for a field Stage 2
     marked known or skipped.
   - Text tabs (`\text1_1\`) for signer-entered custom values, each with a
     visible label. Checkbox tabs (`\cb1_1\`) only beside visible checkbox
     text.
   - Every anchor is a unique backslash-wrapped token (`\s1\`, not `s1` and not
     `\\s1\\` — exactly one leading and one trailing backslash) present exactly
     once in the document.
6. The final routable file must be a DOCX with machine-readable anchor text or
   a searchable PDF with extractable text. Scanned or image-only PDFs are not
   acceptable for anchor-based routing unless OCR/text placement is fixed.

## Stage 4 — Self-test before asking a human to approve

The connector validates every declared anchor (present, unique, correctly
declared, physically placed beside its visible label) **independent of
whether the document has been approved yet**. Use that to self-test before you
ever ask the user to click "Approve for DocuSign" — do not let approval →
send → failure → re-approval be the way anchor bugs get discovered.

1. Call `request_connected_service_action` for `docusign_create_draft`
   against the saved (not-yet-approved) document, with the exact signer list
   and anchor declarations you intend to use. This never sends anything —
   even once it succeeds for real (Stage 6) it only ever creates a draft.
2. Anchor declaration fields go **directly on each signer object** —
   `anchorString`, `dateAnchorString`, `initialAnchorString`,
   `emailAnchorString`, `nameAnchorString`, `companyAnchorString`,
   `titleAnchorString`, `textTabs`, `checkboxTabs`. Never nest them under a
   `signer.tabs` object with keys like `signHereTabs`/`dateSignedTabs` — that
   is DocuSign's own REST API envelope shape, which this tool builds
   internally; sending that nested shape here is rejected outright.
   `anchorString` is the **signature** anchor override, and it auto-defaults
   to `\s1\`, `\s2\`, ... by signer index — **omit it** unless the document's
   actual signature token deviates from that convention. There is no
   `signatureAnchorString` or `signHereAnchorString` field; guessing a synonym
   gets rejected as an unrecognized key, not silently accepted. `subject` is
   required at the top level of `input` (not on a signer) — gather it in Stage
   2, don't discover it needs a value only when this call fails.
3. If the call fails with anything **other than** "has not been approved yet,"
   that is a real defect — fix it and repeat this stage:
   - `missing required DocuSign anchor(s)` — the document is missing a
     declared anchor. Add it in the document (Stage 3), don't remove the
     declaration.
   - `contains DocuSign-looking anchor(s) that are not declared` — declare the
     matching tab on the signer; do not remove the anchor from the document or
     create a replacement document.
   - `repeats declared DocuSign anchor` — the same anchor token appears more
     than once; make each one unique.
   - `too far to the right of its visible label` / `on or before the visible
     field label` / `without a visible blank line` — a physical placement bug.
     Fix the anchor's position in the same document (see Stage 3 §4) — this is
     one of the cases where editing the already-in-progress document is
     expected and correct, not "creating a replacement." Fix it by re-running
     the python-docx build script with the anchor run moved, or editing the
     specific paragraph's runs via python-docx — never by manipulating
     `word/document.xml` directly with `zipfile`/`xml.etree.ElementTree` or
     similar raw XML surgery. ElementTree in particular does not preserve the
     document's original namespace prefix on save (it can silently rewrite
     every `w:` to `ns0:` or similar) — still valid OOXML, but a real, wasted
     round trip if it happens to trip up anything downstream that assumes the
     conventional prefix. python-docx doesn't have this failure mode.
  - `is ... but this DocuSign workflow currently supports DocuSign-ready DOCX or searchable PDF files` — regenerate in a supported format.
   - `as Word hidden text` — rebuild the DOCX with the anchor as a normal
     white/background-colored text run, not Word Hidden/vanish text.
4. Once the only remaining error is "has not been approved yet," the document
   has passed every check Stage 4 can run. That error is confirmation the
   earlier stages did their job, not a problem to route around.

## Stage 5 — Ask for document approval once

- Tell the user the document has passed every DocuSign check and only needs
  their approval. Ask them to preview it and click "Approve for DocuSign."
  This approval is about the *document*, not about sending — nothing goes to
  a signer at this stage or the next one.
- Ask for this approval exactly once per document version. Do not ask
  speculatively while Stage 4 still has unresolved errors.

## Stage 6 — Create the draft envelope, hand off placement for review

- After approval, re-run `request_connected_service_action` for
  `docusign_create_draft` with the same signer/anchor payload validated in
  Stage 4. Don't expect a second round of anchor errors here; if one appears,
  the document changed after Stage 4 (e.g. it was regenerated) — go back to
  Stage 3/4 for that new version rather than assuming it'll work this time.
- Once the human approves that confirmation card and it executes, the result
  includes `draftRequestId` and `senderViewUrl`. `draftRequestId` is simply
  the `connectorAction.id` this same request already gave you — **remember
  it**, Stage 7 needs it, and it is never a raw DocuSign envelope id, so never
  guess or reconstruct it.
- Tell the user: placement passed every automated check, and here is a link
  (`senderViewUrl`) if they want to open DocuSign directly and see/fix the
  actual rendered tab positions themselves — dragging a tab there is expected
  and normal, not an error state. Do **not** ask them to approve sending yet.
  This stage ends once they have the link; nothing else happens until they
  come back.

## Stage 7 — Confirm and send

- Once the user indicates they're ready (they say they're done, or simply
  continue the conversation), call `request_connected_service_action` for
  `docusign_send_approved_draft` with `{ draftRequestId }` from Stage 6. This
  is the one call that actually sends the envelope, and it only happens after
  the human approves this specific confirmation.
- Its result carries `changed: boolean` — whether the user's tab positions in
  DocuSign differ from right after the draft was created. Phrase the request
  accordingly: `changed: true` → "You adjusted placement — ready to send
  now?"; `changed: false` → "No changes were made since you opened the
  editor — still good to send as written?"
- Ask this exactly once per draft. Do not re-request the same
  `draftRequestId` twice, and do not fall back to `docusign_send_envelope` for
  any reason.
