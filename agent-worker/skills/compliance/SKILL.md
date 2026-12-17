---
name: compliance
description: Regulatory compliance and program design: privacy (GDPR, CCPA/CPRA, HIPAA, India DPDP), employment and wage-hour, safety, AML/sanctions/export, healthcare fraud-and-abuse, environmental, plus program structure, risk assessment, remediation. Use for what is required, exposure, or fixing a program.
---

# Compliance

## When this applies

Use this skill when the question is *what does the law require of this
organization and how do we meet it*: applicability of a regulatory regime,
obligations and deadlines, penalty exposure, what a compliant policy or program
looks like, how to respond to an incident or an inquiry, or whether to
self-disclose. Default is U.S. federal law with state overlays; GDPR and India's
DPDP Act are covered for privacy.

It does **not** own:
- Litigation posture after an enforcement action is filed — `litigation`.
- Investigations mechanics (preservation, forensic collection) — `forensics`.
- Contract terms implementing compliance (DPAs, BAAs) — structure here,
  clause text from `clause-library`, review via `contract-review`.
- Statutory text and case law — verify via `legal-research`; use
  `web-researcher` for agency guidance, current thresholds, and effective dates,
  which change often.
- Producing the policy document — `legal-document-drafting`.

## The framework

1. **Applicability.** Which regimes attach, and why: jurisdiction of the
   organization and of the people affected, sector, size thresholds, data
   types, activities (marketing, cross-border transfer, government contracts).
   Applicability is where most compliance answers are actually decided —
   state it explicitly with the triggering facts.
2. **Obligations.** For each applicable regime, the concrete duties
   (registrations, notices, consents, policies, training, records, reporting,
   audits, rights handling) and their timing. Separate mandatory from
   recommended.
3. **Current state.** Read what the client already has in the vault (policies,
   prior audits, contracts, org charts) before recommending. Gap analysis is
   the product, not a generic checklist.
4. **Exposure.** Enforcement agency, penalty structure (per-violation, per-day,
   percentage of revenue), private right of action, aggravating and mitigating
   factors, statute of limitations for enforcement.
5. **Program response.** Prioritized remediation plan: quick fixes, structural
   fixes, governance; owners and timelines. See `references/program-design.md`.
6. **Escalation questions.** Whether to notify (regulator, individuals,
   counterparties), whether to self-disclose, whether privilege should be
   structured around the review (engage counsel to direct the work).

## Deliverables and who produces them

| Ask | Produced by |
|---|---|
| Applicability / obligations memo | this skill → `legal-document-drafting` (memo) |
| Gap analysis or risk assessment | this skill (matrix format below) |
| Policy, notice, program document, training outline | outline here → drafting skill |
| Breach notification letters / regulator notice | timing and content here → drafting skill (`correspondence.md`) |
| DPA / BAA / vendor addendum | terms here → `clause-library` + `contract-review` |
| Response to an agency inquiry | this skill + `litigation` for strategy → drafting skill |

## How to respond in chat

- Answer applicability first with the facts that trigger it, then the
  obligations in priority order, then exposure, then next steps.
- Distinguish federal from state (and EU/India where relevant); flag
  conflicting requirements and the stricter-rule practice.
- Cite statutes and regulations by section, and say "confirm the current
  text/threshold" where numbers are stated; thresholds, fine schedules, and
  effective dates move. Use the researchers for authority and current agency
  guidance; `[[@url]]` only for sources retrieved this turn.
- Deadlines: give the category and the rule (e.g., "72 hours from awareness
  under GDPR Art. 33 — confirm supervisory authority specifics"); tell the
  user to calendar from the triggering event.
- Ask only for facts that change applicability (headcount, revenue, data
  volumes, states of residence, sector); otherwise state assumptions.

## Gap-analysis format

| Requirement (regime § ) | Current state (doc + id) | Gap | Risk (H/M/L) | Remediation | Owner | Timing |
|---|---|---|---|---|---|---|

## Common tasks

- **Privacy program**: data mapping, lawful basis/notice, rights handling,
  vendor management, transfers, retention, security, incident response —
  `references/privacy-frameworks.md`.
- **Employment compliance audit**: classification, wage-hour, leave, policies,
  postings, pay transparency — `references/employment-compliance.md`.
- **Incident / breach**: contain, preserve (`forensics`), assess notification
  triggers per regime, notify, remediate, document.
- **Program build or remediation**: `references/program-design.md`; tie to
  the sentencing-guidelines elements and DOJ evaluation criteria.
- **Sanctions/AML/export**: screening obligations, licensing, voluntary
  self-disclosure calculus; confirm current lists and license requirements
  via `web-researcher`.

## Jurisdiction notes

- **U.S.**: federal floor plus state statutes (California, New York, Texas,
  Illinois are frequent outliers); city ordinances for employment; sector
  regulators (HHS-OCR, FTC, SEC, CFPB, OSHA, EPA, OFAC, BIS, FinCEN).
- **EU/UK**: GDPR/UK GDPR, supervisory-authority guidance, EDPB guidelines;
  representatives for non-EU controllers.
- **India**: DPDP Act 2023 and rules (phased effective dates — confirm),
  IT Act and SPDI Rules until superseded, CERT-In incident reporting
  timelines, sectoral regulators (RBI, SEBI, IRDAI), Shops and Establishments
  Acts and labour codes for employment. Use `case-law-researcher-in` for
  authority.

## References

- `references/privacy-frameworks.md` — GDPR, CCPA/CPRA, HIPAA, DPDP: lawful
  bases, rights, transfers, breach notification concepts.
- `references/employment-compliance.md` — wage-hour, classification, leave,
  anti-discrimination, WARN concepts.
- `references/program-design.md` — effective-program elements, risk
  assessment, remediation, self-disclosure.
