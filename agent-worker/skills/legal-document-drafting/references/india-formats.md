# India — Court Documents and Formats

Indian pleadings follow the Code of Civil Procedure, 1908 (CPC), the Bharatiya
Nagarik Suraksha Sanhita, 2023 (BNSS) for criminal matters filed on or after
1 July 2024 (CrPC for earlier proceedings), and each High Court's Rules and
Practice Directions. Formats vary by court — match any filing already in the
vault, and confirm the specific High Court rule before asserting a requirement
(court-fee, paper size, line spacing, index and synopsis requirements).

## Cause title (caption) conventions

`doc.caption(court=..., plaintiffs=[...], defendants=[...], case_no=..., title=...)`
works for the standard cause title; the helper renders it in the centred Indian
style when the court name contains "HIGH COURT", "SUPREME COURT", "DISTRICT",
or "TRIBUNAL". Typical shapes:

```
IN THE HIGH COURT OF DELHI AT NEW DELHI
(ORDINARY ORIGINAL CIVIL JURISDICTION)
CS(COMM) No. ____ of 2026

IN THE MATTER OF:
Acme Technologies Private Limited              ... Plaintiff
                    Versus
Beta Solutions Limited                         ... Defendant
```

```
IN THE COURT OF THE DISTRICT JUDGE, [DISTRICT], [STATE]
Civil Suit No. ____ of 2026
```

```
IN THE SUPREME COURT OF INDIA
CIVIL APPELLATE JURISDICTION
SPECIAL LEAVE PETITION (CIVIL) No. ____ of 2026
(Against the final judgment and order dated ... passed by the High Court of ... in ...)
```

Party descriptions include full name, parentage/authorised signatory, and
address; the memo of parties follows the cause title. Use "Petitioner /
Respondent" for writs and SLPs, "Plaintiff / Defendant" for suits, "Applicant /
Respondent" for applications, "Appellant / Respondent" for appeals. "Versus"
(not "v.") in the cause title; "v." in citations.

Formatting: Times New Roman 12–14, 1.5 or double spacing (`line_spacing=1.5`),
1" margins (some courts require wider left margins for binding — confirm),
numbered paragraphs, page numbers. Documents are usually filed with an index,
synopsis and list of dates (Supreme Court and many High Courts) — draft these
as separate sections at the front when the forum requires them.

## Plaint (civil suit, Order VII CPC)

1. Cause title and memo of parties.
2. Title: "PLAINT UNDER ORDER VII RULE 1 OF THE CODE OF CIVIL PROCEDURE, 1908
   FOR [RECOVERY OF RS. ___ / SPECIFIC PERFORMANCE / PERMANENT INJUNCTION]".
