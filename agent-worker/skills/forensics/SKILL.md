---
name: forensics
description: Evidence preservation, digital forensics, e-discovery, forensic accounting, internal and data-breach investigations, and expert admissibility (Daubert/Frye/Rule 702). Use when the question is how to preserve, collect, analyze, produce, or challenge evidence, or run a defensible investigation.
---

# Forensics

## When this applies

Use this skill when the problem is about **evidence as a process**: what must be
preserved and how, how to collect and analyze electronic or financial evidence
defensibly, how to run an e-discovery workflow, how to structure an internal
investigation, how to handle a data-breach investigation, and whether an
expert's methodology will be admitted or excluded. U.S. federal practice is the
default; India notes cover electronic-evidence certification.

It does **not** own:
- The discovery *strategy* (what to ask for and why) — `litigation`
  (`references/discovery-playbook.md`); this skill supplies the ESI and
  preservation mechanics that plug into it.
- The regulatory obligations triggered by a breach — `compliance`
  (`references/privacy-frameworks.md`); this skill runs the investigation
  that feeds those decisions.
- Case law on spoliation sanctions or expert exclusion — `legal-research`.
- Writing the litigation hold, protocol, or expert report — outline here,
  document via `legal-document-drafting`.

## The framework

1. **Trigger and scope.** When did the duty to preserve arise (litigation
   reasonably anticipated; regulatory inquiry; internal report)? What
   matters, which custodians, which systems, which date range? Scope drives
   cost and defensibility.
2. **Preserve before you collect.** Hold notice, suspension of deletion,
   custodian acknowledgments, IT confirmation; document each step with dates.
   See `references/evidence-handling.md`.
3. **Collect defensibly.** Forensic images or targeted collections by
   qualified people with a chain of custody; hash verification; never let a
   custodian self-collect for anything contested.
4. **Analyze with a documented method.** Search terms/TAR with sampling and
   validation; forensic artifacts interpreted with stated tools and versions;
   financial tracing with reconciliations. See
   `references/ediscovery-workflow.md`.
5. **Produce or present.** Production format per protocol; privilege
   review and log; expert report that survives Rule 702 — see
   `references/expert-admissibility.md`.
6. **Anticipate the challenge.** For each step ask: how would opposing
   counsel attack this, and what document answers the attack?

## Deliverables and who produces them

| Ask | Produced by |
|---|---|
| Litigation hold notice, custodian questionnaire | contents here → `legal-document-drafting` (`correspondence.md`) |
| ESI protocol / search-term proposal | this skill → drafting skill |
| Preservation letter to the other side / third party | this skill → drafting skill |
| Investigation plan, interview outline, findings memo | this skill (+ `compliance` for remediation) → drafting skill (memo) |
| Motion for sanctions / to exclude an expert | standard here → `litigation` + `legal-research` → drafting skill |
| Expert report outline or critique | `references/expert-admissibility.md` |
| Breach investigation timeline and scope memo | this skill → `compliance` for notification decisions |

## How to respond in chat

- Preservation first: if there is any risk that evidence is being lost, say
  what to do today before anything else.
- Be concrete about mechanics (which systems, which artifacts, what to ask
  IT), and honest about what requires a certified examiner rather than counsel.
- Distinguish forensic examination (deep, device-level, expert-driven) from
  e-discovery (broad, process-driven, review-platform work).
- Cite rules by number (FRCP 26, 34, 37(e); FRE 702, 901, 902(13)–(14)) and
  standards by name (Sedona Principles, EDRM, NIST SP 800-86, ISO/IEC 27037,
  SWGDE) — confirm the current text; authority via the researchers with
  `[[@url]]` markers only for sources retrieved this turn.
- Ask only what changes the plan (are we plaintiff or defendant; is a
  regulator involved; is the data in the cloud or on devices; is counsel
  directing the work for privilege).

## Common tasks

- **Litigation hold**: scope, custodians, systems, contents, acknowledgments,
  reminders, release — `references/evidence-handling.md`.
- **Collection plan**: sources (email, chat, mobile, cloud drives, SaaS
  apps, databases, backups), method per source, vendor vs in-house.
- **Search and review**: term negotiation, TAR protocol, QC sampling,
  privilege screens, production specifications.
- **Spoliation**: what was lost, when, whether reasonable steps were taken,
  prejudice, intent — the Rule 37(e) structure.
- **Internal investigation**: privilege structure, preservation, scope,
  interviews (Upjohn), findings, remediation hand-off to `compliance`.
- **Breach investigation**: containment, evidence preservation of logs,
  scoping of affected data, timeline of awareness, retention of
  incident-response vendor through counsel.
- **Expert challenge or defense**: methodology map against Rule 702 factors.

## Jurisdiction notes

- **U.S. federal**: FRCP 37(e) governs ESI loss (curative measures on
  prejudice; adverse inference/dismissal require intent to deprive); FRE
  902(13)–(14) self-authentication of machine-generated records and
  hash-verified copies via certification; Rule 502(d) orders for clawback.
- **U.S. state**: spoliation remedies vary (some recognize an independent
  tort); confirm the state's rule.
- **India**: electronic records require certification under the Bharatiya
  Sakshya Adhiniyam 2023 (previously Section 65B Evidence Act) — confirm the
  current section and form for the proceeding date; CERT-In incident
  reporting timelines (confirm); the IT Act's Section 43/66 for unauthorized
  access; forensic labs must be notified examiners under Section 79A IT Act
  for certain opinions.

## References

- `references/evidence-handling.md` — preservation triggers, litigation hold
  contents, chain-of-custody form, spoliation analysis.
- `references/ediscovery-workflow.md` — EDRM stages, proportionality, search
  and TAR protocols, review QC, production formats.
- `references/expert-admissibility.md` — Daubert/Frye/Rule 702 factors, report
  contents, cross-examination themes.
