# Pleadings and Motions (US federal and state courts)

Court documents are read by an overworked clerk first and a judge second. Every
structural convention below exists so the reader can find what they need
without hunting. Follow the court's local rules over anything here; where you
cannot verify a local rule, flag it rather than guess.

## Common elements for every filing

**Caption** — `doc.caption(court=..., plaintiffs=[...], defendants=[...], case_no=..., title=..., judge=...)`
- Court name in full: "UNITED STATES DISTRICT COURT / NORTHERN DISTRICT OF
  CALIFORNIA" or "SUPERIOR COURT OF THE STATE OF CALIFORNIA / COUNTY OF LOS
  ANGELES". State courts vary; match the format of any filing in the vault.
- Parties as they appear on the docket; "et al." only after the first-named party
  when the docket uses it. Roles: "Plaintiff," / "Defendants.".
- Case number, judge (if assigned), and the document title in caps on the right.
  Some courts want hearing date/time/department on the caption (California
  motions) — use `extra_right=[...]`.
- Counsel block at the top-left above the caption in California and several
  state courts (name, bar number, firm, address, phone, email, "Attorneys for
  Plaintiff"). Federal courts generally put counsel in the signature block only.
  Match any example in the vault.

**Formatting** — `LegalDoc(font="Times New Roman", size=12, line_spacing=2.0)`;
some courts require 14pt (confirm the local rule). Pleading paper with line
numbers (`doc.line_numbering()`) is required in California state courts and
some federal districts in California. Page numbers in the footer, document title
in the footer for many courts (`doc.header_footer(footer_text="MOTION TO DISMISS", page_numbers=True)`).

**Signature block** — `doc.signature_block(name, firm, address_lines, email, phone, role_line="Attorneys for Defendant Beta Corp.", date_line=True)`; preceded by "Dated: [DATE]" and "Respectfully submitted,". Federal filings add "/s/ Name" for e-filing.

**Certificate of service** — `doc.certificate_of_service(method="CM/ECF" | "email" | "U.S. Mail", served_on=[...], date=..., signer=...)`. Required for most filings after the initial complaint; confirm the method the local rules require.

**Page limits and tables** — briefs over the court's limit (often 25 pages for
opening briefs in federal court; confirm) need a table of contents and table of
authorities. Use `doc.toc()` for the TOC; build the table of authorities as a
`doc.table()` listing each authority and the pages where it appears, or flag
that the TOA must be generated in Word if pin pages will shift.

## Complaint

Purpose: state a claim that survives a motion to dismiss — plausible facts, each
element of each cause of action, and the relief sought.

Structure:
1. Caption; title "COMPLAINT FOR [DAMAGES / DECLARATORY RELIEF / …]"; add
   "DEMAND FOR JURY TRIAL" in the title if demanded.
2. Introduction / Nature of the Action — one to three numbered paragraphs
   telling the story in plain terms.
3. Parties — one paragraph per party: identity, residence/entity type, role.
4. Jurisdiction and Venue — the statutory basis (federal question, diversity
   with citizenship and amount in controversy, supplemental) and why venue is
   proper. Cite the statute only if verified; otherwise state the basis in words.
5. Factual Allegations — chronological, numbered paragraphs, one fact per
   paragraph, dates and documents identified. Plead on "information and belief"
   only what the client cannot know directly.
6. Causes of Action — one count per claim: "FIRST CAUSE OF ACTION / Breach of
   Contract / (Against Defendant Beta Corp.)". Begin each count by incorporating
   prior paragraphs, then plead each element with a supporting fact.
7. Prayer for Relief — itemised: damages (categories, amount where known),
   specific performance / injunction, declaratory relief, interest, fees and
   costs (with the basis), "such other relief as the Court deems just".
8. Jury demand (separate heading), signature block, verification if required
   (`doc.heading("VERIFICATION", 1)` with the declarant's statement under penalty
   of perjury).

Every allegation is numbered continuously with `doc.numbered(...)`. Do not put
argument or law into the facts.

## Answer

1. Caption; title "ANSWER TO COMPLAINT" (add "AND AFFIRMATIVE DEFENSES" / "AND COUNTERCLAIM").
2. Paragraph-by-paragraph response matching the complaint's numbering: admit,
   deny, or "lacks knowledge or information sufficient to form a belief … and on
   that basis denies". Respond to every paragraph; a missing response may be an
   admission.
3. General denial where the jurisdiction permits it (some state courts allow a
   general denial to an unverified complaint; confirm).
4. Affirmative defenses, each headed and numbered, with enough facts to give
   notice (many courts now require more than a label): statute of limitations,
   failure to state a claim, waiver, estoppel, unclean hands, failure to
   mitigate, comparative fault, accord and satisfaction, etc. — only those the
   facts support.
5. Prayer; jury demand; signature; certificate of service.

## Motion + memorandum of points and authorities

Two documents (some courts require them combined; others separate — confirm):