3. "MOST RESPECTFULLY SHOWETH:" then numbered paragraphs:
   - Parties and their descriptions.
   - Facts constituting the cause of action, chronologically, with dates and
     annexure references ("Annexure P-1").
   - Cause of action — when it arose and that it is continuing (if so).
   - Jurisdiction — territorial (where the cause of action arose / defendant
     resides / property situated) and pecuniary.
   - Limitation — that the suit is within limitation (state the article of
     the Limitation Act only if verified; otherwise "within the period
     prescribed").
   - Valuation and court fee — the value for jurisdiction and court-fee, and
     the fee paid (placeholder for the amount; flag the applicable court-fee
     act).
   - That no other suit is pending / no earlier suit on the same cause.
4. **PRAYER** — "In the premises aforesaid, it is most respectfully prayed that
   this Hon'ble Court may be pleased to: (a) … (b) … (c) pass such other and
   further orders as this Hon'ble Court may deem fit and proper in the facts
   and circumstances of the case." Each relief lettered via `doc.numbered(level=1)`.
5. Place, date, signature of plaintiff and advocate ("Through Counsel").
6. **VERIFICATION** — "I, [NAME], the plaintiff above named, do hereby verify
   that the contents of paragraphs 1 to __ are true to my knowledge, paragraphs
   __ to __ are based on information received and believed to be true, and
   paragraphs __ to __ are legal submissions. Verified at [PLACE] on this __
   day of [MONTH] 2026." Signature.
7. Supporting **affidavit** (see below) and list of documents / annexures
   (`doc.exhibit_list`). Commercial suits under the Commercial Courts Act
   require a statement of truth in the prescribed form — confirm and include.

## Written statement (Order VIII CPC)

Cause title; title "WRITTEN STATEMENT ON BEHALF OF THE DEFENDANT"; **Preliminary
Objections / Submissions** (maintainability, jurisdiction, limitation,
non-joinder, no cause of action, arbitration clause — each numbered); **Reply
on Merits / Parawise Reply** — respond to each paragraph of the plaint by
number: admitted, denied (with the defendant's version), or "no knowledge";
a general denial of everything not specifically admitted; prayer for dismissal
with costs; signature; verification; affidavit. Counter-claim or set-off, if
any, as a separate titled part. Note the statutory time limit for filing
(confirm the current rule and whether the commercial-suit outer limit applies).

## Writ petition (Article 226 High Court / Article 32 Supreme Court)

Cause title with "WRIT PETITION (CIVIL) No. ___ of 2026" and "PETITION UNDER
ARTICLE 226 OF THE CONSTITUTION OF INDIA FOR ISSUANCE OF A WRIT OF [MANDAMUS /
CERTIORARI / …]". Sections: Synopsis and List of Dates (front matter);
"MOST RESPECTFULLY SHOWETH:"; Parties (petitioner's locus; respondents as
"State"/"authority" with the impugned action); Facts with annexures; **Grounds**
— lettered paragraphs each beginning "BECAUSE …", stating the legal ground
(violation of Articles 14/19/21, ultra vires, arbitrariness, natural justice)
applied to the facts, citing verified authority; that no alternative efficacious
remedy exists (or why it should not bar the petition); that no other petition
is pending; **Prayer** (writ, interim relief in a separate application);
verification; affidavit; list of annexures. Interim relief goes in a separate
application ("CM APPL. No. ___") with its own prayer.

## Bail application (BNSS ss. 480/483 — CrPC ss. 437/439 for pre-cutover matters)

Cause title in the Sessions Court / High Court; "APPLICATION FOR REGULAR BAIL
UNDER SECTION 483 OF THE BHARATIYA NAGARIK SURAKSHA SANHITA, 2023" (or
anticipatory bail under s. 482 BNSS / s. 438 CrPC). Numbered paragraphs: FIR
details (number, police station, date, offences with BNS sections — and IPC
equivalents only where the offence predates 1 July 2024); date of arrest and
custody status; the allegations in brief; grounds (false implication, no
recovery, cooperation, no flight risk, parity with co-accused, medical, delay,
triple test); undertakings (surrender passport, attend investigation, not
tamper); prayer for release on bail on such terms as the court deems fit;
verification/affidavit. Confirm the current section numbers with
`verify_indian_statute_section` where available.

## Legal notice

**General legal notice** (contract, recovery, Section 138 NI Act): on the
advocate's letterhead, "LEGAL NOTICE" title, date, mode of dispatch (Registered
Post A/D, speed post, email), addressee, "Under instructions from and on behalf
of my client, [NAME], I hereby serve upon you the following notice:", numbered
paragraphs of facts, the breach, the demand with a period for compliance, and
the consequence (civil suit, criminal complaint where genuinely applicable —
Section 138 complaints require the statutory demand within the statutory
period after dishonour; confirm the current periods before stating them),
reservation of rights, a copy retained for the record, advocate's signature
and enrolment number.

**Notice under Section 80 CPC** (suit against Government or public officer):
addressed to the Secretary of the relevant department / the officer; states
name, description and residence of the plaintiff, the cause of action, and the
relief claimed; the statutory two-month period before suit (confirm and state
as "the period prescribed under Section 80 CPC" if unverified). Delivered to or
left at the office of the officer specified in the section.

## Affidavit

"AFFIDAVIT" title; cause title above it when filed in court; "I, [NAME], son/
daughter of [NAME], aged about __ years, residing at [ADDRESS], do hereby
solemnly affirm and declare as follows:"; numbered paragraphs (that the
deponent is the petitioner / authorised signatory; that the deponent has read
the accompanying petition and the contents are true to knowledge / based on
records / legal advice; that annexures are true copies); "DEPONENT" signature
line; **VERIFICATION** paragraph with place and date; space for the Oath
Commissioner / Notary attestation ("Solemnly affirmed before me…"). Add the
identification paragraph by the advocate where the practice requires it.

## Vakalatnama

Cause title; "VAKALATNAMA"; "KNOW ALL to whom these presents shall come that
I/We, [PARTY], the [Plaintiff/Petitioner] in the above matter, do hereby
appoint and retain [ADVOCATE NAME], Advocate, Enrolment No. [__], to appear,
plead and act for me/us in the above matter…" followed by the standard powers
(to sign and file pleadings, applications, to compromise, to withdraw, to
receive money, to engage other counsel); "IN WITNESS WHEREOF …"; party's
signature; acceptance signature of the advocate with address for service;
memo of appearance where required. Bar Council of the State forms vary; use the
form in the vault if one exists.

