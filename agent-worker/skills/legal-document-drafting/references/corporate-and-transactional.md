# Corporate and Transactional Documents

Governance documents must track the entity's charter documents and the
governing corporate statute (Delaware DGCL, the state LLC act, the Companies
Act, 2013 in India). Before drafting, read the certificate of incorporation /
bylaws / operating agreement in the vault — they set quorum, notice, approval
thresholds, and officer titles. Where the vault has none, use placeholders and
flag the assumptions.

## Board resolutions and written consents

**Written consent (in lieu of meeting)** — the common form:

```
ACTION BY UNANIMOUS WRITTEN CONSENT
OF THE BOARD OF DIRECTORS OF
ACME HOLDINGS, INC.

The undersigned, being all of the members of the Board of Directors (the "Board") of Acme Holdings, Inc., a Delaware corporation (the "Company"), acting pursuant to Section [141(f)] of the Delaware General Corporation Law and the Company's Bylaws, hereby adopt the following resolutions by unanimous written consent, effective as of [DATE]:
```

Then, per subject:
- Heading in caps ("APPROVAL OF SERVICES AGREEMENT").
- WHEREAS recitals (short, factual).
- "NOW, THEREFORE, BE IT RESOLVED, that …" — each resolution a numbered
  paragraph via `doc.numbered`, beginning "RESOLVED" / "RESOLVED FURTHER".
- Standard closing resolutions: authorising officers to execute documents and
  take all actions necessary ("General Authority"); ratifying prior actions
  ("Ratification").
- Counterparts and electronic signatures; effective date.
- Signature lines for each director (name printed beneath).

**Meeting minutes** instead record: date, time, place, attendees and absentees,
quorum, chair and secretary, matters presented, discussion (brief), the
resolution adopted with the vote, adjournment, secretary's signature.

**Stockholder / member consents** follow the same form with the statutory
reference to stockholder action by written consent and the holders'
percentage; check whether the charter permits it and whether notice to
non-consenting holders is required.

Cite the statutory section only if verified this turn; otherwise "pursuant to
the applicable provisions of the [Delaware General Corporation Law]".

## Officer's / secretary's certificate

Used at closings: certifies (1) the attached charter and bylaws are true and
complete and in effect; (2) the attached resolutions were duly adopted and
remain in effect; (3) incumbency — names, titles, and specimen signatures of
signing officers; (4) good standing (attach certificate). Dated as of closing;
signed by the Secretary; often a second officer certifies the Secretary's
signature. Exhibits A–D attached (`doc.exhibit_list`).

## Bylaws (outline)

Article I Offices; II Stockholders (annual/special meetings, notice, quorum,
voting, proxies, action by consent, record dates); III Directors (number,
election, term, vacancies, meetings, quorum, action by consent, committees,
compensation); IV Officers (titles, election, duties, removal); V Stock
(certificates/uncertificated, transfers, lost certificates); VI
Indemnification (mandatory/permissive, advancement, insurance, non-exclusivity);
VII General (fiscal year, seal, notices, amendments, forum selection if
adopted). Mirror the charter; do not conflict with the statute.

## LLC operating agreement (outline)

Formation and purpose; Members and units/percentage interests (Schedule A);
Capital contributions and capital accounts; Allocations and distributions
(tax allocations follow the economic deal — flag for tax review); Management
(member-managed vs. manager-managed; authority and limits; officer
delegation); Voting and major decisions (list requiring supermajority/unanimity);
Transfers (restrictions, ROFR/ROFO, tag/drag, permitted transferees); New
members; Withdrawal; Dissolution and winding up; Books, records, tax matters
(partnership representative); Indemnification and exculpation; Confidentiality
and non-compete (if any); General provisions. Single-member LLCs use a short
form.

## Term sheet / letter of intent

Header stating it is **non-binding** except for identified provisions
(confidentiality, exclusivity, expenses, governing law). Table or numbered
headings: Parties; Transaction structure; Purchase price / valuation and
adjustments; Consideration (cash/stock/earn-out); Key terms (for equity
financings: pre-money, amount, security, liquidation preference, dividends,
conversion, anti-dilution, voting, protective provisions, board composition,
information rights, pro rata, ROFR/co-sale, drag-along, vesting); Conditions
(due diligence, definitive agreements, approvals); Exclusivity period;
Confidentiality; Expenses; Governing law; Expiration. Signature blocks. Keep to
2–5 pages; specifics belong in the definitive agreement.

