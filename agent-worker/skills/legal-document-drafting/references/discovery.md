# Discovery Documents (US civil practice)

Discovery documents are formal, numbered, and governed by rule limits and
timing. Confirm the current federal or state rule (numerical limits on
interrogatories, response periods, format requirements) before stating any
number in the document; where unverified, phrase as "within the time permitted
by [Rule]" and flag it.

## Common structure for written discovery

1. Caption (`doc.caption(...)`) with the title, e.g. "PLAINTIFF ACME HOLDINGS,
   INC.'S FIRST SET OF INTERROGATORIES TO DEFENDANT BETA CORP.".
2. Propounding party / responding party / set number lines (required in
   California and several states): "PROPOUNDING PARTY: Plaintiff … /
   RESPONDING PARTY: Defendant … / SET NO.: One".
3. Preliminary statement — the rule under which the requests are served and the
   time to respond.
4. **Definitions** — defined terms in caps: "YOU" / "YOUR", "AGREEMENT",
   "DOCUMENT" (broad, including ESI), "COMMUNICATION", "IDENTIFY" (for
   persons/documents/communications), "RELATING TO", "PERSON", the relevant
   date range ("RELEVANT PERIOD"). Keep definitions tied to the case.
5. **Instructions** — how to respond (separately, fully, under oath for
   interrogatories); privilege log requirement; ESI form of production;
   continuing duty to supplement; treatment of objections (state the basis,
   produce non-privileged responsive material).
6. The requests, continuously numbered with `doc.numbered(...)`, each one
   sentence, one subject, no compound requests.
7. Signature block; certificate/proof of service.

## Interrogatories

- Count against the numeric limit (federal default is 25 including discrete
  subparts — confirm); avoid subparts that count separately.
- Ask for facts, identities, and contentions: "IDENTIFY each PERSON with
  knowledge of the negotiation of the AGREEMENT and state the substance of that
  knowledge." / "State all facts on which YOU base YOUR contention that …"
- Contention interrogatories are usually deferred until later in discovery;
  note timing.
- Responses are verified; draft a verification page for responses.

## Requests for production (RFPs)

- Describe categories with reasonable particularity: "All DOCUMENTS and
  COMMUNICATIONS RELATING TO the calculation of the fees invoiced under the
  AGREEMENT during the RELEVANT PERIOD."
- Specify the form of ESI production (native for spreadsheets, TIFF+load file
  or PDF with metadata fields — match the ESI protocol if one exists in the
  vault).
- Include: the contract and all drafts; communications between the parties;
  internal communications about the dispute; financial records supporting
  damages; document-retention policies; insurance policies; organisational
  charts for the relevant period.
- Time, place, and manner of production.

## Requests for admission (RFAs)

- Each request one fact, phrased for a clean "Admit" or "Deny": "Admit that YOU
  received Invoice No. 1042 on or before July 5, 2026."
