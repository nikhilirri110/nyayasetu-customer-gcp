# Privacy frameworks — GDPR, CCPA/CPRA, HIPAA, India DPDP

Orientation for applicability, obligations, and incident response. Thresholds,
timelines, and penalty figures change; confirm the current text and
supervisory guidance before advising a number. For any legal proposition that
will be relied on, verify through `legal-research`; for current agency
guidance use `web-researcher`.

## Comparison at a glance

| | GDPR (EU/UK) | CCPA/CPRA (California) | HIPAA (U.S. health) | DPDP Act (India) |
|---|---|---|---|---|
| Who is covered | Controllers/processors established in the EU, or targeting/monitoring EU residents | Businesses meeting revenue / data-volume / data-sale thresholds (confirm) doing business in CA | Covered entities (providers, plans, clearinghouses) and business associates | Data fiduciaries processing digital personal data in India, or outside India for goods/services offered in India |
| Legal basis | Required: one of six lawful bases (consent, contract, legal obligation, vital interests, public task, legitimate interests) | Notice-and-opt-out model; opt-in for minors' data sale; purpose limitation and data minimization | Permitted uses (treatment, payment, operations) without authorization; authorization otherwise | Consent (free, specific, informed, unambiguous, withdrawable) or "certain legitimate uses" |
| Individual rights | Access, rectification, erasure, restriction, portability, objection, automated-decision rights | Know/access, delete, correct, opt out of sale/sharing, limit sensitive data use, non-discrimination | Access, amendment, accounting of disclosures, restrictions, confidential communications | Access, correction/erasure, grievance redressal, nomination |
| Security | Appropriate technical and organizational measures | Reasonable security; private right of action for breaches of certain data | Security Rule: administrative, physical, technical safeguards; risk analysis | Reasonable security safeguards |
| Breach notification | Supervisory authority within 72 hours of awareness unless unlikely to result in risk; individuals without undue delay if high risk | Individuals per the state breach statute; AG notice above a volume threshold | Individuals within 60 days; HHS (immediately if ≥ 500 affected; annual log otherwise); media for large breaches — confirm | Data Protection Board and affected principals in the form and time prescribed by rules (confirm) |
| Transfers | Adequacy, SCCs/IDTA, BCRs, derogations; transfer impact assessment | No transfer regime; contractual flow-downs to service providers | Business associate agreements | Government may restrict transfers to notified countries (confirm status) |
| Penalties | Up to 4% global turnover / €20m (higher tier) | Per-violation civil penalties, higher for intentional and minors | Tiered civil penalties per violation with annual caps; criminal for knowing misuse | Monetary penalties per instance up to statutory caps (confirm) |
| Enforcement | Supervisory authorities; private claims | CPPA and AG; private action for data breaches | HHS-OCR; state AGs | Data Protection Board of India |

## GDPR essentials

- **Roles**: controller decides purposes and means; processor acts on
  instructions under an Art. 28 contract (mandatory terms). Joint controllers
  need an arrangement.
- **Principles**: lawfulness/fairness/transparency, purpose limitation, data
  minimization, accuracy, storage limitation, integrity/confidentiality,
  accountability.
- **Special categories** (health, biometrics for ID, ethnicity, political
  opinions, etc.) need an Art. 9 condition on top of a lawful basis; criminal
  data under Art. 10.
- **Documentation**: records of processing (Art. 30), DPIAs for high-risk
  processing (Art. 35), DPO where required (Art. 37), representative for
  non-EU controllers (Art. 27).
- **Legitimate interests** requires a documented balancing test.
- **Cookies/ePrivacy**: consent for non-essential cookies under national
  implementations of the ePrivacy Directive.
- **Rights handling**: one month to respond (extendable), identity
  verification, exemptions — build a workflow.

## CCPA/CPRA essentials

- Applicability thresholds (revenue; volume of consumers' data bought/sold/
  shared; share of revenue from selling/sharing) — confirm current figures.
- Notices: at collection, privacy policy contents, "Do Not Sell or Share My
  Personal Information" and "Limit the Use of My Sensitive Personal
  Information" links; honor Global Privacy Control signals.
- Contracts: service provider/contractor terms with prescribed content; third
  parties receiving sold/shared data.
- Risk assessments and cybersecurity audits for higher-risk processing under
  the CPPA regulations (confirm effective dates).
- Employee and B2B data are in scope.
- Other states (Virginia, Colorado, Connecticut, Utah, Texas, Oregon, and
  more) follow a similar controller/processor model with universal opt-out
  mechanisms; keep a state matrix current.

## HIPAA essentials

- **Privacy Rule**: minimum necessary; uses and disclosures; authorizations;
  Notice of Privacy Practices; individual rights.
- **Security Rule**: risk analysis and risk management are the foundation
  (most enforcement actions cite their absence); required vs addressable
  implementation specifications; policies, training, access controls, audit
  logs, encryption practice.
- **Breach Notification Rule**: presumption of breach unless a documented
  four-factor risk assessment shows low probability of compromise; notice
  timelines above.
- **Business associates**: BAA with required terms; direct liability.
- **State law** overlays (stricter state medical privacy laws; substance-use
  records under Part 2).
- Reproductive-health and other recent amendments — confirm current status.

## India DPDP essentials

- Data fiduciary (controller-like) and data processor; Significant Data
  Fiduciaries carry extra duties (DPO in India, audits, DPIAs).
- Consent notice requirements; consent managers; processing of children's data
  requires verifiable parental consent with restrictions on tracking and
  targeted advertising (confirm exemptions).
- Duties: accuracy, security safeguards, breach notification, erasure when
  purpose is served or consent withdrawn, grievance officer.
- Data principal duties and penalties for false complaints.
- Interplay with sectoral rules (RBI data localization for payment data,
  CERT-In six-hour incident reporting — confirm) and the IT Act until fully
  superseded.

## Incident response sequence (any regime)

1. Contain and preserve (engage `forensics`; consider privilege by having
   counsel direct the investigation).
2. Scope: data elements, individuals, jurisdictions, systems, timeline of
   awareness (this starts most clocks).
3. Determine notification triggers regime by regime (personal data types and
   harm thresholds differ; encryption safe harbors).
4. Notify in the order the law requires; keep templates for individuals,
   regulators, and counterparties (contractual notice clauses often require
   24–72 hours — check the vault).
5. Remediate and document the decision record, including decisions *not* to
   notify and why.