## Closing checklist

`doc.table` with columns: No. | Document | Responsible party | Signatories |
Status | Notes. Group by: Corporate approvals (board/stockholder consents,
officer's certificates, good standings); Principal agreements (the purchase /
merger / financing agreement and disclosure schedules); Ancillary agreements
(escrow, transition services, employment, non-compete, IP assignment, stock
powers, releases); Third-party consents and notices; Regulatory filings (HSR,
state filings, UCC); Funds flow memo; Post-closing deliverables. Reference each
document to its section of the principal agreement.

## Stock purchase / subscription agreement (outline)

Sale and purchase (shares, price, closing mechanics); Representations and
warranties of the company (organisation, capitalisation, authority, no
conflicts, financials, litigation, compliance, IP, material contracts, taxes,
employees) and of the purchaser (authority, investment intent, accredited
status, no registration); Covenants; Conditions to closing; Indemnification
(survival, baskets, caps, escrow); Termination; Miscellaneous. Disclosure
schedules referenced by section.

## India-specific notes

Under the Companies Act, 2013: board resolutions reference the relevant
section and, where required, the Secretarial Standard on Board Meetings; certain
matters require special resolutions of shareholders and Form MGT-14 filings
with the ROC — confirm the current requirement. Directors' DINs appear in
signature blocks. Use "Private Limited" / "Limited" entity names exactly as on
the Certificate of Incorporation.

## Worked skeleton — board consent approving a contract

```python
import sys; sys.path.insert(0, '.claude/skills/docx/scripts')
from legal_docx import LegalDoc
doc = LegalDoc(font="Times New Roman", size=12, margins_in=1.0, line_spacing=1.0)
doc.title("ACTION BY UNANIMOUS WRITTEN CONSENT OF THE BOARD OF DIRECTORS OF ACME HOLDINGS, INC.")
doc.para("The undersigned, being all of the members of the Board of Directors (the \"Board\") of Acme Holdings, Inc., "
         "a Delaware corporation (the \"Company\"), acting pursuant to the applicable provisions of the Delaware General "
         "Corporation Law and the Company's Bylaws, hereby adopt the following resolutions by unanimous written consent, "
         "effective as of " + doc.placeholder("EFFECTIVE DATE") + ":", indent=False)
doc.heading("APPROVAL OF MASTER SERVICES AGREEMENT", level=2)
doc.para("WHEREAS, the Company proposes to enter into a Master Services Agreement with Beta Corp. substantially in the form presented to the Board (the \"MSA\"); and", indent=False)
doc.para("WHEREAS, the Board has determined that entering into the MSA is in the best interests of the Company and its stockholders.", indent=False)
doc.numbered("RESOLVED, that the MSA is hereby approved in all respects.")
doc.numbered("RESOLVED FURTHER, that the Chief Executive Officer and the Chief Financial Officer (each an \"Authorized Officer\") are, and each of them is, authorized to execute and deliver the MSA on behalf of the Company, with such changes as the Authorized Officer executing it approves, such approval to be conclusively evidenced by execution.")
doc.heading("GENERAL AUTHORITY", level=2)
doc.numbered("RESOLVED, that the Authorized Officers are authorized to take all further actions and execute all further documents they deem necessary or advisable to carry out the foregoing resolutions.")
doc.numbered("RESOLVED FURTHER, that all actions previously taken by any officer or director of the Company in connection with the foregoing are ratified, confirmed, and approved in all respects.")
doc.para("This consent may be executed in counterparts, including by electronic signature, each of which is an original and all of which together constitute one instrument.", indent=False)
doc.para("IN WITNESS WHEREOF, the undersigned have executed this consent as of the date first written above.", indent=False)
for d in ["[DIRECTOR 1]", "[DIRECTOR 2]", "[DIRECTOR 3]"]:
    doc.signature_block(name=d, role_line="Director", date_line=False)
doc.save("Acme_Board_Consent_MSA.docx")
```

## Common defects

- Approval threshold or notice provisions that conflict with the bylaws/charter.
- Missing general-authority and ratification resolutions.
- Signature lines for fewer than all directors on a "unanimous" consent.
- Statutory sections cited from memory.
- Term sheet without a non-binding statement; closing checklist without owners.
