# Case assessment — matrix, exposure, and the litigate-vs-settle decision

A case assessment answers three questions a client actually asks: *How likely
are we to win? What does losing (or winning) cost? What should we do next?*
Build it from the record (via `case-file-research`) and verified authority (via
`legal-research`), not from impressions. State assumptions explicitly.

## 1. Liability matrix

One row per claim (or defense, when assessing from the defense side). Fill every
cell; "unknown — needs discovery" is a valid entry and is itself a finding.

| Claim | Elements | Record support (doc name + id) | Gaps / needed evidence | Key authority (verified) | Likelihood (L/M/H) |
|---|---|---|---|---|---|

Rules for the likelihood column:
- Rate each element, then the claim is only as strong as its weakest element.
- "High" means the record already contains admissible evidence on every element
  and the law is settled in the forum. Most claims are not High at intake.
- Separate what is *alleged* from what is *evidenced*. A complaint's allegation is
  not record support.

## 2. Defenses matrix

| Defense | Elements / burden | Record support | Gaps | Authority | Likelihood |
|---|---|---|---|---|---|

Always screen for the threshold defenses before the merits: statute of
limitations (and tolling), standing, jurisdiction and venue, arbitration or
forum-selection clause, release or waiver, failure to exhaust, immunity, notice
prerequisites (government claims, contractual notice-and-cure).

## 3. Damages and exposure

Break exposure into components and give a range for each, with the basis:

| Component | Low | Likely | High | Basis (documents, formulas, comparable outcomes) |
|---|---|---|---|---|
| Compensatory — economic | | | | invoices, payroll, expert model |
| Compensatory — non-economic | | | | jurisdiction norms, caps |
| Statutory / treble / punitive | | | | statute, conduct evidence, due-process limits |
| Pre-judgment interest | | | | statutory rate, accrual date |
| Attorneys' fees (shifting) | | | | contract clause, statute, offer-of-judgment rules |
| Injunctive / non-monetary | | | | business impact |
| Our own defense cost to trial | | | | phase budget |

Then adjust:
- **Probability-weighted exposure** = Σ (component × likelihood of liability on the
  claim that drives it). Present it as a range, not a point.
- **Collectability** (if plaintiff side): assets, insurance, solvency.
- **Insurance**: coverage position, reservation of rights, policy limits, duty to
  defend — read the policy if it is in the vault.
- **Time value and distraction**: months to resolution by phase; executive time.

## 4. Procedural posture and clock

- Current stage and the next three deadlines (confirm each from the scheduling
  order or the rule; do not guess dates).
- Motions available now and what each would cost / gain.
- Discovery still needed to close the gaps identified in §1–2, roughly costed.

## 5. Litigate-vs-settle template

Decision inputs:
1. Expected value of trial = P(win) × (recovery or avoided loss) − cost to trial −
   P(lose) × adverse consequences (fees, counterclaims, precedent, publicity).
2. Settlement value today = what the other side would plausibly accept, informed
   by their exposure matrix (run the same analysis from their side).
3. Non-monetary factors: relationship, confidentiality, precedent for other
   matters, injunction risk, ability to fund the fight, timing needs.
4. BATNA for each side.

Present: a recommended path (settle now / settle after a specific event such as a
ruling on the dispositive motion / litigate through trial), the settlement range
that makes sense, the leverage events that would shift the range, and the
decision points at which to revisit.

## 6. Output format

For a chat answer: a five-line summary (posture, strongest claim/defense, biggest
weakness, exposure range, recommended next step) followed by the matrices.

For a memo (produce via `legal-document-drafting`, `memos-and-opinions.md`):
executive summary → facts (with document cites) → liability matrix → defenses →
damages/exposure → procedural posture → recommendation → open questions and
assumptions. Mark the memo privileged and confidential attorney work product
where that is the user's practice.

## 7. Things a partner will ask

- "Where in the record does that fact come from?" — every fact has a doc + id.
- "Is that case still good law in this forum?" — verified by the researcher, or
  say it was not checked.
- "What is the worst realistic outcome?" — the High column with fees and interest.
- "What don't we know?" — the gaps column, ranked by how much each changes the
  answer.
- "What does it cost to find out?" — discovery scope and cost estimate.
