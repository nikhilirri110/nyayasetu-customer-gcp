// Personal injury: firm-standard playbooks, clauses and templates. Tort law is
// mostly state law, so positions name the federal rule where one exists (FTCA,
// Medicare, FMCSA, HIPAA, the Model Rules) and otherwise tell the reviewer which
// state rule to confirm. Regulatory citations were checked against the eCFR text
// current as of September 2026.
import type { PlaybookSeed } from './playbooks.js';
import type { ClauseSeed } from './clauses.js';
import type { DocSeed } from './templates.js';

export const PI_PLAYBOOKS: PlaybookSeed[] = [
  {
    name: 'Personal injury intake and case evaluation: firm standard',
    practice: 'Personal injury',
    owner: 'Personal injury practice group',
    description: 'Screening a new injury matter: limitation periods and notice-of-claim deadlines, conflicts, liability and comparative fault, insurance coverage, damages, liens, evidence preservation and the engagement.',
    md: `# Personal injury intake and case evaluation: firm standard

**Practice:** Personal injury (plaintiff)
**Primary sources:** Governing state law on limitations, comparative fault, notice of claim and damages; ABA Model Rules of Professional Conduct 1.5(c), 1.7, 1.8(e) and 7.3 (and the state versions); 42 U.S.C. 1395y(b); 45 CFR 164.508.
**Status:** Firm-standard review positions. Nearly every deadline and damages rule here is state law: confirm the rule for the state where the claim arose and where suit would be filed.

---

## How to use this playbook

Complete this review before the firm accepts the matter, and again when new facts arrive. **Escalate if** items go to the responsible attorney before the engagement letter is signed.

---

## 1. Limitation periods and notice deadlines

| | |
|---|---|
| **Preferred** | The limitation period for each claim and defendant is computed and calendared with a reminder well before it runs, including any shorter notice-of-claim deadline for a claim against a state, city, county, school district or public hospital. |
| **Fallback** | A tolling basis (minority, incapacity, discovery rule) documented with the facts that support it. |
| **Escalate if** | Any government defendant (notice periods can be a matter of months, and federal claims follow the FTCA playbook); a limitation date within 90 days; a medical malpractice claim with pre-suit requirements (affidavit of merit, notice, screening panel); or a wrongful death claim where the proper plaintiff is unclear. |
| **Severity** | High: deadline within 90 days or a missed notice period. Medium: tolling needed. Low: calendared with time to spare. |

## 2. Conflicts and the parties

| | |
|---|---|
| **Preferred** | Conflict check run on the client, every potential defendant, insurer and witness. Where the firm would represent a driver and a passenger from the same vehicle, the passenger's claim against the driver has been considered (Model Rule 1.7). |
| **Fallback** | Informed consent in writing where the conflict is consentable. |
| **Escalate if** | A potential claim by one prospective client against another; a minor or incapacitated client (guardian and court approval issues); or a referral from someone expecting a fee (Model Rules 1.5(e), 7.2 and 7.3). |
| **Severity** | High: non-consentable conflict. Medium: consent needed. Low: clear. |

## 3. Liability and comparative fault

| | |
|---|---|
| **Preferred** | A clear liability theory for each defendant supported by the police or incident report, photographs, witness names and any video, with the state comparative fault rule applied (pure comparative, modified at 50 or 51 percent, or contributory negligence). |
| **Fallback** | Disputed liability with a plan to get the evidence that resolves it (scene inspection, reconstruction, 911 audio, vehicle data). |
| **Escalate if** | The state bars recovery for the client's share of fault; the client may be mostly at fault; or liability depends on a product defect, premises, dram shop or government immunity. |
| **Severity** | High: likely no liability. Medium: contested. Low: clear. |

## 4. Insurance and collectability

| | |
|---|---|
| **Preferred** | All coverage identified: the defendant's liability limits, umbrella and employer coverage, the client's own med-pay or PIP, and uninsured or underinsured motorist coverage, with notice given under each policy on time. |
| **Fallback** | Limits unknown with a written request for disclosure where state law allows it. |
| **Escalate if** | Damages clearly exceed available coverage (consider policy-limits demand strategy and asset search); a coverage denial or reservation of rights; or a no-fault state threshold question. |
| **Severity** | High: no coverage and no collectable defendant. Medium: limits below damages. Low: adequate coverage. |

## 5. Damages and medical proof

| | |
|---|---|
| **Preferred** | Treatment records and itemised bills from every provider, obtained with a HIPAA-compliant authorization (45 CFR 164.508); wage loss documented by the employer; and a treating provider who can support causation and future care. |
| **Fallback** | Gaps in treatment explained by the client and documented. |
| **Escalate if** | Pre-existing conditions in the same body part; long gaps in treatment; a state damages cap; or future care that needs a life care planner or economist. |
| **Severity** | Medium: causation or gap issues. Low: well documented. |

## 6. Liens and health coverage

| | |
|---|---|
| **Preferred** | At intake, identify every payer with a possible reimbursement claim: Medicare (conditional payments under 42 U.S.C. 1395y(b)(2)), Medicaid, an ERISA plan, military or VA care, a hospital lien, and workers' compensation. Ask whether the client is a Medicare beneficiary or expects to be within 30 months. |
| **Fallback** | Payer unknown at intake, with an authorization to obtain the information. |
| **Escalate if** | The client is a Medicare beneficiary or receives SSDI; the case includes future medical damages; or a self-funded ERISA plan is involved. |
| **Severity** | Medium: lien status unknown. Low: identified. |

## 7. Evidence preservation

| | |
|---|---|
| **Preferred** | Preservation letters sent within days to each defendant, insurer and third party holding evidence (video, vehicle data, maintenance records, phone records), and the client told in writing not to delete social media, photos or messages. Loss of electronically stored information after a duty to preserve arises can bring sanctions under Fed. R. Civ. P. 37(e) or the state analogue. |
| **Fallback** | Evidence already lost, with a record of what existed and when the request was made. |
| **Escalate if** | A commercial vehicle is involved (use the trucking playbook); surveillance video that is overwritten on a short cycle; or a vehicle about to be repaired or salvaged. |
| **Severity** | High: key evidence at imminent risk. Medium: letters not yet sent. Low: preserved. |

## 8. Engagement and fee agreement

| | |
|---|---|
| **Preferred** | A written contingent fee agreement signed by the client stating the percentage at each stage, how expenses are handled and whether they are deducted before or after the fee is calculated, and which expenses the client pays whether or not there is a recovery (Model Rule 1.5(c)), plus any state-specific form, cap or client statement of rights. |
| **Fallback** | None. A contingent fee must be in writing. |
| **Escalate if** | The client is a minor or incapacitated (court approval of the fee may be required); the state caps or regulates PI fees; or the client asks for a loan (Model Rule 1.8(e) permits advancing costs, not living expenses, subject to state variations). |
| **Severity** | High: no signed agreement. Low: signed on the firm form. |
`,
  },
  {
    name: 'Settlement, liens and disbursement: firm standard',
    practice: 'Personal injury',
    owner: 'Personal injury practice group',
    description: 'From settlement authority to closing statement: client consent, Medicare conditional payments and future medicals, Medicaid, ERISA and other liens, release terms, trust accounting and the Rule 1.5(c) statement.',
    md: `# Settlement, liens and disbursement: firm standard

**Practice:** Personal injury (plaintiff)
**Primary sources:** ABA Model Rules 1.2(a), 1.4, 1.5(c), 1.8(g) and 1.15; 42 U.S.C. 1395y(b); 42 CFR 411.24 and 411.37; *Arkansas Dept. of Health and Human Services v. Ahlborn*, 547 U.S. 268 (2006); *Wos v. E.M.A.*, 568 U.S. 627 (2013); *Gallardo v. Marstiller*, 596 U.S. 420 (2022); *US Airways, Inc. v. McCutchen*, 569 U.S. 88 (2013); *Montanile v. Board of Trustees*, 577 U.S. 136 (2016).
**Status:** Firm-standard review positions. State lien statutes, Medicaid recovery rules and trust account rules vary: confirm the state rule.

---

## How to use this playbook

Run this review before the client accepts an offer, again before the release is signed, and again before any money leaves the trust account.

---

## 1. Settlement authority

| | |
|---|---|
| **Preferred** | The client decides whether to settle (Model Rule 1.2(a)), after a written explanation of the offer, the estimated net to the client after fees, costs and liens, and the risks of going on (Model Rule 1.4). Authority is recorded in writing with its amount and date. |
| **Fallback** | Oral authority confirmed in writing the same day. |
| **Escalate if** | Two or more clients in one settlement (aggregate settlement: each client's informed consent in a signed writing, Model Rule 1.8(g)); a minor or incapacitated client (court approval); or a wrongful death settlement needing court allocation. |
| **Severity** | High: no documented authority or aggregate settlement without consent. Low: documented. |

## 2. Medicare conditional payments

| | |
|---|---|
| **Preferred** | For a Medicare beneficiary: conditional payment amounts obtained before settlement, disputed where unrelated, and a final demand obtained and paid from settlement. Medicare must be repaid within 60 days of receipt of a primary payment (42 CFR 411.24(h)); the recovery is reduced by a share of procurement costs (42 CFR 411.37). |
| **Fallback** | Settlement with funds held in trust for Medicare's final demand amount plus a margin. |
| **Escalate if** | The defendant or insurer asks to pay Medicare directly or to name Medicare as a payee; Medicare has a private right to double damages against a primary plan that fails to reimburse (42 U.S.C. 1395y(b)(3)(A)) and may recover from any entity that received payment, including counsel (42 CFR 411.24(g)). |
| **Severity** | High: settling without a conditional payment figure. Medium: dispute pending. Low: final demand in hand. |

## 3. Future medical expenses and Medicare

| | |
|---|---|
| **Preferred** | Where the client is or soon will be a Medicare beneficiary and the settlement includes future medical care, document how Medicare's interest was considered (for example an allocation for future care, a set-aside or a reasoned explanation why none is needed). Confirm current CMS guidance: there is no formal CMS review process for liability set-asides as of our last review. |
| **Fallback** | A release that states the allocation and the parties' consideration of Medicare's interest, with the client advised in writing. |
| **Escalate if** | The client has significant ongoing treatment related to the injury, or the defense insists on a set-aside. |
| **Severity** | Medium. |

## 4. Medicaid

| | |
|---|---|
| **Preferred** | The state Medicaid agency's claim is limited to the part of the settlement that represents payment for medical care (*Ahlborn*); that part can include past and future medical expenses (*Gallardo*). A state may not fix an irrebuttable allocation (*Wos*). Obtain the agency's itemised claim and the state's allocation procedure. |
| **Fallback** | Negotiate the claim down using the state's allocation or hearing procedure. |
| **Escalate if** | The client needs to keep Medicaid eligibility after settlement (special needs trust or pooled trust); or the settlement allocates little to medical expenses. |
| **Severity** | Medium. |

## 5. ERISA and other health plan claims

| | |
|---|---|
| **Preferred** | Obtain the plan document and summary plan description, and determine whether the plan is self-funded (ERISA may preempt state anti-subrogation law) or insured. Plan terms govern reimbursement, and common-fund principles apply only where the plan is silent (*McCutchen*). |
| **Fallback** | Negotiate a reduction based on procurement costs and the net recovery. |
| **Escalate if** | The plan asserts a lien and the firm is about to disburse (a plan can pursue identifiable funds, which is why funds are held until resolved; *Montanile* limits recovery from dissipated funds); or a federal program (TRICARE, VA, FEHBP) is involved. |
| **Severity** | High: disbursing over a known plan claim. Medium: plan type unknown. Low: resolved in writing. |

## 6. Release terms

| | |
|---|---|
| **Preferred** | The release covers only the released parties and the incident, preserves claims against others (including UM/UIM carriers, with consent to settle obtained where required), puts lien responsibility on the client only to the extent of liens actually asserted and resolved from the proceeds, and contains no confidentiality that restricts the lawyer's future practice (Model Rule 5.6(b)) or the client's dealings with Medicare, Medicaid, tax advisors or government agencies. |
| **Fallback** | Mutual confidentiality of amount only, with those carve-outs. |
| **Escalate if** | Broad indemnity for unknown liens; a release of parties who have not paid; tax characterisation language (damages for personal physical injuries are generally excluded from income under 26 U.S.C. 104(a)(2), punitive damages and interest are not); or a structured settlement proposal. |
| **Severity** | High: release of unpaid parties or waiver of UM/UIM. Medium: overbroad indemnity. Low: firm standard. |

## 7. Trust accounting and disbursement

| | |
|---|---|
| **Preferred** | Settlement funds are deposited in the trust account and disbursed only after they clear; the client and third parties with a lawful claim are promptly notified and paid; any disputed amount stays in trust until resolved (Model Rule 1.15(d) and (e)). |
| **Fallback** | Partial disbursement of undisputed amounts. |
| **Escalate if** | Any request to disburse before funds clear, to pay a lien the client disputes, or to pay anyone the client has not approved. |
| **Severity** | High: any deviation. |

## 8. Closing statement

| | |
|---|---|
| **Preferred** | At the end of the matter, a written statement to the client showing the outcome, the remittance to the client and how it was calculated: gross recovery, fee, each expense, each lien payment and the net (Model Rule 1.5(c)), signed by the client where state rules require. |
| **Fallback** | None. |
| **Escalate if** | The client disputes any line. |
| **Severity** | High: no written statement. |
`,
  },
  {
    name: 'Trucking accident evidence and FMCSA records: firm standard',
    practice: 'Personal injury',
    owner: 'Personal injury practice group',
    description: 'Commercial motor vehicle cases: preservation letter timing against FMCSA retention periods, hours-of-service and ELD data, driver qualification, post-accident testing, inspection and maintenance records, and the carrier\'s accident register.',
    md: `# Trucking accident evidence and FMCSA records: firm standard

**Practice:** Personal injury (commercial motor vehicle)
**Primary sources:** 49 CFR parts 382, 390, 391, 395 and 396 (Federal Motor Carrier Safety Regulations); Fed. R. Civ. P. 37(e); state spoliation law.
**Status:** Firm-standard review positions. Retention periods below are the regulatory minimums as of the September 2026 eCFR text; carriers may keep records longer, and state or insurer rules may apply. Confirm current rules before relying on a period.

---

## How to use this playbook

FMCSA minimum retention periods are short. The preservation letter must go out in the first days of the engagement and must name each record category below, because the carrier's duty to preserve beyond the regulatory minimum depends on notice.

---

## 1. Preservation letter

| | |
|---|---|
| **Preferred** | A preservation letter to the motor carrier, the driver, the carrier's insurer and any broker or shipper within days of the crash, naming each category in positions 2 to 6, the tractor and trailer (not to be repaired, sold or scrapped), the engine control module and event data, dash camera and telematics data, dispatch communications and the driver's phone records. |
| **Fallback** | A letter sent later with a request for confirmation of what has already been destroyed. |
| **Escalate if** | The vehicle is about to be released from a tow yard or repaired, or the carrier refuses to confirm preservation (consider a court order for inspection). |
| **Severity** | High: letter not sent within a week. |

## 2. Hours of service and ELD records

| | |
|---|---|
| **Preferred** | Request the records of duty status and supporting documents (ELD data, fuel receipts, toll records, bills of lading, dispatch records). Carriers must keep them for at least 6 months (49 CFR 395.8(k)(1)). Compare the logs with the supporting documents and the crash time. |
| **Fallback** | Reconstruct duty status from third-party records (fuel cards, tolls, GPS, customer logs). |
| **Escalate if** | The crash is more than five months old when the firm is retained; or the log shows edits or unassigned driving time. |
| **Severity** | High: records at risk. Medium: gaps. Low: produced. |

## 3. Driver qualification file

| | |
|---|---|
| **Preferred** | Request the driver qualification file: application, motor vehicle records, road test or equivalent, medical examiner's certificate, annual review and previous employer inquiries (49 CFR 391.51). The file is kept while the driver is employed and for three years after; some items may be removed three years after they were prepared (49 CFR 391.51(c) and (d)). |
| **Fallback** | Obtain the driver's record from the state licensing agency and the medical certificate from the national registry. |
| **Escalate if** | An expired medical certificate, a disqualifying record, or missing previous-employer inquiries (negligent hiring and retention claims). |
| **Severity** | Medium. |

## 4. Post-accident drug and alcohol testing

| | |
|---|---|
| **Preferred** | Determine whether testing was required: a fatality, or a citation for a moving violation plus injury treated away from the scene or a vehicle towed for disabling damage (49 CFR 382.303(a) and (b)). Alcohol tests should be done within 2 hours and may not be attempted after 8; drug tests may not be attempted after 32 hours, and the carrier must record why a test was not done in time (49 CFR 382.303(d)). Request the results and those records (retention periods in 49 CFR 382.401). |
| **Fallback** | Police toxicology or hospital records. |
| **Escalate if** | No test and no record of the reason, or a positive result. |
| **Severity** | Medium. |

## 5. Inspection, repair and maintenance

| | |
|---|---|
| **Preferred** | Request inspection, repair and maintenance records for the power unit and trailer, kept for 1 year and for 6 months after the vehicle leaves the carrier's control (49 CFR 396.3(c)), and driver vehicle inspection reports, kept for 3 months (49 CFR 396.11). |
| **Fallback** | An independent inspection of the vehicle and its components. |
| **Escalate if** | Brake, tire or lighting defects noted before the crash and not repaired. |
| **Severity** | Medium. |

## 6. Accident register and carrier safety history

| | |
|---|---|
| **Preferred** | Request the carrier's accident register, which must be kept for 3 years after each accident (49 CFR 390.15(b)), and review the carrier's public safety data and inspection history. |
| **Fallback** | Public data only. |
| **Escalate if** | A pattern of similar crashes or out-of-service orders (punitive damages and negligent supervision theories). |
| **Severity** | Low. |

## 7. Parties and coverage

| | |
|---|---|
| **Preferred** | Identify every potentially responsible party (driver, motor carrier, owner of the tractor and trailer, broker, shipper, maintenance vendor) and the carrier's insurance filings. |
| **Fallback** | Carrier and driver only, with discovery aimed at the others. |
| **Escalate if** | The driver is labelled an independent contractor, the carrier's authority is leased, or a broker selected an unsafe carrier. |
| **Severity** | Medium. |
`,
  },
  {
    name: 'Federal Tort Claims Act claims: firm standard',
    practice: 'Personal injury',
    owner: 'Personal injury practice group',
    description: 'Injury claims against the United States: federal employee scope, presenting the administrative claim with a sum certain, the two-year and six-month deadlines, exceptions, damages limits and the statutory fee cap.',
    md: `# Federal Tort Claims Act claims: firm standard

**Practice:** Personal injury (claims against the United States)
**Primary sources:** 28 U.S.C. 1346(b), 2401(b), 2671 to 2680; 28 CFR part 14; *McNeil v. United States*, 508 U.S. 106 (1993); *Feres v. United States*, 340 U.S. 135 (1950).
**Status:** Firm-standard review positions. Agency-specific claim regulations supplement 28 CFR part 14: check the agency's rules.

---

## How to use this playbook

Use this playbook whenever the at-fault person may be a federal employee or the injury happened on federal property or in a federal facility (including federally funded health centers deemed federal employees). Missing the administrative claim steps is usually fatal to the case.

---

## 1. Federal employee and scope of employment

| | |
|---|---|
| **Preferred** | Confirm the defendant is a federal employee acting within the scope of employment. The United States is the only proper defendant for those claims (28 U.S.C. 2679(b)(1)), and liability follows the law of the state where the act occurred (28 U.S.C. 1346(b)(1)). |
| **Fallback** | Uncertain status (contractor, deemed health center, National Guard): present an administrative claim to protect the deadline while the facts are confirmed. |
| **Escalate if** | The defendant is a government contractor (the FTCA excludes independent contractors, 28 U.S.C. 2671), or the claimant is an active-duty servicemember (*Feres*). |
| **Severity** | High: status unclear close to the deadline. |

## 2. Presenting the claim with a sum certain

| | |
|---|---|
| **Preferred** | Present a written claim (Standard Form 95 or equivalent) to the federal agency whose activities gave rise to the claim, stating a sum certain for each claimant, signed, with evidence of the representative's authority (28 CFR 14.2(a) and (b)(1)). Send it by a method that proves receipt; presentment is receipt by the agency. |
| **Fallback** | A claim sent to the wrong agency is transferred when the proper agency can be identified, but do not rely on it near the deadline. |
| **Escalate if** | Damages are still developing: the lawsuit cannot seek more than the claim amount except for newly discovered evidence or intervening facts (28 U.S.C. 2675(b)), so value the claim fully before presenting it, and amend before final action if needed. |
| **Severity** | High: no sum certain or no proof of authority. |

## 3. Two-year presentment deadline

| | |
|---|---|
| **Preferred** | The claim is presented within two years after it accrues (28 U.S.C. 2401(b)), calendared from the injury date. |
| **Fallback** | A later accrual date supported by the discovery rule for injuries whose cause was not known. |
| **Escalate if** | Fewer than 90 days remain. |
| **Severity** | High: within 90 days or passed. |

## 4. Waiting period and suit deadline

| | |
|---|---|
| **Preferred** | Do not sue until the agency denies the claim in writing or six months pass without a final decision, which the claimant may treat as a denial (28 U.S.C. 2675(a)). A suit filed too early must be dismissed (*McNeil*). After a written denial, sue within six months of its mailing (28 U.S.C. 2401(b); 28 CFR 14.9(a)), or ask for reconsideration within that period (28 CFR 14.9(b)). |
| **Fallback** | None. |
| **Escalate if** | A denial letter arrives; calendar six months from the mailing date that day. |
| **Severity** | High: suit deadline within 60 days. |

## 5. Exceptions to the waiver

| | |
|---|---|
| **Preferred** | Screen for the exceptions in 28 U.S.C. 2680, especially the discretionary function exception and the exclusion of most intentional torts (subject to the law enforcement proviso in 2680(h)). |
| **Fallback** | Plead facts showing the conduct involved a mandatory directive, not a policy judgment. |
| **Escalate if** | The claim arises from a policy choice, a foreign country incident, or combatant activity. |
| **Severity** | High: likely excepted. Medium: arguable. |

## 6. Damages and fees

| | |
|---|---|
| **Preferred** | Tell the client that the United States is not liable for punitive damages or prejudgment interest (28 U.S.C. 2674), that the case is tried to a judge without a jury (28 U.S.C. 2402), and that attorney fees may not exceed 20 percent of an administrative settlement or 25 percent of a judgment or a settlement after suit (28 U.S.C. 2678). The engagement letter reflects the caps. |
| **Fallback** | None. |
| **Escalate if** | A fee agreement or referral arrangement would exceed the caps. |
| **Severity** | High: fee terms above the cap. |
`,
  },
];

