# Real demo data

Everything in this folder is **real public material**. Nothing is synthetic. It comes from three sources:

| Folder | What it is | Source | License / status |
|---|---|---|---|
| `edgar-deal/` | Data room 1: Mars (Antech) acquires Heska, 2023. 24 exhibits | SEC EDGAR | Public SEC filings |
| `edgar-deal-2/` | Data room 2: Amgen acquires ChemoCentryx, 2022. 25 exhibits | SEC EDGAR | Public SEC filings |
| `cuad-eval/` | 40-contract labelled evaluation set | CUAD v1 (The Atticus Project) | CC BY 4.0 (attribution required) |
| `caselaw/` | 6 cases on anti-assignment clauses and reverse triangular mergers | CourtListener (Free Law Project) | Judicial opinions are public domain |
| `raw/` | Full CUAD download (`CUAD_v1.zip`) | Zenodo 4595826 | Gitignored |

## EDGAR data rooms: shared format

Each deal folder contains:

- `deal.json`: buyer, target, seller, announced / signed / closed dates, price, structure, governing law, target CIK, `why_chosen`, and `sources[]`. Each source has an EDGAR URL. Facts come from the filings. Where a number appears only in a press release headline, or is only widely reported, the file says so.
- `manifest.json`: one entry per document: `{file, raw_file, title, exhibit_no, filing_form, filing_date, accession, sec_url, doc_type (merger|credit|supply|license|lease|employment|other), parties, chars, bytes, notes, redactions?}`.
- `docs/NN-slug.txt`: clean UTF-8 text made from the exhibit HTML. Paragraphs are separated by blank lines, and each numbered section (`16.5 Assignment.`, `Section 11.07.`, `(b) …`) starts its own paragraph so the engine can address sections. Section numbers are kept.
- `raw/NN-slug.htm`: the original EDGAR exhibit, byte for byte. These folders are gitignored (`demo/real/edgar-deal/raw/`, `demo/real/edgar-deal-2/raw/`). Rebuild them from the `sec_url` values in the manifest.

Redacted terms appear as `[***]` or `[*]`, exactly as filed under SEC confidential treatment rules or Reg. S-K Item 601(b)(10)(iv). Downloads followed SEC fair-access rules (a declared User-Agent and 5 requests per second or fewer).

### Deal 1: Mars / Antech acquires Heska (`edgar-deal/`)

- Heska Corporation (veterinary diagnostics, CIK 0001038133). Merger agreement signed 2023-03-31, announced 2023-04-03, closed 2023-06-13. $120.00 per share in cash (equity value widely reported at about $1.3B). Reverse triangular merger. Delaware law.
- 24 documents, about 2.2 MB of text: merger agreement, convertible notes indenture, Wells Fargo credit facility, FUJIFILM, Mindray and Henry Schein supply and distribution agreements, facility lease, five executive employment agreements, form indemnification agreement, equity plan, and earlier acquisition agreements.

### Deal 2: Amgen acquires ChemoCentryx (`edgar-deal-2/`)

- ChemoCentryx, Inc. (biopharma, maker of TAVNEOS/avacopan, CIK 0001340652). Merger agreement signed 2022-08-03, announced 2022-08-04, stockholders approved 2022-10-18, closed 2022-10-20. $52.00 per share in cash. The completion 8-K gives aggregate merger consideration of about $3.7B; the press release headline says "$4 billion". Reverse triangular merger with Carnation Merger Sub, Inc. Delaware law.
- 25 documents, about 2.15 MB of text. The set has several contract types with different change-of-control answers:
  - **Vifor licenses** (avacopan and CCX140), with amendments and letter agreements, plus the Vifor **stock purchase agreement** and **manufacturing and supply agreement**. They define "Change of Control" and have an assignment clause (Section 16.5) that names reverse triangular mergers expressly. New York law.
  - **CMO supply agreements**:
    - Hovione allows assignment to an acquirer on notice.
    - Patheon ties assignment to a "change of control situation" and to whether the assignee is a Patheon competitor.
  - **Hercules term loan**, with amendments and the right-to-invest agreement. A Change in Control is prohibited and triggers mandatory prepayment. The completion 8-K confirms the loan was repaid at closing with $1,734,129.14 of charges, so the contract terms can be checked against what actually happened.
  - **Leases**:
    - The AIR-form lease, paragraph 12.1(b), treats a change in control (45% or more of voting control) as an assignment that needs consent.
    - The ARE lease, Section 22, treats a change of control as a deemed assignment, with carve-outs.
  - **Executive agreements** (CEO, COO, CMO) with double-trigger CIC severance, and the **form D&O indemnification agreement**.
- Gaps: the Kissei and Otsuka Canada arrangements, one lease amendment, the 2020 lease extension letter and the original 2017 Hercules loan are not included. Some base documents are old: the CEO agreement is from 2008 and the indemnification form from 2012. See `deal.json` → `notes`.

**License / status of the EDGAR material:** these are documents filed publicly with the SEC and served free on EDGAR. They are public records. The underlying contracts were written by private parties, and we do not claim any rights in them. They are used here unmodified except for conversion to text, as a realistic diligence corpus.

## CUAD evaluation set (`cuad-eval/`)

A labelled subset of **CUAD v1**, the Contract Understanding Atticus Dataset: 40 contracts and 8 categories (Change of Control, Anti-Assignment, Termination for Convenience, Exclusivity, Non-Compete, Joint IP Ownership, Cap on Liability, Governing Law).

- Source: Zenodo record 4595826 (https://zenodo.org/records/4595826). Paper: Hendrycks et al., NeurIPS 2021, https://arxiv.org/abs/2103.06268
- License: **CC BY 4.0**. Attribution: *CUAD v1 by The Atticus Project, Inc., licensed under CC BY 4.0.* We selected a subset, renamed files and restructured labels as JSON. The contract text and answer spans are unchanged.
- `cuad-eval/README.md` explains how the subset was chosen. `cuad-eval/results/` holds scored model runs.

## Caselaw (`caselaw/`)

`assignment-by-operation-of-law.json`: 6 cases, plus 1 related opinion, on whether a reverse triangular merger, a forward merger or a stock sale counts as an "assignment by operation of law":

- *Meso Scale Diagnostics v. Roche* (Del. Ch. 2013)
- *Branmar Theatre v. Branmar* (Del. Ch. 1970)
- *PPG Industries v. Guardian Industries* (6th Cir. 1979)
- *Cincom Systems v. Novelis* (6th Cir. 2009)
- *Netbula v. BindView* (N.D. Cal. 2007)
- *MTA Canada Royalty v. Compania Minera Pangea* (Del. Super. 2020)

- Source: the CourtListener REST API v4 search endpoint (Free Law Project), queried without a token on 2026-09-23.
- Verification: case names, citations, courts, dates and snippets were returned by the API. `holding_summary` fields are editorial and have **not** been checked against the full opinions. Read the opinion before citing any holding.
- License / status: US judicial opinions are government edicts with no copyright. Free Law Project distributes CourtListener data as free of known copyright restrictions. We credit Free Law Project / CourtListener as the source.
