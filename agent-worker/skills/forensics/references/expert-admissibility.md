# Expert admissibility — Rule 702 / Daubert / Frye, report contents, attack themes

## 1. The standards

**Federal Rule of Evidence 702** (as amended effective December 2023 — confirm
current text): the proponent must show, by a preponderance, that (a) the
expert's specialized knowledge will help the trier of fact; (b) the testimony
is based on sufficient facts or data; (c) it is the product of reliable
principles and methods; and (d) the expert's opinion reflects a reliable
application of those principles and methods to the facts of the case. The
amendment emphasized that the court, not the jury, decides these questions
and that "reliable application" is a gate, not a weight issue.

**Daubert factors** (illustrative, not exhaustive): whether the theory or
technique can be and has been tested; peer review and publication; known or
potential error rate; existence and maintenance of standards controlling the
technique's operation; general acceptance in the relevant community. *Kumho
Tire* extends the gatekeeping to technical and other specialized knowledge;
*Joiner* permits exclusion where the analytical gap between data and opinion
is too great. Verify current circuit treatment via `legal-research`.

**Frye** (still used in some states — confirm the forum): general acceptance
of the methodology in the relevant scientific community; typically narrower
in scope (novel scientific evidence) and less searching on application.

**State variants**: many states adopted Rule 702 language with or without the
2023 amendment; some retain Frye or hybrids. Name the forum's rule before
analysis.

## 2. Disclosure and timing (federal civil)

Rule 26(a)(2)(B) retained experts: a signed written report containing a
complete statement of all opinions and the basis and reasons; the facts or
data considered; exhibits; qualifications and publications (10 years); prior
testimony list (4 years); compensation. Non-retained experts (treating
physicians, employees): summary disclosure under 26(a)(2)(C). Rebuttal
reports within the rule's window after the other side's disclosure;
supplementation duties. Draft reports and most attorney–expert communications
are protected (26(b)(4)(B)–(C)) except compensation, facts/data provided, and
assumptions provided. Confirm the scheduling order's expert deadlines.

## 3. Report structure that survives a challenge

1. Assignment and scope — the questions asked, in the expert's words.
2. Qualifications tied to the specific opinions (not a generic CV recitation).
3. Materials considered — complete list with Bates or document ids; state
   what was requested and not available.
4. Methodology — the recognized standard followed (name it: NIST, ISO/IEC
   27037, SWGDE, AICPA forensic standards, ASTM, industry guidance), the steps
   taken, tools and versions, validation performed, and any deviations with
   reasons.
5. Facts and data — what the analysis found, with exhibits; separate observed
   facts from inferences.
6. Opinions — each stated precisely, with the reasoning connecting method to
   facts to conclusion; confidence and limitations; alternative explanations
   considered and why rejected.
7. Rebuttal points (if responsive) — engage the other expert's method, not
   their credentials.
8. Signature, date, compensation, prior testimony, reservation to supplement.

Language discipline: no legal conclusions phrased as law ("the defendant
breached its duty"); no speculation beyond the data; no advocacy tone.

## 4. Attack themes (use to defend or to move to exclude)

- **Qualifications mismatch**: expertise in a field adjacent to the opinion.
- **Insufficient facts or data**: cherry-picked documents; did not review
  contrary evidence; relied on counsel's summary; assumed disputed facts
  without saying so.
- **Method not reliable**: no standard followed; ad hoc technique; no error
  rate or validation; tools not validated or misused; deviated from the
  vendor's or standard's procedure.
- **Unreliable application**: method fine, application sloppy — analytical
  gap; extrapolation beyond the data; ipse dixit ("in my experience").
- **Not helpful**: common-sense matters; legal conclusions; credibility
  opinions; damages models untethered to the theory of liability.
- **Procedural**: late or incomplete disclosure (Rule 37(c)(1) exclusion),
  undisclosed opinions at deposition, reliance on materials not produced.

For a motion to exclude: identify the specific opinion, the specific prong
failed, the record evidence (report pages, deposition lines), and the
remedy sought (exclusion in whole or part). See
`litigation/references/motion-standards.md` for brief structure; authority via
`legal-research`.

## 5. Field-specific notes

- **Digital forensics**: imaging with write-blockers and hash verification;
  tool validation (EnCase, FTK, Axiom, Cellebrite — versions matter);
  artifact interpretation (timestamps, time zones, deleted-file recovery,
  cloud sync artifacts); chain of custody; distinguish "the device shows"
  from "the user did."
- **Forensic accounting**: methodology (tracing, net-worth, bank-deposit,
  benchmarking), data completeness, reconciliations, treatment of
  assumptions; lost-profits models need causation, reasonable certainty,
  mitigation, and discounting; separate the accountant's role from the
  economist's where the forum expects it.
- **Medical**: differential diagnosis/etiology methodology; temporal
  relationship alone is not causation; literature support.
- **Engineering/product**: testing performed vs literature-only; alternative
  design feasibility; standards compliance.
- **Survey and statistics**: sample design, response rates, controls,
  significance; Reference Manual on Scientific Evidence as a touchstone.

## 6. Working with experts — counsel's checklist

Engage through counsel (privilege for consulting experts; testifying experts'
protections under 26(b)(4)); written engagement with scope; provide complete
materials and log them; do not draft the opinions; prepare the expert for
the Rule 702 factors in deposition; budget time for rebuttal; verify the
prior-testimony list and publications for consistency problems before the
other side finds them.

## 7. India notes

Expert opinion is a relevant fact under the Bharatiya Sakshya Adhiniyam
(formerly Section 45 Evidence Act — confirm section); courts treat it as
advisory and weigh the reasoning; electronic-evidence opinions from examiners
notified under Section 79A IT Act carry statutory recognition; court-appointed
commissioners and expert witnesses under the CPC; arbitral tribunals commonly
appoint or receive party experts under the IBA Rules. No Daubert-style
gatekeeping hearing exists; reliability is argued as weight.
