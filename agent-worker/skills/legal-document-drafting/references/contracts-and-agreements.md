# Contracts and Agreements

A contract is read three times: at signing (does it say what we agreed?), when
something goes wrong (who bears this?), and by a judge (what did the words mean?).
Draft for the third reader. Use the `clause-library` skill for standard
risk-allocation and boilerplate text and adapt it; draft bespoke commercial
terms from the deal facts.

## Universal architecture

1. **Title** — "MASTER SERVICES AGREEMENT"; one line, caps, once.
2. **Preamble** — "This Master Services Agreement (this **"Agreement"**) is
   entered into as of [DATE] (the **"Effective Date"**) by and between Acme
   Holdings, Inc., a Delaware corporation with offices at [ADDRESS] (**"Acme"**),
   and Beta Corp., a [STATE] corporation (**"Beta"**). Acme and Beta are each a
   **"Party"** and together the **"Parties"**."
3. **Recitals** — "WHEREAS" or plain "Background" paragraphs: why the parties
   are contracting. Facts only; nothing operative. End with "NOW, THEREFORE, in
   consideration of the mutual covenants below, the Parties agree as follows:".
4. **Definitions** (Section 1) when more than ~8 defined terms; alphabetical.
5. **Operative provisions** — the commercial deal in the order the relationship
   unfolds: scope → deliverables/performance → term → fees and payment →
   ownership/IP → confidentiality → data/security (where relevant) →
   representations and warranties → indemnification → limitation of liability →
   termination and effects → dispute resolution → boilerplate.
6. **Boilerplate** — notices, assignment, entire agreement, amendment, waiver,
   severability, counterparts/e-signatures, governing law, force majeure,
   relationship of the parties, survival, order of precedence (with schedules).
7. **Signature blocks** — one per party: entity name, "By:", "Name:", "Title:",
   "Date:". `doc.signature_block(name=..., title=..., firm=<entity>)` per party.
8. **Schedules / Exhibits** — SOW template, pricing, SLA, DPA, forms. Label
   consistently (Schedule 1, Exhibit A) and reference each from the body.

Use `doc.clause("9.2", "Limitation of Liability", text)` for numbered clauses,
`doc.numbered(text, level=1)` for (a)/(b) sub-clauses, `doc.heading(..., level=2)`
for Article headings when the contract uses Articles.

## Defined-terms rules specific to contracts

- Bold + quotes on definition; capitalised thereafter.
- "Affiliate", "Business Day", "Confidential Information", "Deliverables",
  "Fees", "Intellectual Property Rights", "Losses", "Services", "Term" are the
  usual suspects — define them precisely for this deal, not generically.