export const PI_CLAUSES: ClauseSeed[] = [
  {
    key: 'pi-contingent-fee',
    title: 'Contingent fee (personal injury)',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Client agrees to pay the Firm a fee equal to [33 1/3] percent of the gross recovery if the claim is resolved before a lawsuit is filed, [40] percent if it is resolved after a lawsuit is filed, and [ ] percent if it is resolved after an appeal is filed. "Recovery" means any money or property received by settlement, judgment or award, from any source, on the claims described in this agreement. The fee is calculated on the gross recovery before expenses are deducted. [Alternative: The fee is calculated on the recovery after expenses are deducted.] If there is no recovery, the Client owes no fee.`,
    guidance: `Model Rule 1.5(c) requires a writing signed by the client that states the method of determining the fee, including the percentage at settlement, trial or appeal, the expenses to be deducted, and whether they are deducted before or after the fee is calculated. Many states cap or regulate PI fees, require a specific form or a client statement of rights, or require court approval for minors. For claims against the United States, fees are capped by 28 U.S.C. 2678.`,
    tags: ['contingent fee', 'engagement', 'fee agreement'],
    source: 'ABA Model Rule 1.5(c)',
    variants: [{ label: 'Sliding scale', text: 'The fee is [ ] percent of the first $[amount] recovered, [ ] percent of the next $[amount], and [ ] percent of any amount above $[amount].' }],
  },
  {
    key: 'pi-costs-advanced',
    title: 'Case expenses advanced by the firm',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Firm will advance the reasonable expenses of pursuing the claim, such as filing fees, service costs, medical record charges, deposition and transcript costs, expert fees and investigation costs. The Firm will be repaid these expenses from any recovery [after / before] its fee is calculated. If there is no recovery, the Client [will not / will] owe the Firm for expenses advanced. The Firm will consult the Client before incurring any single expense over $[amount]. The Firm will not provide the Client with loans or living expenses.`,
    guidance: `Model Rule 1.8(e) permits advancing court costs and litigation expenses, with repayment contingent on the outcome; Rule 1.5(c) requires the agreement to tell the client which expenses the client must pay whether or not the client prevails. Some states allow limited humanitarian assistance; check the state rule before changing the last sentence.`,
    tags: ['expenses', 'engagement', 'fee agreement'],
    source: 'ABA Model Rules 1.5(c), 1.8(e)',
  },
  {
    key: 'pi-settlement-authority',
    title: 'Client control of settlement',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Firm will not accept or reject any settlement offer without the Client's approval. The Firm will tell the Client promptly about every settlement offer and will explain, in writing, the estimated amount the Client would receive after the fee, expenses and known liens. The Client will not settle directly with any party or insurer without first telling the Firm.`,
    guidance: `The decision to settle belongs to the client (Model Rule 1.2(a)); offers must be communicated (Rule 1.4). For multiple clients in one settlement, each client must give informed consent in a signed writing to the aggregate settlement (Rule 1.8(g)).`,
    tags: ['settlement', 'authority', 'engagement'],
    source: 'ABA Model Rules 1.2(a), 1.4, 1.8(g)',
  },
  {
    key: 'pi-lien-resolution',
    title: 'Authority to resolve liens and pay from proceeds',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Client authorises the Firm to identify, verify, negotiate and pay from the settlement proceeds any lien or reimbursement claim that the law requires to be paid, including claims by Medicare, Medicaid, health plans, hospitals and medical providers. The Firm will tell the Client about each claim and the amount proposed to be paid before paying it. The Firm will hold in its trust account any amount that is in dispute until the dispute is resolved, and will promptly pay the Client the undisputed balance.`,
    guidance: `Model Rule 1.15(d) and (e): deliver funds promptly to the client and third persons with lawful claims, and keep disputed amounts separate until resolved. Medicare must be repaid within 60 days of receipt of the settlement (42 CFR 411.24(h)).`,
    tags: ['liens', 'Medicare', 'trust account', 'disbursement'],
    source: 'ABA Model Rule 1.15; 42 CFR 411.24',
  },
  {
    key: 'pi-hipaa-authorization',
    title: 'HIPAA authorization: required elements',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `I authorise [provider name] to disclose to [Firm name], my attorneys, the following information: [complete medical records, itemised billing records, imaging and reports] for treatment from [date] to [date / the present]. The purpose of this disclosure is [evaluation and pursuit of my personal injury claim / at my request]. This authorization expires on [date or event, for example the conclusion of my claim].

I understand that I may revoke this authorization in writing at any time by sending notice to [provider], except to the extent the provider has already acted on it. I understand that the provider may not condition my treatment, payment, enrollment or eligibility for benefits on whether I sign this authorization. I understand that information disclosed under this authorization may be redisclosed by the recipient and may no longer be protected by federal privacy rules.

Signature: ______________________ Date: __________
[If signed by a personal representative: name and description of authority]`,
    guidance: `Core elements and required statements: 45 CFR 164.508(c)(1) and (c)(2) (description of the information, who discloses, who receives, purpose, expiration, signature and date; right to revoke, no conditioning, redisclosure). It must be in plain language and the individual gets a copy (164.508(c)(3) and (4)). Psychotherapy notes need a separate authorization, and records of substance use disorder treatment programs are also governed by 42 CFR part 2. A patient's own request to send records to a third party may be made under the right of access (45 CFR 164.524); confirm the current fee rules.`,
    tags: ['HIPAA', 'medical records', 'authorization'],
    source: '45 CFR 164.508(c)',
  },
  {
    key: 'pi-release-medicare',
    title: 'Release: Medicare and lien provisions (plaintiff position)',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'favorable',
    body: `Plaintiff represents that [Plaintiff is / is not] a Medicare beneficiary. Plaintiff will satisfy from the settlement proceeds any Medicare conditional payment claim for items and services related to the injuries released, as stated in Medicare's final demand, and the Firm will hold in trust the amount of any such claim until it is paid or resolved. Plaintiff's obligation to indemnify the Released Parties for any lien or reimbursement claim is limited to claims arising from payments for treatment of the released injuries and does not exceed the net settlement amount paid to Plaintiff. Nothing in this release waives Plaintiff's claims against any person or insurer not named as a Released Party, including under uninsured or underinsured motorist coverage.`,
    guidance: `Protects the client against open-ended indemnity and preserves other coverage. Keep Medicare reimbursement to the statutory framework (42 U.S.C. 1395y(b); 42 CFR 411.24). Where the client has UM/UIM coverage, obtain the carrier's consent to settle if the policy or state law requires it before signing.`,
    tags: ['release', 'Medicare', 'indemnity', 'settlement'],
    source: '42 U.S.C. 1395y(b); 42 CFR 411.24',
    variants: [{ label: 'Defense ask (concessive)', text: 'Plaintiff will indemnify and hold harmless the Released Parties from any claim by Medicare or any other lienholder arising from payments for the released injuries, up to the gross settlement amount.' }],
  },
  {
    key: 'pi-settlement-confidentiality',
    title: 'Settlement confidentiality with required carve-outs',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The parties will keep the amount of this settlement confidential, except that any party may disclose it (a) to the party's spouse, attorneys, accountants, tax advisors and financial planners, who will be told of this obligation; (b) to Medicare, Medicaid, any health plan or lienholder, any taxing authority, or any court or government agency; (c) as required by law, subpoena or court order; and (d) as needed to enforce this agreement. Plaintiff may state that the matter "has been resolved." Nothing in this agreement restricts any attorney's right to practice law.`,
    guidance: `A lawyer may not agree to a settlement term that restricts the lawyer's right to practice (Model Rule 5.6(b)). Confidentiality must not interfere with reporting to Medicare or Medicaid or with tax reporting. Some states limit confidentiality in settlements involving public hazards, public entities, or sexual harassment and assault; check the state rule.`,
    tags: ['confidentiality', 'settlement', 'release'],
    source: 'ABA Model Rule 5.6(b)',
  },
  {
    key: 'pi-preservation-demand',
    title: 'Evidence preservation demand (paragraph for letters)',
    category: 'Personal injury',
    jurisdiction: 'United States',
    position: 'favorable',
    body: `You are on notice of a claim arising from the [incident] on [date] at [location]. Please preserve, and instruct your employees, agents, insurers and vendors to preserve, all documents, tangible things and electronically stored information relating to the incident, the people and vehicles or premises involved, and your policies and training on the subject, including video and photographs, event data and telematics, communications, and inspection and maintenance records. This duty applies whether or not a record would otherwise be deleted or overwritten under a routine retention schedule. Do not repair, alter, sell or destroy [the vehicle / the premises condition / the product] before we have had a reasonable opportunity to inspect it.`,
    guidance: `A duty to preserve arises when litigation is reasonably anticipated; loss of electronically stored information after that point can bring measures under Fed. R. Civ. P. 37(e) or the state analogue, and state law governs spoliation of tangible evidence. Name the record categories specifically. For commercial trucks, add the FMCSA categories from the trucking playbook.`,
    tags: ['preservation', 'spoliation', 'evidence'],
    source: 'Fed. R. Civ. P. 37(e)',
  },
];

