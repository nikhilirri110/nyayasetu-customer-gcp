# Correspondence (letters that do legal work)

A letter has one job: get the recipient to do something, stop doing something,
or understand their position. Every element serves that job. Letters go on firm
letterhead — leave `[FIRM LETTERHEAD]` at the top as a placeholder and set
`LegalDoc(line_spacing=1.0)`, block paragraphs, `indent=False`.

## Universal letter skeleton

```
[FIRM LETTERHEAD]

[DATE]

VIA EMAIL ([ADDRESS]) AND CERTIFIED MAIL      ← delivery method(s)

[Recipient Name]
[Title]
[Company]
[Address lines]

Re:   [Matter / subject line — specific: "Unpaid Invoices Nos. 1042–1047 under the Services Agreement dated 3 March 2025"]

Dear [Mr./Ms./Mx. Surname]:

[Body]

Sincerely,

[Attorney name]
[Firm]
[Direct line / email]

cc: [Client] (if appropriate)
Enclosures: [list]
```

Add "CONFIDENTIAL" or "PRIVILEGED & CONFIDENTIAL — ATTORNEY-CLIENT COMMUNICATION"
above the date for client letters. Add "FOR SETTLEMENT PURPOSES ONLY — FRE 408
AND STATE EQUIVALENTS" (US) or "WITHOUT PREJUDICE" (India, UK-influenced
jurisdictions) at the top of letters that make settlement proposals. Do not put
a settlement label on a demand you may later need to prove was sent.

## Demand letter

Purpose: create a record, state the claim, set a deadline, and make compliance
easier than litigation. Tone: firm, factual, courteous. No threats you cannot
carry out.

1. **Representation** — "This firm represents Acme Holdings, Inc. ("Acme") in
   connection with …". Direct all communications to counsel.
2. **Facts** — short chronology with dates and document references (the
   agreement, invoices, prior notices). Only what the vault supports.
3. **Legal basis** — the obligation breached, quoted from the contract or stated
   from the doctrine (statute only if verified). One or two paragraphs.
