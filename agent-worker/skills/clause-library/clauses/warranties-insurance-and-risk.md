# Warranties, Insurance And Risk clauses

Each clause is a starting point: conform defined terms, section numbers, and cross-references to the agreement before use. Pair a warranty clause with the disclaimer in `limitation-of-liability.md` so the express warranties are the exclusive ones.

## Mutual Authority Warranties

- **id:** `warranty-authority-mutual`
- **category:** warranties
- **description:** Each party warrants organization, authority, no conflicts, and enforceability.
- **tags:** warranty, authority, organization, enforceability, no conflict

**Text**

Each Party represents and warrants to the other that: (a) it is duly organized, validly existing, and in good standing under the laws of its jurisdiction of organization; (b) it has full power and authority to enter into and perform this Agreement; (c) the execution and performance of this Agreement have been duly authorized and do not conflict with any agreement, instrument, or order binding on it; and (d) this Agreement constitutes its legal, valid, and binding obligation, enforceable against it in accordance with its terms.

## Services Warranty

- **id:** `warranty-services-workmanlike`
- **category:** warranties
- **description:** Provider warrants professional performance and re-performance as the remedy.
- **tags:** warranty, services, workmanlike, professional, re-perform, remedy
- **When to use / negotiation notes:** Providers keep the sole-remedy language and a short claim window (30 days); customers extend the window and add a refund fallback if re-performance fails.

**Text**

Provider warrants that the Services will be performed in a professional and workmanlike manner consistent with generally accepted industry standards by personnel with suitable skill and experience. Customer's sole and exclusive remedy, and Provider's entire liability, for breach of this warranty shall be for Provider to re-perform the non-conforming Services at no additional charge, provided that Customer notifies Provider in writing of the non-conformity within thirty (30) days after performance. If Provider is unable to re-perform the Services to conform to this warranty within a reasonable time, Customer may terminate the affected Statement of Work and receive a refund of the Fees paid for the non-conforming Services.

## Software / SaaS Warranty

- **id:** `warranty-software-conformance`
- **category:** warranties
- **description:** Software will materially conform to documentation; no malicious code.
- **tags:** warranty, software, documentation, conformance, malware, virus

**Text**

Provider warrants that (a) during the Subscription Term, the Service will perform materially in accordance with the Documentation, and (b) Provider will not knowingly introduce into the Service any virus, worm, trojan horse, or other malicious code. Provider's sole obligation, and Customer's exclusive remedy, for breach of clause (a) shall be for Provider to use commercially reasonable efforts to correct the non-conformity, and if Provider fails to do so within thirty (30) days after written notice, Customer may terminate the affected subscription and receive a pro-rata refund of prepaid, unused Fees.

## Non-Infringement Warranty

- **id:** `warranty-non-infringement`
- **category:** warranties
- **description:** Provider warrants deliverables do not infringe third-party IP, paired with IP indemnity.
- **tags:** warranty, non-infringement, intellectual property, third party
- **When to use / negotiation notes:** Providers limit to "to Provider's knowledge" and exclude patents; customers strike the knowledge qualifier. Usually enforced through the IP indemnity in `indemnification.md` rather than as a standalone damages claim.

**Text**

Provider represents and warrants that the Deliverables and Customer's use of them in accordance with this Agreement will not infringe, misappropriate, or otherwise violate any copyright, trademark, trade secret, or, to Provider's knowledge, patent of any third party.

## Compliance with Laws

- **id:** `compliance-with-laws`
- **category:** warranties
- **description:** Each party will comply with applicable laws, including anti-corruption and export controls.
- **tags:** compliance, laws, anti-bribery, FCPA, UK Bribery Act, export control, sanctions

**Text**

Each Party shall comply with all laws, regulations, and governmental orders applicable to its performance under this Agreement, including anti-bribery and anti-corruption laws (including the U.S. Foreign Corrupt Practices Act and the UK Bribery Act 2010), economic sanctions and export control laws, and applicable data protection laws. Neither Party shall, directly or indirectly, offer, pay, promise, or authorize any payment or anything of value to any government official or other person for the purpose of improperly obtaining or retaining business or any other improper advantage in connection with this Agreement.