export const PI_TEMPLATES: DocSeed[] = [
  {
    key: 'pi-contingency-agreement',
    title: 'Contingent fee agreement (personal injury)',
    kind: 'template',
    practice: 'Personal injury',
    summary: 'Engagement and contingent fee agreement for a personal injury claim, meeting Model Rule 1.5(c): scope, fee percentages by stage, expenses, liens, settlement authority, termination and closing statement.',
    tags: ['contingent fee', 'engagement', 'fee agreement'],
    text: `CONTINGENT FEE AGREEMENT

Client: [client name] ("Client")
Firm: [firm name] ("Firm")
Claim: Injuries and losses arising from the [incident] on [date] at [location] (the "Claim").

1. Scope. The Firm will investigate and pursue the Claim against [known parties] and any other responsible party, through settlement or trial in the trial court. The scope does not include an appeal, any claim for property damage, workers' compensation, disability benefits, or defending any claim against the Client, unless agreed in writing.

2. Fee. The Client will pay the Firm [33 1/3] percent of the gross recovery if the Claim is resolved before a lawsuit is filed, [40] percent if resolved after a lawsuit is filed, and [ ] percent if resolved after an appeal is filed. The fee is calculated on the gross recovery, before expenses are deducted. If there is no recovery, the Client owes no fee. [State-required fee schedule or statement of client rights attached as Exhibit A.]

3. Expenses. The Firm will advance reasonable expenses (filing and service fees, record charges, depositions, experts and investigation). Expenses are repaid from the recovery after the fee is calculated. If there is no recovery, the Client [will not / will] owe the Firm for expenses. The Firm will consult the Client before any single expense over $[amount].

4. Liens. The Client authorises the Firm to pay from the recovery any lien or reimbursement claim the law requires to be paid, after telling the Client about it. Disputed amounts stay in the Firm's trust account until resolved.

5. Settlement. The Firm will not settle without the Client's approval and will explain each offer in writing, with an estimate of the net to the Client.

6. Client duties. The Client will tell the Firm the truth, keep the Firm informed of treatment and contact details, not post about the Claim on social media, not delete any photos, messages or posts, and not talk to insurers or other parties about the Claim without the Firm.

7. Termination. The Client may end this agreement at any time. If the Client does, the Firm may be entitled to a fee for its work to the extent the law allows, and to repayment of expenses, from any later recovery. The Firm may withdraw as the rules of professional conduct permit.

8. Closing statement. When the Claim ends, the Firm will give the Client a written statement showing the recovery, the fee, each expense, each lien payment and the amount paid to the Client.

9. No guarantee. The Firm has not promised any result.

Client: ______________________ Date: ______
Firm: ______________________ [Attorney name] Date: ______
`,
  },
  {
    key: 'pi-letter-of-representation',
    title: 'Letter of representation to insurer',
    kind: 'template',
    practice: 'Personal injury',
    summary: 'First letter to a liability or UM/UIM carrier: notice of representation, no direct contact, request for coverage information and preservation.',
    tags: ['letter of representation', 'insurer', 'notice'],
    text: `[FIRM LETTERHEAD]

[Date]

[Claims representative name]
[Insurer name]
[Address or email]

Re: Our client: [client name]
Your insured: [insured name]
Claim number: [number, if known]
Date of loss: [date]

Dear [name]:

This firm represents [client name] for injuries sustained in the [incident] of [date]. Please direct all communication about this claim to me and do not contact our client directly. Our client will not give a recorded statement.

Please send us, within [30] days:
1. A copy of the declarations page for every policy that may cover this loss, including umbrella or excess coverage, [or the policy limits disclosure available under (state statute)];
2. Any statement by our client in your possession;
3. The name of each adjuster assigned.

Please also preserve all evidence relating to the incident, including photographs, video, recorded statements, vehicle data, and your claim file.

[If the carrier is the client's own: Please also open a claim under the med-pay/PIP and uninsured/underinsured motorist coverage of policy number (number), and treat this letter as notice under those coverages.]

Very truly yours,

[Attorney name]
[Firm]
`,
  },
  {
    key: 'pi-trucking-preservation-letter',
    title: 'Evidence preservation letter (commercial truck crash)',
    kind: 'template',
    practice: 'Personal injury',
    summary: 'Preservation demand to a motor carrier naming the FMCSA record categories, the vehicle and electronic data, sent in the first days of the engagement.',
    tags: ['trucking', 'FMCSA', 'preservation', 'spoliation'],
    text: `[FIRM LETTERHEAD]

[Date]

BY EMAIL AND CERTIFIED MAIL

[Motor carrier legal name], USDOT No. [number]
[Address]

cc: [Insurer]; [Driver]; [Broker / shipper, if known]

Re: Demand to preserve evidence
Crash of [date] at [location] involving your [tractor unit number / plate] and [trailer number] driven by [driver name]

Dear Sir or Madam:

This firm represents [client name], who was injured in the crash described above. A claim will be made against you. You must preserve all evidence relating to the crash, whether or not a record would otherwise be discarded under your retention schedule or the minimum periods in the Federal Motor Carrier Safety Regulations. This includes:

1. The tractor and trailer, and all components, in their post-crash condition. Do not repair, sell, salvage or alter them before we inspect them.
2. Engine control module, event data recorder, electronic logging device, telematics, GPS, collision avoidance and dash camera data (forward and cab facing) for the 14 days before and the day of the crash.
3. Records of duty status and supporting documents for the driver for the 6 months before the crash (49 CFR part 395), including fuel, toll, meal and lodging receipts, bills of lading and dispatch records.
4. The driver qualification file and all driver investigation history (49 CFR 391.51), and the driver's personnel, training and discipline files.
5. Post-accident alcohol and controlled substance testing results, or the records explaining why tests were not performed (49 CFR 382.303), and the driver's testing history.
6. Inspection, repair and maintenance records for the tractor and trailer (49 CFR 396.3) and driver vehicle inspection reports (49 CFR 396.11).
7. Your accident register (49 CFR 390.15) and internal crash reports, photographs and investigation materials.
8. All communications with the driver on the day of the crash and the day before, including texts, messaging apps, dispatch system messages and phone logs.
9. Load documents, lease agreements, broker-carrier agreements and insurance policies.

Please confirm in writing within 10 days that this evidence is being preserved, and tell us about any of it that no longer exists. We request a joint inspection of the vehicle on a mutually convenient date within [14] days.

Very truly yours,

[Attorney name]
[Firm]
`,
  },
  {
    key: 'pi-medical-records-request',
    title: 'Medical records and billing request',
    kind: 'template',
    practice: 'Personal injury',
    summary: 'Cover letter to a provider requesting complete records and itemised bills, enclosing a HIPAA-compliant authorization.',
    tags: ['medical records', 'HIPAA', 'billing'],
    text: `[FIRM LETTERHEAD]

[Date]

Medical Records Department
[Provider name]
[Address / fax / portal]

Re: Patient: [name]; date of birth: [date]
Dates of service: [date] to [date / present]

Dear Records Custodian:

This firm represents the patient named above. Enclosed is an authorization signed by the patient that meets 45 CFR 164.508. Please send us:

1. Complete medical records for the dates of service, including intake forms, histories, physician and nursing notes, operative reports, discharge summaries, orders, and medication records;
2. Imaging reports [and images on disc];
3. An itemised statement of all charges, payments and adjustments by CPT code and date, showing the payer for each payment;
4. A certification of the records by the custodian [in the form required by (state evidence rule)].

[Psychotherapy notes and substance use disorder treatment records are not requested unless a separate authorization is enclosed.]

Please tell us before copying if charges will exceed $[amount]. Thank you.

Very truly yours,

[Paralegal / attorney name]
[Firm]

Enclosure: Authorization
`,
  },
  {
    key: 'pi-demand-letter',
    title: 'Settlement demand letter (personal injury)',
    kind: 'template',
    practice: 'Personal injury',
    summary: 'Demand package letter to a liability insurer: liability, injuries and treatment, specials, general damages, and a time-limited demand within policy limits.',
    tags: ['demand letter', 'settlement', 'damages'],
    text: `[FIRM LETTERHEAD]

[Date]

[Adjuster name]
[Insurer]
[Address]

Re: Our client: [name]; your insured: [name]; claim number: [number]; date of loss: [date]

CONFIDENTIAL SETTLEMENT COMMUNICATION [cite the state evidence rule and Fed. R. Evid. 408]

Dear [name]:

We make this demand to settle our client's claim against your insured.

1. Liability
[Short, factual account with the police report, photographs, witness statements and any admissions. Cite the traffic law or safety rule the insured violated.]

2. Injuries and treatment
[Chronological summary by provider: diagnosis, treatment, procedures, current status and prognosis. Quote the treating providers on causation and future care.]

3. Economic damages
Medical expenses to date: $[amount] (itemised bills enclosed, Exhibit [ ])
Future medical care: $[amount] (support: [ ])
Lost wages: $[amount] (employer verification enclosed)
Other out-of-pocket losses: $[amount]
Total economic damages: $[amount]

4. Non-economic damages
[Pain, limits on work, family and daily life, in the client's words and those of family and co-workers.]

5. Demand
Our client will settle all claims against your insured for $[amount] [the policy limits of $(amount)], in exchange for a release of your insured only, with no confidentiality and no indemnity beyond liens paid from the proceeds. This offer remains open until [time] on [date], after which it is withdrawn. [State any statutory requirements for a time-limited demand in (state).]

Enclosures: [exhibit list]

Very truly yours,

[Attorney name]
[Firm]

Drafting notes (delete before sending): confirm any state statute on time-limited demands and its content and delivery requirements; confirm lien amounts before stating a net; do not send medical records beyond the injuries claimed.
`,
  },
  {
    key: 'pi-closing-statement',
    title: 'Settlement closing statement',
    kind: 'template',
    practice: 'Personal injury',
    summary: 'Written statement to the client at the end of a contingent fee matter showing the recovery, fee, expenses, liens and net, as Model Rule 1.5(c) requires.',
    tags: ['closing statement', 'settlement', 'trust account', 'disbursement'],
    text: `SETTLEMENT CLOSING STATEMENT

Client: [name]
Matter: [claim description]
Settlement with: [payor(s)]
Date funds cleared in trust: [date]

A. Gross recovery                                   $[amount]

B. Attorney fee ([ ] percent of [gross / net] recovery,
   per the agreement dated [date])                  $[amount]

C. Case expenses advanced by the Firm (itemised list attached)
   Filing and service fees                          $[amount]
   Medical records                                  $[amount]
   Experts                                          $[amount]
   Depositions and transcripts                      $[amount]
   Other                                            $[amount]
   Total expenses                                   $[amount]

D. Liens and reimbursement claims paid from proceeds
   Medicare (final demand dated [date])             $[amount]
   [Health plan / Medicaid / hospital]              $[amount]
   [Provider balances]                              $[amount]
   Total liens                                      $[amount]

E. Amounts held in trust pending resolution
   [Claimant and reason]                            $[amount]

F. Net to client (A minus B, C, D and E)            $[amount]

I have reviewed this statement, the attached expense list and the lien documents. I approve the distribution shown above.

Client: ______________________ Date: ______
Attorney: ______________________ Date: ______

Notes for the Firm (delete before sending): disburse only after funds clear; keep disputed amounts in trust (Model Rule 1.15(e)); follow any state requirement for a specific form or client signature on the closing statement.
`,
  },
  {
    key: 'pi-intake-checklist',
    title: 'Personal injury intake checklist',
    kind: 'checklist',
    practice: 'Personal injury',
    summary: 'Facts, documents and deadlines to capture at the first meeting on an injury claim.',
    tags: ['intake', 'checklist', 'personal injury'],
    text: `PERSONAL INJURY INTAKE CHECKLIST

Deadlines (attorney to confirm the state rule)
[ ] Date of incident: [ ]  State where it happened: [ ]
[ ] Limitation period for each claim: [ ]  Calendared: [ ]
[ ] Any government party (city, county, state, school, transit, federal)? Notice-of-claim deadline: [ ]
[ ] Federal employee or facility? Use the FTCA playbook.
[ ] Minor or incapacitated client? Guardian and court approval needed.

Conflicts
[ ] Client, all other drivers, owners, passengers, employers, insurers and witnesses run through conflicts

The incident
[ ] Police or incident report number and agency
[ ] Photographs and video (client's, witnesses', nearby businesses', dash cameras)
[ ] Witness names and contact details
[ ] Vehicles: plates, owners, current location (tow yard?), repair status
[ ] Commercial vehicle involved? Send the trucking preservation letter now.
[ ] Citations issued, and to whom

Insurance
[ ] Other party's insurer, policy and claim numbers
[ ] Client's auto policy: med-pay/PIP, UM/UIM limits
[ ] Client's health coverage: Medicare, Medicaid, employer plan (self-funded?), TRICARE/VA, none
[ ] Workers' compensation claim, if injured at work

Injuries and treatment
[ ] Every provider since the incident (ER, ambulance, doctors, therapy, pharmacy)
[ ] Prior injuries or treatment to the same body parts (last 10 years)
[ ] Current treatment plan and next appointment
[ ] HIPAA authorizations signed for each provider

Losses
[ ] Employer, position, pay rate and time missed
[ ] Out-of-pocket costs and receipts

Client instructions given
[ ] Do not speak to insurers or other parties
[ ] Do not post about the incident or injuries; do not delete anything
[ ] Keep a pain and activity journal and all receipts

Engagement
[ ] Contingent fee agreement signed (and any state-required statement of rights)
[ ] Preservation letters sent: [list and dates]
[ ] Letters of representation sent: [list and dates]
`,
  },
  {
    key: 'ftca-claim-checklist',
    title: 'FTCA administrative claim (SF-95) checklist',
    kind: 'checklist',
    practice: 'Personal injury',
    summary: 'Steps and deadlines for presenting a Federal Tort Claims Act claim and preserving the right to sue.',
    tags: ['FTCA', 'SF-95', 'federal claims', 'checklist'],
    text: `FTCA ADMINISTRATIVE CLAIM (SF-95) CHECKLIST

Before presenting
[ ] Confirm the at-fault person was a federal employee acting within the scope of employment (not a contractor)
[ ] Identify the agency whose activities gave rise to the claim (28 CFR 14.2(b)(1)) and its claims office address
[ ] Check the agency's own claim regulations
[ ] Accrual date: [ ]  Two-year presentment deadline (28 U.S.C. 2401(b)): [ ]  Calendared with a 90-day warning
[ ] Servicemember claimant? Check Feres before proceeding

The claim (SF-95 or equivalent written notice)
[ ] One claim per claimant (injured person, spouse's loss of consortium, estate)
[ ] Sum certain stated for each claimant, for injury and for property damage (28 CFR 14.2(a)); value future damages now, because the suit is capped at this amount absent new evidence (28 U.S.C. 2675(b))
[ ] Detailed description of the incident, the date, the place and the federal employees involved
[ ] Claimant's signature, or the representative's signature with title and evidence of authority (for example a signed retainer or letters of administration)
[ ] Supporting evidence: medical records and bills, wage loss, repair estimates, photographs
[ ] Fee agreement within the caps: 20 percent administrative settlement, 25 percent after suit (28 U.S.C. 2678)

Presenting
[ ] Sent by a method proving receipt (presentment is receipt by the agency)
[ ] Proof of receipt saved: date [ ]
[ ] Six months after receipt: [date]; suit may be filed after this date if there is no final decision (28 U.S.C. 2675(a))

After presenting
[ ] Respond to agency requests for information and medical examinations
[ ] Amend the claim before final action if damages increase
[ ] If a written denial arrives: suit or reconsideration request due within six months of the mailing date (28 CFR 14.9): [date]
[ ] Do not file suit before a denial or the end of the six months (McNeil v. United States)
`,
  },
];