4. **Demand** — precisely what must happen: amount (itemised in a `doc.table`
   if several invoices), action, by when ("no later than 5:00 p.m. Eastern on
   [DATE], fourteen days from the date of this letter").
5. **Consequences** — what follows if the deadline passes: suit in [forum],
   claims for interest, fees and costs where the contract or statute allows,
   other remedies. State them plainly, once.
6. **Preservation** — for anticipated litigation, a litigation-hold paragraph
   instructing preservation of relevant documents and ESI.
7. **Reservation of rights** — "Nothing in this letter waives or limits any of
   Acme's rights or remedies, all of which are expressly reserved."
8. **Close** — invitation to contact counsel to resolve.

Jurisdiction notes: some claims require a pre-suit demand with specific
content or waiting period (consumer-protection statutes, certain state
contract-fee provisions, India: Section 80 CPC notice to government, Section 138
NI Act demand within the statutory window) — confirm the requirement and draft
to it; flag if unverified.

## Cease-and-desist

Same skeleton; the demand is to stop identified conduct (infringement,
defamation, breach of restrictive covenant, harassment). Identify the right
(registration numbers for IP, the covenant text), the conduct with specifics
(dates, URLs, screenshots as enclosures), the demand (cease, remove, written
confirmation by date, accounting where appropriate), and consequences. Avoid
overstatement — an overbroad IP threat can invite a declaratory-judgment action.

## Response to a demand

Acknowledge receipt and representation; state the client's position without
conceding facts ("Our client disputes the characterisation …"); respond to each
numbered point briefly; make any counter-proposal under a settlement label; ask
for the documents the claimant relies on; reserve rights. Do not admit
liability; do not volunteer facts.

## Engagement letter

Required by professional-conduct rules in most jurisdictions; content varies —
confirm the local rule for mandatory terms. Standard contents:

- Client identity (who is and who is not the client — e.g. the company, not
  its officers).
- Scope of engagement, stated narrowly, and what is excluded.
- Fees: hourly rates by timekeeper / flat fee / contingency (with the
  percentage, what it applies to, and cost handling); retainer/advance and
  trust-account treatment; billing frequency; expenses.
- Client responsibilities (cooperation, timely information, payment).
- Communication and file retention policy.
- Conflicts disclosure and any consent required.
- Termination by either side; withdrawal conditions.
- Dispute resolution for fee disputes (arbitration program where applicable).
- No guarantee of outcome.
- Signature line for the client accepting the terms.

## Opinion letter (third-party legal opinion)

Formal, heavily qualified, usually for a transaction closing. Structure:
addressee and purpose; documents reviewed (listed); assumptions (genuineness of
signatures, authority of other parties, etc.); opinions (numbered — due
organisation, authority, enforceability subject to the bankruptcy and equitable
principles exceptions, no conflict with law or charter documents, no consents
required); qualifications and exclusions; reliance limitation (addressee only,
as of the date, no obligation to update). Never issue an opinion on a point you
have not verified; use placeholders and flag. Firm-specific opinion practice
governs — treat this as an outline.

## Client advice letter

Privileged. Header "PRIVILEGED & CONFIDENTIAL". Structure: question asked;
short answer up front; facts as understood (invite correction); analysis in
plain language with authority cited (verified only) and footnoted via
`doc.footnote`; options with risks and costs; recommendation; next steps and
timing; limits of the advice (facts assumed, jurisdiction, date). Write for a
non-lawyer reader: no Latin, no string cites in the body.

## Litigation hold notice

To the client (or, from the client, to its employees) when litigation is
reasonably anticipated. Contents: the matter and why preservation is required;
who must preserve (custodians, IT); what (categories, date range, all media
including email, chat, mobile devices, cloud, backups); what to do (suspend
auto-deletion, do not alter or delete, collect where instructed); how long
(until released in writing); consequences of non-compliance (sanctions,
spoliation); contact for questions; acknowledgment line. Send by a method that
proves delivery.

## Worked skeleton — demand letter

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=1.0)
doc.letterhead(doc.placeholder("FIRM NAME"), [doc.placeholder("FIRM ADDRESS"), doc.placeholder("FIRM PHONE") + " · " + doc.placeholder("FIRM EMAIL")])
doc.letter_opening(
    date=doc.placeholder("DATE"),
    delivery_line="Via email (" + doc.placeholder("RECIPIENT EMAIL") + ") and certified mail",
    recipient_lines=["Ms. Jane Roe", "Chief Financial Officer", "Beta Corp.", doc.placeholder("BETA ADDRESS")],
    re_line="Unpaid Invoices under the Services Agreement dated March 3, 2025",
    salutation="Dear Ms. Roe:",
)
doc.para("This firm represents Acme Holdings, Inc. (\"Acme\") ...", indent=False)
doc.para("Under Section 4.1 of the Agreement, Beta agreed to pay ... Beta has not paid the following invoices:", indent=False)
doc.table([["Invoice", "Date", "Amount"], ["1042", "June 30, 2026", "$42,500.00"], ["1043", "July 31, 2026", "$42,500.00"]], header=True)
doc.para("Acme demands payment of $85,000.00 no later than 5:00 p.m. Eastern on " + doc.placeholder("DEADLINE DATE") + " ...", indent=False)
doc.para("If payment is not received by that date, Acme intends to ...", indent=False)
doc.para("Nothing in this letter waives or limits any of Acme's rights or remedies, all of which are expressly reserved.", indent=False)
doc.para("Sincerely,", indent=False)
doc.signature_block(name="[ATTORNEY NAME]", firm="[FIRM]", email="[EMAIL]", phone="[PHONE]", date_line=False)
doc.para("cc: Acme Holdings, Inc.", indent=False)
doc.save("Demand_Letter_Beta_Unpaid_Invoices.docx")
```

## Common defects

- Missing date, delivery method, or Re line.
- Demand without a deadline, or a deadline without a time zone.
- Consequences that overstate the remedy (threatening criminal action to gain
  civil advantage is prohibited in most jurisdictions).
- Settlement content without a settlement label; demand content buried under one.
- No reservation of rights; no instruction to communicate through counsel.
- Facts stated that the vault does not support.