**Notice of motion and motion** — caption; "TO ALL PARTIES AND THEIR ATTORNEYS
OF RECORD:"; "PLEASE TAKE NOTICE that on [DATE] at [TIME] in [DEPT/COURTROOM]…";
the relief sought in one sentence; the grounds in one sentence; the papers the
motion rests on ("this Notice, the Memorandum of Points and Authorities, the
Declaration of …, the pleadings and papers on file"); signature.

**Memorandum of points and authorities**:
1. Introduction — one page maximum: what you want, why, in plain words. The
   judge may read only this.
2. Statement of Facts / Background — the facts that matter, with record cites
   ("Compl. ¶ 12"; "Decl. ¶ 4, Ex. A"). Neutral tone; persuasive selection.
3. Procedural History — only if it matters.
4. Legal Standard — the standard of review in one or two paragraphs, cited to
   verified authority (e.g. the Rule 12(b)(6) plausibility standard; the Rule 56
   summary-judgment standard). If you cannot verify the leading case this turn,
   state the standard in words and flag it.
5. Argument — headings are complete, persuasive sentences ("I. The Complaint
   Fails to Allege Any Contract Term Beta Breached"). Each section: rule →
   application to these facts → why the counter-argument fails. Lead with the
   strongest ground. Cite authority for every legal proposition; pin cite.
6. Conclusion — the precise relief in one paragraph ("For these reasons, Beta
   respectfully requests that the Court dismiss the First and Third Causes of
   Action with prejudice.").
7. Signature; certificate of service.

Common defects: headings that are topics rather than arguments; string cites
without parentheticals; facts introduced first in the argument; failing to
request specific relief; ignoring the obvious counter-argument; exceeding the
page limit; no proposed order where the court requires one.

**Opposition** follows the same structure, opening with why the motion fails;
**Reply** is shorter, answers only the opposition, and raises nothing new.

## Proposed order

Caption; title "[PROPOSED] ORDER GRANTING …"; a recital that the motion came on
for hearing; "IT IS HEREBY ORDERED that …" with each ruling as a numbered
paragraph; date line and signature line for the judge ("Hon. [JUDGE NAME] /
United States District Judge"). Keep it to what was requested — nothing the
court cannot sign as written.

## Declaration / affidavit

- Title "DECLARATION OF [NAME] IN SUPPORT OF [MOTION]".
- "I, [NAME], declare as follows:" then numbered paragraphs; first paragraph
  states who the declarant is and the basis of personal knowledge ("I am … I
  have personal knowledge of the facts stated below and could testify to them
  if called.").
- Facts only — no argument, no legal conclusions. Attach and authenticate
  exhibits: "Attached as Exhibit A is a true and correct copy of …".
- Closing: "I declare under penalty of perjury under the laws of [the United
  States of America / the State of …] that the foregoing is true and correct.
  Executed on [DATE] at [CITY, STATE]." then signature line. An **affidavit**
  adds a notary jurat instead and is sworn; use the form the jurisdiction
  requires (federal practice accepts unsworn declarations under 28 U.S.C. §
  1746 — verify before citing).
- `doc.exhibit_list([...])` after the signature if there are several exhibits.

## Worked skeleton — motion to dismiss memorandum

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=2.0)
doc.header_footer(footer_text="MEMORANDUM ISO MOTION TO DISMISS", page_numbers=True)
doc.caption(court="UNITED STATES DISTRICT COURT\nNORTHERN DISTRICT OF CALIFORNIA",
            plaintiffs=["ACME HOLDINGS, INC."], defendants=["BETA CORP."],
            case_no="Case No. 3:26-cv-01234-XYZ",
            title="DEFENDANT BETA CORP.'S MEMORANDUM OF POINTS AND AUTHORITIES IN SUPPORT OF MOTION TO DISMISS",
            judge="Hon. [JUDGE NAME]",
            extra_right=["Hearing: [DATE], [TIME]", "Courtroom: [NUMBER]"])
doc.heading("INTRODUCTION", level=1)
doc.para("...")
doc.heading("STATEMENT OF FACTS", level=1)
doc.para("... (Compl. ¶¶ 8–14.)")
doc.heading("LEGAL STANDARD", level=1)
doc.para("...")  # cite only verified authority
doc.heading("ARGUMENT", level=1)
doc.heading("I. The Complaint Does Not Identify Any Term Beta Breached", level=2)
doc.para("...")
doc.heading("II. The Fraud Claim Fails for Lack of Particularity", level=2)
doc.para("...")
doc.heading("CONCLUSION", level=1)
doc.para("For the foregoing reasons, Beta respectfully requests ...")
doc.para("Dated: " + doc.placeholder("DATE"), indent=False)
doc.signature_block(name="[ATTORNEY NAME]", firm="[FIRM]", address_lines=["[ADDRESS]"],
                    email="[EMAIL]", phone="[PHONE]", role_line="Attorneys for Defendant Beta Corp.", date_line=False)
doc.certificate_of_service(method="CM/ECF", served_on=["Counsel of record for Plaintiff"], date="[DATE]", signer="[NAME]")
doc.save("Beta_MTD_Memorandum.docx")
```

## Before saving

- Caption matches the docket exactly (names, case number, court).
- Every record cite points to a real paragraph/exhibit in the vault.
- Every legal cite was retrieved this turn; pin cites present.
- Headings are argumentative sentences; relief requested is specific.
- Local-rule items (page limit, TOA, hearing info, line numbers, proposed
  order) handled or flagged.