- Use for authenticating documents ("Admit that Exhibit A is a true and correct
  copy of …"), establishing undisputed facts, and narrowing issues.
- Note the consequence of failing to respond (deemed admitted under the
  federal rule and most state rules — confirm).

## Responses and objections

Structure each response: restate the request (many courts require it), state
objections specifically (vague/ambiguous as to a defined word, overbroad as to
time, not proportional, privilege — with a log), then respond "subject to and
without waiving" with what will be produced or the answer. Boilerplate
objections are sanctionable in many courts; tie each objection to the request.
Include a general-objections section only if the jurisdiction still tolerates
it, and keep it short.

## Deposition notice

Caption; "TO ALL PARTIES AND THEIR ATTORNEYS OF RECORD:"; "PLEASE TAKE NOTICE
that [party] will take the deposition of [deponent] on [DATE] at [TIME] at
[LOCATION / by remote videoconference]"; recording method (stenographic, video);
duration; document requests attached (Rule 34 request or subpoena duces tecum
for non-parties); for an entity deponent, the topics list with reasonable
particularity (Rule 30(b)(6) or state equivalent) numbered with `doc.numbered`.
Signature; proof of service.

## Deposition outline (internal work product)

Header "ATTORNEY WORK PRODUCT". Sections: objectives (3–5 admissions sought);
background/biographical; foundation for key documents (list with exhibit
numbers); chronology topics with document references; contention topics;
damages; wrap-up (anything else, corrections). For each topic: the question
sequence, the document to show, the admission wanted, and the pivot if the
witness resists. Keep it as a `doc.heading`/`doc.bullet` outline, not prose.

## Privilege log

`doc.table` with columns: Doc No. | Date | Author | Recipients (incl. cc) |
Document type | Subject matter (described without revealing privileged content)
| Privilege asserted (attorney-client / work product / both) | Basis. Include a
legend of attorneys marked with an asterisk. Categorical logs may be allowed by
the ESI protocol — check the vault.

## Meet-and-confer letter

Required before most discovery motions. Contents: the requests at issue (by
number); the deficiency in each response, specifically; the authority (rule
provisions, verified); the proposed resolution; a deadline to respond and an
offer of a call; a statement that the letter is sent in good-faith compliance
with the meet-and-confer requirement and that a motion will follow absent
resolution. Attach the responses. Keep the tone professional — the judge will
read it.

## Worked skeleton — first set of RFPs

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=2.0)
doc.caption(court="SUPERIOR COURT OF THE STATE OF CALIFORNIA\nCOUNTY OF SAN FRANCISCO",
            plaintiffs=["ACME HOLDINGS, INC."], defendants=["BETA CORP."],
            case_no="Case No. " + doc.placeholder("CASE NUMBER"),
            title="PLAINTIFF'S REQUESTS FOR PRODUCTION OF DOCUMENTS, SET ONE")
doc.para("PROPOUNDING PARTY:\tPlaintiff Acme Holdings, Inc.\nRESPONDING PARTY:\tDefendant Beta Corp.\nSET NO.:\tOne", indent=False)
doc.heading("DEFINITIONS", level=1)
doc.numbered("\"YOU\" and \"YOUR\" mean Defendant Beta Corp. and its officers, employees, agents, and anyone acting on its behalf.")
doc.numbered("\"AGREEMENT\" means the Services Agreement dated March 3, 2025 between Acme and Beta, including all amendments.")
doc.numbered("\"DOCUMENT\" has the broadest meaning permitted by the applicable rule and includes electronically stored information.")
doc.heading("INSTRUCTIONS", level=1)
doc.numbered("Produce DOCUMENTS as they are kept in the usual course of business or organised and labelled to correspond to the categories below.")
doc.numbered("If YOU withhold any DOCUMENT on a claim of privilege, provide a privilege log identifying ...")
doc.heading("REQUESTS FOR PRODUCTION", level=1)
doc.heading("REQUEST FOR PRODUCTION NO. 1:", level=2)
doc.para("All DOCUMENTS constituting or RELATING TO the AGREEMENT, including all drafts.")
doc.heading("REQUEST FOR PRODUCTION NO. 2:", level=2)
doc.para("All COMMUNICATIONS between YOU and Acme RELATING TO Invoice Nos. 1042 through 1047.")
doc.para("Dated: " + doc.placeholder("DATE"), indent=False)
doc.signature_block(name="[ATTORNEY NAME]", firm="[FIRM]", role_line="Attorneys for Plaintiff Acme Holdings, Inc.", date_line=False)
doc.certificate_of_service(method="email", served_on=["Counsel for Defendant Beta Corp."], date="[DATE]", signer="[NAME]")
doc.save("Acme_RFPs_Set_One.docx")
```

## Common defects

- Compound requests; requests without a time limit; undefined capitalised terms.
- Exceeding the numeric limit on interrogatories.
- Definitions so broad the requests become objectionable as overbroad.
- No ESI form of production specified.
- Missing propounding/responding/set lines where the state requires them.
- Meet-and-confer letters that do not identify each request by number.