## Citation style (India)

- Reported: *Kesavananda Bharati v. State of Kerala*, (1973) 4 SCC 225; AIR
  form where that is what the source gives. Neutral citations (2024 INSC 123;
  2025:DHC:1234) where the tool returns them. Pin cite "at para 45".
- Statutes: "Section 34 of the Arbitration and Conciliation Act, 1996";
  "Order XXXIX Rules 1 and 2 CPC"; "Article 226 of the Constitution".
- Post-cutover criminal references: BNS/BNSS/BSA sections, with IPC/CrPC/IEA in
  parentheses only for straddling matters. Never state a new-code section
  number without verifying it — the numbering did not carry over.
- Only cite judgments the `case-law-researcher-in` subagent (or the Indian
  Kanoon tools) actually opened this turn; in chat, append the `[[@url]]`
  marker.

## Worked skeleton — plaint for recovery

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=1.5)
doc.caption(court="IN THE COURT OF THE DISTRICT JUDGE, SOUTH DISTRICT, SAKET COURTS, NEW DELHI",
            plaintiffs=["Acme Technologies Private Limited, through its Authorised Signatory, " + doc.placeholder("NAME") + ", having its registered office at " + doc.placeholder("ADDRESS")],
            defendants=["Beta Solutions Limited, through its Managing Director, having its registered office at " + doc.placeholder("ADDRESS")],
            case_no="Civil Suit No. ____ of 2026",
            title="PLAINT UNDER ORDER VII RULE 1 OF THE CODE OF CIVIL PROCEDURE, 1908 FOR RECOVERY OF RS. 85,00,000/- ALONG WITH INTEREST")
doc.para("MOST RESPECTFULLY SHOWETH:", indent=False)
doc.numbered("That the Plaintiff is a company incorporated under the Companies Act, 2013 ... The present plaint is signed, verified and instituted by ..., who is duly authorised by a board resolution dated ... (Annexure P-1).")
doc.numbered("That the Defendant is a company ...")
doc.numbered("That on 3 March 2025 the parties entered into a Services Agreement (Annexure P-2) ...")
doc.numbered("That the cause of action arose on ... when ... and is continuing.")
doc.numbered("That this Hon'ble Court has territorial jurisdiction as ... and pecuniary jurisdiction as the suit is valued at Rs. 85,00,000/-.")
doc.numbered("That the suit is within the period of limitation.")
doc.numbered("That the suit is valued at Rs. 85,00,000/- for the purposes of jurisdiction and court fee, and court fee of Rs. " + doc.placeholder("COURT FEE") + " has been paid.")
doc.heading("PRAYER", level=1)
doc.para("In the premises aforesaid, it is most respectfully prayed that this Hon'ble Court may be pleased to:", indent=False)
doc.numbered("pass a decree for recovery of Rs. 85,00,000/- in favour of the Plaintiff and against the Defendant;", level=1)
doc.numbered("award pendente lite and future interest at 18% per annum;", level=1)
doc.numbered("award costs of the suit; and", level=1)
doc.numbered("pass such other and further orders as this Hon'ble Court may deem fit and proper.", level=1)
doc.para("Place: New Delhi\nDate: " + doc.placeholder("DATE"), indent=False)
doc.signature_block(name="PLAINTIFF", role_line="Through Counsel", date_line=False)
doc.signature_block(name="[ADVOCATE NAME]", address_lines=["Advocate for the Plaintiff", "Enrolment No. [__]", "[ADDRESS]"], date_line=False)
doc.heading("VERIFICATION", level=1)
doc.para("I, " + doc.placeholder("NAME") + ", the authorised signatory of the Plaintiff, do hereby verify that the contents of paragraphs 1 to 7 are true to my knowledge and belief and the remaining paragraphs are legal submissions. Verified at New Delhi on this ___ day of ______ 2026.", indent=False)
doc.exhibit_list([("P-1", "Board resolution dated ..."), ("P-2", "Services Agreement dated 3 March 2025"), ("P-3", "Invoices Nos. 1042–1047")])
doc.save("Plaint_Acme_v_Beta_Recovery.docx")
```

## Common defects

- Using "v." in the cause title, or US-style captions in Indian filings.
- Missing verification, affidavit, or list of annexures.
- Prayer without the omnibus "such other and further orders" clause.
- Jurisdiction, limitation, and valuation paragraphs omitted from a plaint.
- Old IPC/CrPC numbers used for post-1 July 2024 offences (or new numbers for
  old ones) without checking; section numbers asserted without verification.
- Grounds in a writ petition that do not begin with "BECAUSE" or that argue
  facts instead of law.
