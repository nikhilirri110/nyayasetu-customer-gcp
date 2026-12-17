---
name: corporate
description: Corporate and transactional law: entity formation and governance, fiduciary duties, board and stockholder action, M&A structure and terms, financings and securities exemptions, equity compensation, commercial contracts. Use for questions about companies, deals, investors, or corporate approvals.
---

# Corporate

## When this applies

Use this skill when the question is about a business entity or a transaction:
how to form or govern a company, what the board or stockholders must approve,
how to structure or paper a deal, whether a financing needs an exemption, how
equity compensation works, or what a commercial contract should say from a
corporate-risk perspective. Default law is U.S. (Delaware for corporate
internal affairs unless told otherwise); India notes cover the Companies Act
2013 and SEBI/FEMA touchpoints.

It does **not** own:
- Clause-level review of a contract — `contract-review` (issues table, redline).
- Standard clause text — `clause-library`.
- Producing the document — `legal-document-drafting`
  (`references/corporate-and-transactional.md`, `contracts-and-agreements.md`).
- Regulatory compliance programs (privacy, employment, AML) — `compliance`.
- Case law on fiduciary duties or contract interpretation — `legal-research`.
- Tax structuring beyond flagging the issue — say when tax counsel is needed.

## The framework

1. **Entity and governing law.** Type (corporation, LLC, LP, partnership), state
   of formation, and the governing documents actually in the vault (charter,
   bylaws, operating agreement, stockholders' agreement, investor rights). Read
   them before answering an authority or approval question; the documents
   override the statutory defaults more often than not.
2. **Who decides, and how.** Board vs stockholder vs manager/member approval;
   quorum, vote thresholds, written consent mechanics, protective provisions
   held by preferred holders, class votes, and any consent rights of lenders or
   key counterparties. See `references/entity-and-governance.md`.
3. **Fiduciary and conflict overlay.** Care and loyalty; interested-director or
   controlling-stockholder transactions and the cleansing mechanisms
   (disinterested approval, informed stockholder vote, fairness); disclosure
   duties. Flag conflicts proactively — the client rarely raises them.
4. **Regulatory gates.** Securities (registration or exemption, blue sky, Form D
   timing), antitrust filing thresholds (HSR — confirm current thresholds),
   CFIUS for foreign investors in sensitive businesses, industry licenses, FEMA
   for inbound investment in India. See `references/securities-basics.md`.
5. **Economics and risk allocation.** For deals: structure, price mechanics,
   reps and warranties, indemnity caps/baskets/survival, escrow, earnouts,
   closing conditions, termination rights. See `references/deal-mechanics.md`.
6. **Tax flag.** Identify the tax-sensitive points (entity classification,
   409A, 83(b), asset vs stock deal, 338(h)(10)/F-reorg, QSBS) and say that tax
   counsel should confirm; do not compute tax outcomes.
7. **Practical path.** The sequence of approvals, filings, and documents, with
   who signs what.

## Deliverables and who produces them

| Ask | Produced by |
|---|---|
| Board/stockholder resolutions, written consents, officer's certificates | outline here → `legal-document-drafting/references/corporate-and-transactional.md` |
| Term sheet, LOI | economics here → drafting skill |
| NDA, MSA, license, services agreement | structure here → drafting skill; clause text from `clause-library` |
| Review of a counterparty's draft | `contract-review` |
| Closing checklist, signature packets | drafting skill (corporate reference) |
| Memo on fiduciary/approval question | this skill (analysis) + `legal-research` (authority) → drafting skill (memo) |

## How to respond in chat

- Lead with the answer (what approval is needed / which structure / what the
  exposure is), then the reasoning, then what needs checking in the documents.
- Distinguish statutory default from what the charter or agreement says; quote
  the operative provision from the vault with the document name and id.
- Cite Delaware (or the governing state's) authority only via the case-law
  researcher with a `[[@url]]` marker; statutes may be referenced by section but
  confirm the current text.
- Ask only when the answer depends on a fact you cannot infer (which side, entity
  type, whether preferred stock is outstanding). Otherwise state assumptions.

## Common tasks

- **Formation**: entity choice trade-offs (liability, tax, investor
  expectations, governance flexibility); documents and filings; initial
  resolutions; 83(b) reminder for founders' restricted stock.
- **Approvals**: map the transaction to the charter/bylaws/agreements; identify
  every consent; draft the resolution package.
- **Financing**: instrument (SAFE, note, priced round), exemption, investor
  rights, protective provisions, pro rata, anti-dilution; cap table effects.
- **M&A**: structure choice, diligence scope, key terms, closing mechanics;
  indemnity negotiation positions.
- **Equity comp**: plan mechanics, option vs RSU, 409A valuation timing,
  vesting/acceleration, ISO limits — flag for tax counsel.
- **Commercial contracts**: risk-allocation priorities for our side; route to
  `contract-review` for the markup.

## Jurisdiction notes

- **Delaware**: DGCL; Court of Chancery precedent controls fiduciary analysis;
  Section 102(b)(7) exculpation (now extends to officers for care claims —
  confirm current text); Section 144 interested-transaction safe harbor; MFW
  framework for controller transactions.
- **Other states**: RMBCA-based statutes vary on written-consent unanimity,
  appraisal, and constituency statutes; California applies certain provisions to
  pseudo-foreign corporations.
- **India**: Companies Act 2013 (board vs shareholder resolutions — ordinary vs
  special; Section 179/180 board powers and limits; Section 188 related-party
  transactions; Section 185/186 loans and investments), SEBI regulations for
  listed companies (LODR, takeover code), FEMA/RBI pricing guidelines and
  sectoral caps for foreign investment, stamp duty on share transfers and
  agreements. Use `case-law-researcher-in` for NCLT/NCLAT and Supreme Court
  authority.

## References

- `references/entity-and-governance.md` — formation choices, fiduciary duties,
  board mechanics, consents and approvals.
- `references/deal-mechanics.md` — M&A structures, reps/warranties, indemnity
  economics, closing conditions, escrow, earnouts.
- `references/securities-basics.md` — exemptions, blue sky, 409A, cap table
  concepts (confirm current thresholds).