## Insurance

- **id:** `insurance-standard`
- **category:** insurance
- **description:** Provider maintains CGL, professional/E&O, cyber, workers' compensation, and auto coverage with stated minimums.
- **tags:** insurance, CGL, E&O, professional liability, cyber, workers compensation, certificate, additional insured
- **When to use / negotiation notes:** Scale limits to deal size ($1M/$2M CGL and $1M–$5M E&O/cyber are common for mid-market services). Additional-insured and waiver-of-subrogation apply to CGL and auto, not to E&O. Ask for certificates, not policies.

**Text**

During the Term and for two (2) years thereafter, Provider shall maintain, at its own expense, with insurers rated at least A- VII by A.M. Best: (a) commercial general liability insurance with limits of not less than $1,000,000 per occurrence and $2,000,000 in the aggregate; (b) professional liability (errors and omissions) insurance, including coverage for technology services and network security and privacy liability, with limits of not less than $[AMOUNT] per claim and in the aggregate; (c) workers' compensation insurance as required by applicable law and employer's liability insurance with limits of not less than $1,000,000 per accident; and (d) commercial automobile liability insurance covering owned, hired, and non-owned vehicles with a combined single limit of not less than $1,000,000. The policies in clauses (a) and (d) shall name Customer as an additional insured and include a waiver of subrogation in favor of Customer. Provider shall furnish certificates of insurance evidencing such coverage upon request and shall provide at least thirty (30) days' prior written notice of cancellation or material reduction of any required coverage.

## Assignment — With Change-of-Control Carve-Out

- **id:** `assignment-change-of-control`
- **category:** boilerplate
- **description:** Consent required for assignment, except to an affiliate or successor in a merger or asset sale.
- **tags:** assignment, change of control, merger, successor, affiliate, consent
- **When to use / negotiation notes:** The change-of-control exception matters to any party that may be acquired. Counterparties sometimes exclude assignment to a competitor or require notice. Compare the plain version in `boilerplate.md`.

**Text**

Neither Party may assign or transfer this Agreement, by operation of law or otherwise, without the other Party's prior written consent (not to be unreasonably withheld, conditioned, or delayed); provided that either Party may assign this Agreement in its entirety, without consent but upon written notice, to (a) an Affiliate or (b) a successor in connection with a merger, acquisition, reorganization, or sale of all or substantially all of its assets or business to which this Agreement relates, so long as the assignee assumes all of the assigning Party's obligations in writing [and is not a direct competitor of the non-assigning Party]. Any attempted assignment in violation of this Section is void. Subject to the foregoing, this Agreement binds and benefits the Parties and their respective permitted successors and assigns.

## Escalation and Dispute Ladder

- **id:** `dispute-escalation-ladder`
- **category:** dispute-resolution
- **description:** Tiered negotiation (project managers → executives) before mediation or arbitration; carve-out for injunctive relief.
- **tags:** escalation, dispute, negotiation, executives, mediation, injunctive relief, carve-out
- **When to use / negotiation notes:** Put the ladder before the arbitration or forum clause in `dispute-resolution.md`. Keep each tier short (10–15 business days) so the ladder cannot be used to stall, and always preserve the right to seek interim relief.

**Text**

The Parties shall attempt in good faith to resolve any dispute arising out of or relating to this Agreement promptly by negotiation. Either Party may give the other written notice of a dispute, after which the Parties' respective project managers shall meet (in person or by video conference) within ten (10) business days to attempt to resolve it. If the dispute is not resolved within fifteen (15) business days after the notice, either Party may refer it in writing to the Parties' respective senior executives, who shall meet within a further ten (10) business days. If the dispute remains unresolved thirty (30) business days after the original notice, either Party may pursue the remedies available under Section [DISPUTE RESOLUTION]. Nothing in this Section prevents a Party from seeking interim or injunctive relief from a court of competent jurisdiction at any time to protect its intellectual property or Confidential Information.