- Definitions must not contain obligations ("Services means the services, which
  Provider shall perform diligently" — move the obligation to the body).

## Risk-allocation positions (decide before drafting)

| Clause | Customer/buyer-favourable | Provider/seller-favourable | Middle |
|---|---|---|---|
| Warranty | broad performance + non-infringement, long period | limited, "as is" beyond a short fix-or-refund | conform to specs for 90 days, sole remedy re-performance |
| Indemnity | provider indemnifies IP, breach, negligence, data | mutual, IP only, with exclusions | mutual for third-party IP + gross negligence/wilful misconduct |
| Limitation of liability | high cap, carve-outs for indemnity/confidentiality/data | 12 months' fees, no consequential damages, no carve-outs | 12–24 months' fees; super-cap for data/indemnity |
| Termination | for convenience on 30 days | only for cause with cure period | convenience with wind-down fee; cause with 30-day cure |
| IP | customer owns deliverables | provider owns; customer gets licence | provider retains pre-existing IP; customer owns bespoke deliverables |
| Governing law / venue | customer's home | provider's home | neutral, or arbitration |

State the client's side in the intake step and draft every clause from that
position; flag the three points most likely to be negotiated in the final message.

## By document type

### NDA
Mutual or one-way (decide). Definition of Confidential Information (marked vs.
all disclosed information; exclusions: public, already known, independently
developed, received from a third party, compelled disclosure with notice);
permitted use and recipients; standard of care; term of obligations (often
2–5 years; trade secrets for as long as protected); return/destruction;
no licence; no obligation to proceed; remedies (injunctive relief without bond);
governing law. Keep to 3–5 pages.

### Master Services Agreement + Statement of Work
MSA carries the legal terms; each SOW carries scope, deliverables, milestones,
acceptance, fees, and named personnel, and "is governed by the MSA; conflicts
resolved in favour of the [MSA / SOW]". Include a change-order procedure,
acceptance testing with deemed acceptance, service levels and credits (if any),
personnel/subcontracting, and transition assistance on exit.

### Services / consulting agreement
Independent-contractor status (control, tools, taxes, no benefits), scope,
fees and expenses, IP assignment with moral-rights waiver where applicable,
confidentiality, non-solicitation (check enforceability in the governing
jurisdiction), term and termination, insurance where appropriate.

### Software / IP licence
Grant clause is the heart: licensor, licensee, what (defined "Software"/"Licensed
Materials"), scope (exclusive/non-exclusive, territory, field, term,
sublicensable, transferable), restrictions (no reverse engineering, no
competing use), delivery, updates/support, fees/royalties and audit, IP
ownership and feedback, warranties (performance, non-infringement),
IP-infringement indemnity with the standard remedies (procure right, modify,
refund), limitation of liability, termination effects (cease use, destroy).

### Employment / offer letter
Position and duties; start date; at-will statement (US, where applicable) or
notice periods; compensation, bonus (discretionary vs. formula), equity
(reference the plan), benefits; confidentiality and IP assignment (often a
separate PIIA); restrictive covenants only where enforceable and reasonable;
governing law; contingencies (background check, work authorisation). India:
probation, notice period, gratuity/PF references, leave policy reference.

### Lease (commercial)
Premises (with plan as exhibit), term and renewal options, rent and escalation,
security deposit, permitted use, maintenance and repair allocation, utilities,
alterations, assignment/subletting, insurance and indemnity, casualty and
condemnation, default and remedies, surrender, holdover, estoppel and SNDA,
brokers. Match the jurisdiction's landlord-tenant statutes (flag unverified).

### Settlement agreement and release
Recitals describing the dispute (neutral, no admission); settlement payment
(amount, timing, method, tax treatment/1099 language where relevant); mutual or
one-way release with a clear scope ("all claims … arising out of or relating to
[the Dispute] … from the beginning of time through the Effective Date"), known
and unknown claims (California: Civil Code § 1542 waiver text quoted verbatim —
verify current text); carve-outs (obligations under this agreement, claims that
cannot be released by law); dismissal mechanics; confidentiality and
non-disparagement (with permitted disclosures); no admission; representations
(authority, no assignment of claims); governing law; entire agreement;
counterparts. Advice-of-counsel and voluntary-execution clauses.

### Amendment
"This First Amendment to [Agreement] (this **"Amendment"**) …"; recitals
identifying the original and prior amendments; "Section 4.2 is deleted in its
entirety and replaced with the following:" (quote the new text in full); "Except
as amended hereby, the Agreement remains in full force and effect"; ratification;
counterparts; signature blocks. Never describe a change ("the fee is increased")
without setting out the replacement text.

## Boilerplate checklist (every agreement)

- [ ] Notices — addresses, methods, when deemed received
- [ ] Assignment — consent required; permitted affiliate/merger transfers
- [ ] Entire agreement and order of precedence
- [ ] Amendment and waiver — in writing, signed
- [ ] Severability
- [ ] Governing law; venue or arbitration (seat, rules, language, number of arbitrators)
- [ ] Force majeure — definition, notice, mitigation, termination if prolonged
- [ ] Counterparts and electronic signatures
- [ ] Relationship of the parties; no third-party beneficiaries
- [ ] Survival — list the sections
- [ ] Interpretation — headings, "including", singular/plural, references to statutes as amended

## Signature block conventions

```
ACME HOLDINGS, INC.

By: ______________________________
Name: [NAME]
Title: [TITLE]
Date: ____________
```
Individuals: name line and date only. Witnesses/notary only where the
jurisdiction or document type requires. For DocuSign, see the drafting skill
summary and the `docusign-document` skill.

## Worked skeleton — mutual NDA

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=1.0)
doc.header_footer(footer_text="Confidential", page_numbers=True)
doc.title("MUTUAL NON-DISCLOSURE AGREEMENT")
doc.para("This Mutual Non-Disclosure Agreement (this \"Agreement\") is entered into as of "
         + doc.placeholder("EFFECTIVE DATE") + " (the \"Effective Date\") by and between Acme Holdings, Inc., "
         "a Delaware corporation (\"Acme\"), and Beta Corp., a " + doc.placeholder("STATE OF FORMATION") +
         " corporation (\"Beta\"). Acme and Beta are each a \"Party\" and together the \"Parties\".", indent=False)
doc.heading("Background", level=2)
doc.para("The Parties wish to explore a potential commercial relationship (the \"Purpose\") ...", indent=False)
doc.clause("1", "Definitions", "\"Confidential Information\" means ...")
doc.numbered("is or becomes publicly available other than through the Recipient's breach;", level=1)
doc.numbered("was known to the Recipient before disclosure, as shown by written records;", level=1)
doc.clause("2", "Obligations", "The Recipient shall ...")
doc.clause("3", "Term", "...")
doc.clause("4", "Return of Materials", "...")
doc.clause("5", "Remedies", "...")
doc.clause("6", "Governing Law and Venue", "...")
doc.clause("7", "General", "...")
doc.para("IN WITNESS WHEREOF, the Parties have executed this Agreement as of the Effective Date.", indent=False)
doc.signature_block(name="[NAME]", title="[TITLE]", firm="ACME HOLDINGS, INC.", date_line=True)
doc.signature_block(name="[NAME]", title="[TITLE]", firm="BETA CORP.", date_line=True)
doc.save("Mutual_NDA_Acme_Beta.docx")
```

## Common defects

- Definitions that contain obligations; terms defined but never used.
- "Best efforts" where "commercially reasonable efforts" was intended (or vice versa).
- Limitation of liability that swallows the indemnity because carve-outs are missing.
- Termination clause with no statement of post-termination effects.
- Schedules referenced but not attached or not labelled.
- Governing law without venue, or arbitration clause without seat/rules.
- Party names inconsistent between preamble and signature blocks.
- Missing survival clause; missing counterparts clause for e-signature.
