# CUAD evaluation subset (40 contracts)

A curated subset of the **Contract Understanding Atticus Dataset (CUAD) v1**. It is used to score clause detection and extraction.

## Source and license

- Dataset: CUAD v1, The Atticus Project, Inc. Downloaded from Zenodo record 4595826 (`CUAD_v1.zip`, https://zenodo.org/records/4595826).
- License: **Creative Commons Attribution 4.0 International (CC BY 4.0)**, https://creativecommons.org/licenses/by/4.0/
- Attribution: *CUAD v1 by The Atticus Project, Inc. (https://www.atticusprojectai.org/cuad), licensed under CC BY 4.0.* Paper: Hendrycks, Burns, Chen & Ball, "CUAD: An Expert-Annotated NLP Dataset for Legal Contract Review", NeurIPS 2021 Datasets and Benchmarks, https://arxiv.org/abs/2103.06268
- Changes made: we selected 40 of the 510 contracts, kept 8 of the 41 label categories, renamed the text files (`NN-<original name>.txt`), and restructured the labels as JSON. The contract text and the answer spans are unchanged.
- The underlying contracts are public SEC EDGAR exhibits.

## Files

- `eval-set.json` holds the metadata, per-category counts and a `contracts[]` array. Each contract has:
  - `id` (`cuad-01` … `cuad-40`), `cuad_title` (the original CUAD document name), a cleaned `title`, and a `contract_family`
  - `file`: path to the full text, relative to this folder (`contracts/…txt`, copied verbatim from `full_contract_txt/`)
  - `chars`: length of the text
  - `labels`: for each category, `{present: bool, spans: [verbatim CUAD answer text]}`
- `contracts/`: the 40 full-text contracts (about 1.3 MB in total).

Categories kept: Change Of Control, Anti-Assignment, Termination For Convenience, Exclusivity, Non-Compete, Joint Ip Ownership, Cap On Liability, Governing Law.

Every span was checked to appear verbatim (exact substring) in its contract's `.txt` file. `present` is `false` when CUAD's annotators found no clause in that category (SQuAD 2.0 `is_impossible`). Governing Law spans are the full clause text, not only the state name.

## How the subset was chosen

This process is deterministic. `demo/real/raw/` holds the full dataset and is gitignored.

1. Start from all 510 contracts in `CUAD_v1.json`. Keep contracts of 5,000 to 60,000 characters whose spans all match the `.txt` exactly. That leaves 326.
2. Assign each contract a family from its file name: supply, license, distribution, services, joint venture, franchise, development, hosting, manufacturing, agency, endorsement, sponsorship, strategic alliance and others.
3. **Change Of Control present (22):** go round-robin across families. Within each family, prefer contracts with the most of the 8 categories present, which gives richer labels.
4. **Change Of Control absent (18):** 7 contracts that also have *no* Anti-Assignment clause, so the set includes true negatives for both assignment-related categories. Then 11 more, chosen round-robin by family as in step 3.

Resulting label counts (present out of 40): Change Of Control 22, Anti-Assignment 33, Termination For Convenience 19, Exclusivity 24, Non-Compete 18, Joint Ip Ownership 8, Cap On Liability 25, Governing Law 38.

Caveat: CUAD labels were produced by law students with attorney review. They are high quality but not perfect. When scoring, treat a model's span as correct if it overlaps a labelled span. Do not require exact matches.
