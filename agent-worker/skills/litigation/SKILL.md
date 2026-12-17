---
name: litigation
description: Civil litigation and motions practice: pleadings, motions to dismiss and for summary judgment, injunctions, discovery disputes, evidence, case assessment, and trial/settlement strategy. Use when the user is in or contemplating a lawsuit and needs analysis, strategy, or a litigation document.
---

# Litigation

## When this applies

Use this skill when the matter is an adversarial proceeding (or a dispute heading
toward one): evaluating a claim or defense, choosing a procedural move, framing a
motion, planning discovery, assessing exposure, or deciding whether to settle. It
covers U.S. federal and state civil practice by default; for Indian civil matters
(CPC, Commercial Courts Act, arbitration under the 1996 Act) apply the same
framework with the India notes below.

It does **not** own:
- Finding and verifying authority — that is `legal-research` (and its
  `case-law-researcher` / `case-law-researcher-in` subagents). Load it whenever an
  answer would rest on case law or a standard of review.
- Producing the filing itself — `legal-document-drafting` (pleadings, motions,
  discovery) builds the .docx; this skill decides what the document must say.
- Reading the record — `case-file-research` for how to inventory and mine the vault.
- Contract disputes where the question is what a clause means — start with
  `contract-review` for the clause analysis, then return here for the claim.

## The framework

Work through these in order and say where the answer turns on facts you do not have.

1. **Posture and forum.** Pre-suit, pleadings, discovery, dispositive motions, trial,
   appeal? Federal or state; which court; is the judge assigned? Posture dictates the
   standard (a 12(b)(6) argument is not a summary-judgment argument) and the deadline.
2. **Claims and elements.** For each claim or defense list the elements and the
   burden. Map each element to the facts in the record (with document name + id) and
   to the facts still missing. Gaps drive both the motion strategy and the discovery
   plan.
3. **Standard of decision.** Name the governing standard (see
   `references/motion-standards.md`) and what the moving party must show. Frame the
   argument around that standard — the brief's headings should track it.
4. **Authority.** Delegate to the case-law researcher for binding authority in the
   forum, then persuasive authority. Distinguish contrary cases; never cite from
   memory. Confirm the current local rule for page limits, meet-and-confer, and
   formatting rather than asserting a number.
5. **Exposure and leverage.** Realistic damages range, fee-shifting risk, injunction
   exposure, insurance, collectability, reputational and time cost. Use
   `references/case-assessment.md` for the matrix and the settlement decision
   template.
6. **Recommendation.** Lead with the practical move and why, then the alternatives
   and their trade-offs. Note deadlines and what needs client input.

## Deliverables and who produces them

| Ask | Produced by |
|---|---|
| Case assessment / strengths-weaknesses memo | this skill (analysis) → `legal-document-drafting` (memo) |
| Motion, opposition, reply, proposed order | this skill (standard, structure) → `legal-document-drafting/references/pleadings-and-motions.md` |
| Complaint, answer, counterclaim | element-by-element outline here → drafting skill |
| Discovery requests/responses, deposition outline | `references/discovery-playbook.md` → drafting skill (`discovery.md`) |
| Research memo on a legal question | `legal-research` |
| Settlement agreement / release | `legal-document-drafting/references/contracts-and-agreements.md` |

## How to respond in chat

- Answer first (the recommended move), then the reasoning, then what would change it.
- Frame every substantive point around the governing standard and burden.
- Cite authority only with a `[[@url]]` marker for sources retrieved this turn; if
  case-law tools are unavailable, say so and give the doctrine without citations.
- Identify the procedural deadline category (answer deadline, motion deadline,
  discovery cutoff, appeal window) and tell the user to confirm the date under the
  applicable rule and any scheduling order in the vault.
- Ask a question only when the answer would change the analysis (e.g., federal or
  state; which side we represent; whether a scheduling order exists). Otherwise state
  the assumption.

## Common tasks

- **Motion to dismiss / summary judgment**: read `references/motion-standards.md`,
  identify the dispositive element, gather record facts (with cites to vault
  documents) and authority, then hand structure and content to the drafting skill.
- **Preliminary injunction / TRO**: the four factors; emphasize irreparable harm
  evidence and bond; the timeline is measured in days — say so.
- **Discovery dispute**: proportionality analysis, the meet-and-confer record, and a
  narrowed request; see `references/discovery-playbook.md`.
- **Case assessment**: build the liability / damages / defenses matrix from the
  record before opining; read `references/case-assessment.md`.
- **Evidence question**: identify the rule (relevance, hearsay and exceptions,
  authentication, privilege, expert admissibility — the latter lives in
  `forensics/references/expert-admissibility.md`).

## Jurisdiction notes

- **U.S. federal**: FRCP and FRE govern; local rules and the judge's standing order
  control formatting, page limits, and pre-motion conference requirements — confirm
  them from the vault or the court's site (web-researcher) before drafting.
- **U.S. state**: procedures diverge (demurrer vs motion to dismiss, anti-SLAPP,
  fact pleading vs notice pleading). Name the state's analogue and confirm the rule.
- **India**: Order VII (plaint), Order VIII (written statement, 30/90-day window
  under the CPC and stricter under the Commercial Courts Act — confirm), Order XXXIX
  (temporary injunction: prima facie case, balance of convenience, irreparable
  injury), Section 9/11/34 of the Arbitration and Conciliation Act 1996. Use
  `case-law-researcher-in`; cite SCC/neutral citations as returned by the tools.

## References

- `references/motion-standards.md` — standards, burdens, what the brief must show,
  pitfalls for the common dispositive and procedural motions.
- `references/case-assessment.md` — liability/damages/defenses matrix, exposure
  ranges, litigate-vs-settle template.
- `references/discovery-playbook.md` — scope and proportionality, ESI, privilege
  log, deposition preparation.
