// Firm-standard US practice playbooks (immigration, employment, commercial).
// Written against the primary sources they cite; each position names its rule so a
// reviewer can check it. Volatile items (fees, cap season mechanics, agency policy)
// say "confirm current" rather than hard-coding a number.

export type PlaybookSeed = { name: string; practice: string; description: string; owner: string; md: string };

export const PLAYBOOKS: PlaybookSeed[] = [
  {
    name: 'H-1B petition review: firm standard',
    practice: 'Immigration',
    owner: 'Immigration practice group',
    description: 'Pre-filing review of an H-1B petition and LCA: specialty occupation, qualifications, LCA match, wage and benching duties, placement, amendments, status, termination.',
    md: `# H-1B petition review: firm standard

**Practice:** Immigration (employment-based, nonimmigrant)
**Primary sources:** INA §§ 101(a)(15)(H)(i)(b), 212(n), 214(i); 8 CFR 214.2(h); 20 CFR part 655, subparts H and I; USCIS Policy Manual; *Matter of Simeio Solutions*, 26 I&N Dec. 542 (AAO 2015); *Matter of Chawathe*, 25 I&N Dec. 369 (AAO 2010).
**Status:** Firm-standard review positions. Confirm current USCIS forms, fees and cap-season procedures before every filing; these change by rule and proclamation.

---

## How to use this playbook

Review the draft petition package (Form I-129 and H Supplement, certified LCA, support letter, evidence) against each position:

- **Preferred**: the petition as we want it filed.
- **Fallback**: acceptable with the stated support in the record.
- **Escalate if**: any listed fact pattern; the responsible attorney decides before filing.
- **Severity**: how to rate the gap on the matter's issue list.

The standard of proof is preponderance of the evidence (*Chawathe*): the record must show the claim is "more likely than not" true. Write for an adjudicator who has only the record.

---

## 1. Specialty occupation

| | |
|---|---|
| **Preferred** | The position normally requires at least a bachelor's degree in a specific specialty (or its equivalent) that is directly related to the duties, shown by the employer's requirements, industry norms and a detailed duty description (8 CFR 214.2(h)(4)(ii) and (iii)). |
| **Fallback** | A range of qualifying degree fields, where each field is directly related to the duties and the support letter explains the connection. |
| **Escalate if** | The requirement is a generic degree ("any bachelor's", "business administration" without specialization); duties read as entry-level or generic; or the SOC code is one USCIS commonly questions for the offered level. |
| **Severity** | High: generic-degree requirement or duties that do not support a specialty. Medium: range of fields without an explained nexus. Low: minor duty-description gaps. |

## 2. Beneficiary qualifications

| | |
|---|---|
| **Preferred** | U.S. bachelor's or higher in the required specialty, or a foreign degree with a credential evaluation showing U.S. equivalency in that specialty (8 CFR 214.2(h)(4)(iii)(C)). |
| **Fallback** | Education plus progressively responsible experience evaluated under 8 CFR 214.2(h)(4)(iii)(D) (three years of specialized experience for each year of missing education), documented by detailed employer letters. |
| **Escalate if** | Three-year foreign degree without an equivalency path; an experience-based evaluation relying on the evaluator's say-so without employer letters; or a licensed occupation where the license is not in hand. |
| **Severity** | High: no documented equivalency in the specialty. Medium: experience-based equivalency. Low: evaluation pending but degree is facially qualifying. |

## 3. LCA match

| | |
|---|---|
| **Preferred** | A certified LCA that matches the petition exactly: SOC code, wage level, every worksite (including home-office and third-party sites), full-time/part-time, and a validity period covering the requested H-1B dates (20 CFR 655.730-.731). |
| **Fallback** | Multiple certified LCAs that together cover every worksite and the full period. |
| **Escalate if** | Any worksite outside the LCA's area of intended employment; a wage level below the level the duties and requirements indicate; or LCA dates that do not cover the requested period. |
| **Severity** | High: worksite or wage mismatch. Medium: SOC code arguably inconsistent with duties. Low: clerical mismatch correctable before filing. |

## 4. Wage obligations, benching and deductions

| | |
|---|---|
| **Preferred** | The offer pays at least the higher of the actual wage and the prevailing wage from the start of employment; nonproductive time caused by the employer is paid (20 CFR 655.731(c)(7)); the employer bears the ACWIA fee (655.731(c)(10)(ii)) and does not pass the fraud-prevention fee or other petition costs to the employee where that would cut pay below the required wage (655.731(c)(9), (c)(12)). |
| **Fallback** | Unpaid leave only at the employee's documented request or for reasons that are the employee's own (655.731(c)(7)(ii)). |
| **Escalate if** | Any clause recouping the H-1B petition fees from the employee; a penalty for leaving before an agreed date (only bona fide liquidated damages valid under state law are permitted, 655.731(c)(10)(i)); or payroll records show benching. |
| **Severity** | High: fee recoupment or penalty clause, or evidence of benching. Medium: liquidated damages clause that needs a state-law check. Low: payroll-timing questions. |

## 5. Placement at third-party worksites and bona fide position

| | |
|---|---|
| **Preferred** | A specific, non-speculative position is available on the requested start date, with contracts, work orders or an end-client letter describing the work and who controls it where the beneficiary works off-site. |
| **Fallback** | An employer letter with an itinerary and statement of work, plus evidence of the employer's right to control the work. |
| **Escalate if** | No end-client documentation for off-site work; the itinerary is speculative; or the employer's right to control is unclear. |
| **Severity** | High: speculative employment. Medium: thin end-client evidence. Low: documentation present but dated. |

## 6. Material changes and amended petitions

| | |
|---|---|
| **Preferred** | Any material change, including a move to a worksite outside the area of intended employment on the existing LCA, is covered by a new LCA and an amended or new petition filed before the change (*Simeio*; 8 CFR 214.2(h)(2)(i)(E)). |
| **Fallback** | Moves within the same area of intended employment covered by the existing LCA, with notice posted at the new worksite. |
| **Escalate if** | The beneficiary has already moved, changed role materially, or changed to part-time without an amendment; or a corporate restructuring changed the employer entity. |
| **Severity** | High: change already made without an amendment. Medium: planned change inside 30 days. Low: move within the same area. |

## 7. Maintenance of status

| | |
|---|---|
| **Preferred** | Continuous status shown by I-94, pay records and prior approvals; change-of-status or extension filed while status is valid. |
| **Fallback** | Filing within a grace period (for example, up to 60 days after employment ends, 8 CFR 214.1(l)(2)) with a clear record of the dates. |
| **Escalate if** | Any gap in status, unauthorized employment, or an I-94 that ends before the filing date; or the beneficiary is abroad and a consular or entry-fee issue may apply (see topic 8). |
| **Severity** | High: status gap or unauthorized work. Medium: filing inside a grace period. Low: record gaps that paperwork cures. |

## 8. Cap, registration and new-petition requirements

| | |
|---|---|
| **Preferred** | Cap-exempt, or selected in the current registration with the petition filed inside the filing window; any entry-related payment or exception that applies to new petitions for beneficiaries outside the United States confirmed against current USCIS guidance before filing. |
| **Fallback** | Cap-gap coverage for an F-1 student with a timely filed change-of-status petition (8 CFR 214.2(f)(5)(vi)). |
| **Escalate if** | Registration data does not match the petition; the beneficiary is outside the United States and a new-petition payment or restriction may apply; or cap-exempt status rests on an affiliation that is not documented. |
| **Severity** | High: registration mismatch or an unconfirmed payment requirement. Medium: cap-exemption documentation thin. Low: timing only. |

## 9. Termination, return transportation and withdrawal

| | |
|---|---|
| **Preferred** | On early termination the employer notifies USCIS, offers reasonable return transportation (8 CFR 214.2(h)(4)(iii)(E)) and withdraws the LCA, creating a bona fide termination and ending back-wage exposure. |
| **Fallback** | Termination documented and return transportation offered in writing, with USCIS notice to follow within days. |
| **Escalate if** | Employment ended without USCIS notice or a transportation offer; or the employer continues to hold the petition while the employee is not working. |
| **Severity** | High: no bona fide termination (back-wage exposure). Medium: steps incomplete. Low: steps done but not documented in the file. |

## 10. LCA compliance file

| | |
|---|---|
| **Preferred** | Public access file complete within one working day of filing the LCA (20 CFR 655.760) and notice posted for 10 business days at each worksite or given electronically (655.734). |
| **Fallback** | File complete before the petition is filed. |
| **Escalate if** | No public access file, no posting, or a Wage and Hour inquiry is pending. |
| **Severity** | High: missing file with an inquiry pending. Medium: missing items. Low: late posting cured. |

---

## Deadlines to calendar

- RFE or NOID response: the due date on the notice. The regulations allow no extension (8 CFR 103.2(b)(8)(iv)); build a filing buffer.
- Grace periods and I-94 end dates for every beneficiary.
- LCA and petition end dates, so the extension can be filed up to 6 months before expiry.
`,
  },
  {
    name: 'Employment-based green card (PERM → I-140 → I-485): firm standard',
    practice: 'Immigration',
    owner: 'Immigration practice group',
    description: 'Positions for labor certification, the immigrant petition and adjustment of status: prevailing wage, recruitment, ability to pay, priority dates, portability and status bars.',
    md: `# Employment-based green card (PERM → I-140 → I-485): firm standard

**Practice:** Immigration (employment-based, immigrant)
**Primary sources:** INA §§ 203(b), 204(j), 245(a), (c), (k); 20 CFR part 656; 8 CFR 204.5, 245.1, 245.25; AC21 §§ 104(c), 106(a) and (b); USCIS Policy Manual vols. 6-7; *Matter of Dhanasar*, 26 I&N Dec. 884 (AAO 2016) for national-interest waivers.
**Status:** Firm-standard positions. Confirm the current Visa Bulletin, DOL processing and USCIS fee schedule for each case.

---

## 1. Job requirements and prevailing wage

| | |
|---|---|
| **Preferred** | Requirements are the employer's actual minimum requirements, normal for the occupation (20 CFR 656.17(h)); a prevailing wage determination is obtained and the offered wage meets it (656.40). |
| **Fallback** | Requirements above the normal level, supported by business-necessity documentation. |
| **Escalate if** | Requirements appear tailored to the beneficiary; experience was gained with the sponsoring employer in a substantially comparable role (656.17(i)); or a foreign-language requirement lacks business necessity. |
| **Severity** | High: tailored requirements or employer-gained experience in a comparable role. Medium: business necessity needed. Low: normal requirements. |

## 2. Recruitment and timing

| | |
|---|---|
| **Preferred** | Mandatory recruitment (SWA job order for 30 days, two Sunday print ads, and for professional roles three additional steps) runs within the 180 days before filing, with a 30-day wait after the last mandatory step; notice of filing posted for 10 consecutive business days (656.10(d), 656.17(e)). |
| **Fallback** | Recruitment report prepared with every U.S. applicant considered and lawful, job-related reasons for each rejection. |
| **Escalate if** | Any U.S. applicant who meets the minimum requirements was rejected; recruitment falls outside the timing windows; or the notice of filing was not posted at the worksite. |
| **Severity** | High: qualified U.S. applicant rejected or timing outside the window. Medium: incomplete recruitment report. Low: documentation clean-up. |

## 3. Audit file and costs

| | |
|---|---|
| **Preferred** | Audit file retained for five years from filing (656.10(f)); the employer pays all labor certification costs, including attorney fees for the PERM stage (656.12(b)). |
| **Fallback** | Employee pays only for immigrant-stage costs that benefit the employee, documented in writing. |
| **Escalate if** | The employee has paid or reimbursed any PERM-stage cost, or a repayment clause covers PERM costs. |
| **Severity** | High: employee-paid PERM costs. Medium: repayment clause needing review. Low: file-keeping gaps. |

## 4. Classification and ability to pay (I-140)

| | |
|---|---|
| **Preferred** | Evidence of the beneficiary's qualifications as of the priority date and the employer's continuing ability to pay the proffered wage from the priority date (8 CFR 204.5(g)(2)) through annual reports, federal tax returns or audited financials. |
| **Fallback** | Wages actually paid to the beneficiary at or above the proffered wage, or net income or net current assets covering the difference. |
| **Escalate if** | Multiple pending sponsorships strain ability to pay; the qualifying experience letter is missing or not on letterhead with duties and dates; or an NIW claim does not map to each *Dhanasar* prong. |
| **Severity** | High: ability to pay not shown. Medium: experience documentation thin. Low: supplementary evidence only. |

## 5. Priority date and visa availability

| | |
|---|---|
| **Preferred** | Priority date current under the chart USCIS designates for the month; chargeability (country of birth, with cross-chargeability where available) confirmed. |
| **Fallback** | File when current; diarise the Visa Bulletin each month until then. |
| **Escalate if** | The beneficiary's status will expire before the priority date is expected to be current, or a retrogression risk affects a pending I-485. |
| **Severity** | High: status expiry before availability with no extension path. Medium: retrogression risk. Low: monitoring only. |

## 6. Adjustment bars (I-485)

| | |
|---|---|
| **Preferred** | Lawful status maintained continuously since the last admission; no unauthorized employment (INA 245(c)). |
| **Fallback** | For employment-based applicants, violations totalling 180 days or less since the last lawful admission (INA 245(k)). |
| **Escalate if** | Violations exceed 180 days; any entry without inspection, crime or misrepresentation issue; or a prior removal order. |
| **Severity** | High: bar applies or inadmissibility issue. Medium: 245(k) calculation close to the limit. Low: clean history, document it. |

## 7. Portability and H-1B extensions beyond six years

| | |
|---|---|
| **Preferred** | Job change only after the I-485 has been pending 180 days, to a same-or-similar occupation, with Supplement J (INA 204(j); 8 CFR 245.25). H-1B extensions beyond six years supported by a PERM or I-140 pending 365 days, or an approved I-140 with the visa unavailable (AC21 §§ 104(c), 106(a) and (b)). |
| **Fallback** | New PERM with a new employer where portability is not available. |
| **Escalate if** | A job change before 180 days; an occupation that may not be same-or-similar; or an H-1B extension that depends on an I-140 later withdrawn or revoked. |
| **Severity** | High: portability not available for the move. Medium: same-or-similar analysis needed. Low: documentation only. |

## 8. Medical, travel and interim benefits

| | |
|---|---|
| **Preferred** | Form I-693 filed as USCIS instructions require at the time of filing; advance parole and EAD requested with the I-485; H-1B and L-1 holders maintain status to keep their travel options. |
| **Fallback** | Travel only on a valid H/L visa or advance parole, advised in writing. |
| **Escalate if** | The applicant plans to travel without advance parole and is not maintaining H/L status, or has any prior overstay. |
| **Severity** | High: travel would abandon the I-485. Medium: travel planning needed. Low: routine. |
`,
  },
  {
    name: 'Separation and release agreements: firm standard',
    practice: 'Employment',
    owner: 'Employment practice group',
    description: 'Positions for employee separation agreements: ADEA/OWBPA waiver requirements, consideration, confidentiality and non-disparagement, restrictive covenants, tax timing and immigration consequences.',
    md: `# Separation and release agreements: firm standard

**Practice:** Employment (US)
**Primary sources:** 29 U.S.C. § 626(f) (OWBPA); 29 CFR 1625.22-.23; Speak Out Act, 42 U.S.C. § 19401 et seq.; 26 U.S.C. § 409A; 20 CFR 655.731(c)(7) and 8 CFR 214.2(h)(4)(iii)(E) for H-1B employees.
**Status:** Firm-standard positions. Check the governing state's law on releases, restrictive covenants and final pay before signing.

---

## 1. ADEA waiver (employees 40 and over)

| | |
|---|---|
| **Preferred** | Written in plain language, refers specifically to the ADEA, waives no claims arising after signature, gives consideration beyond anything already owed, advises in writing to consult an attorney, gives 21 days to consider (45 days for a group program) and 7 days to revoke (29 U.S.C. § 626(f)(1)). |
| **Fallback** | The employee may sign early, voluntarily, without inducement. |
| **Escalate if** | Any statutory element is missing; a group program lacks the decisional-unit disclosures (§ 626(f)(1)(H)); or the agreement shortens the revocation period. |
| **Severity** | High: a missing element makes the ADEA waiver unenforceable. Medium: disclosures incomplete. Low: drafting clarity. |

## 2. Scope of release and carve-outs

| | |
|---|---|
| **Preferred** | A general release of known and unknown claims with express carve-outs for non-waivable rights: vested benefits, unemployment and workers' compensation, indemnification and D&O coverage, and the right to file a charge with or give information to a government agency. |
| **Fallback** | The agency carve-out keeps the right to file a charge but waives recovery of individual monetary relief, except whistleblower awards. |
| **Escalate if** | The release purports to bar agency charges or whistleblower awards, or releases claims the governing state does not allow to be released privately. |
| **Severity** | High: bars agency participation or whistleblower awards. Medium: a state-law carve-out missing. Low: drafting. |

## 3. Confidentiality and non-disparagement

| | |
|---|---|
| **Preferred** | Confidentiality limited to the agreement's terms and the employer's confidential information, with express carve-outs for protected disclosures, and for sexual assault and sexual harassment disputes as the Speak Out Act and state law require. |
| **Fallback** | A mutual non-disparagement clause with the same carve-outs and a definite list of employer representatives bound. |
| **Escalate if** | Broad confidentiality or non-disparagement for a non-supervisory employee without carve-outs; or a clause that would silence a harassment claim. |
| **Severity** | High: no protected-disclosure carve-out. Medium: breadth risk under current labor-board law. Low: drafting. |

## 4. Restrictive covenants

| | |
|---|---|
| **Preferred** | Reaffirm existing, enforceable covenants; any new covenant is reasonable in time, geography and scope and is supported by consideration under the governing state's law. |
| **Fallback** | Non-solicitation of customers and employees only, 12 months or less. |
| **Escalate if** | A non-compete for an employee in a state that bans or restricts it (for example, California), or below a state income threshold. |
| **Severity** | High: unenforceable non-compete. Medium: state-law check needed. Low: reaffirmation only. |

## 5. Payment, tax and timing

| | |
|---|---|
| **Preferred** | Severance paid after the revocation period ends; final wages and accrued PTO paid as state law requires regardless of signature; payment timing fixed so the employee's choice of signature date cannot shift payment between tax years (§ 409A). |
| **Fallback** | "Paid in the later tax year" language where the consideration and revocation period can span year-end. |
| **Escalate if** | Severance is conditioned on the release but paid on a schedule the employee controls; or final pay is withheld pending signature. |
| **Severity** | High: § 409A timing defect or final pay withheld. Medium: withholding and reporting questions. Low: drafting. |

## 6. Employees on work visas

| | |
|---|---|
| **Preferred** | For H-1B employees: pay through the termination date, written offer of reasonable return transportation, USCIS notified and the LCA withdrawn (bona fide termination); the release does not waive wage claims under 20 CFR 655.731. The employee is told in writing about the grace period that may apply. |
| **Fallback** | Garden leave on full pay while the employee arranges a change of employer. |
| **Escalate if** | Termination of a sponsored employee without the bona fide termination steps, or with a pending I-485 or PERM. |
| **Severity** | High: back-wage exposure or a green-card process affected. Medium: steps incomplete. Low: advisory only. |
`,
  },
  {
    name: 'Commercial contract review: firm standard',
    practice: 'Corporate',
    owner: 'Corporate practice group',
    description: 'Positions for customer and vendor agreements (SaaS, services, supply): liability caps, indemnities, IP, confidentiality, data protection, termination, payment, assignment and governing law.',
    md: `# Commercial contract review: firm standard

**Practice:** Corporate / commercial (US)
**Status:** Firm-standard positions for the client's side. Flip "preferred" and "fallback" when acting for the counterparty. Terms worse than the fallback need the responsible attorney before signing.

---

## 1. Limitation of liability

| | |
|---|---|
| **Preferred** | Mutual cap at 12 months' fees; mutual exclusion of indirect and consequential damages; carve-outs for confidentiality breach, indemnified third-party claims, gross negligence and wilful misconduct. |
| **Fallback** | Cap at fees paid in the prior 12 months with a super-cap (2-3x) for data breach. |
| **Escalate if** | Uncapped liability for our client other than the carve-outs; a cap below 6 months' fees; or consequential-damages exclusion that removes the client's main remedy. |
| **Severity** | High: uncapped exposure or no meaningful remedy. Medium: super-cap missing for data. Low: drafting. |

## 2. Indemnification

| | |
|---|---|
| **Preferred** | Counterparty indemnifies for IP infringement, breach of law and data breach; defense controlled by the indemnitor with the indemnitee's consent needed for any settlement admitting fault. |
| **Fallback** | Mutual indemnities limited to third-party claims. |
| **Escalate if** | One-sided indemnity from our client covering first-party losses, or an indemnity outside the cap for broad categories. |
| **Severity** | High: broad first-party indemnity from our client. Medium: missing IP indemnity. Low: procedure. |

## 3. Intellectual property

| | |
|---|---|
| **Preferred** | Each party keeps its pre-existing IP; the client owns deliverables made for it, with a licence back to the vendor's tools only as needed. |
| **Fallback** | Vendor owns platform improvements; the client receives a perpetual, royalty-free licence to deliverables. |
| **Escalate if** | The vendor claims ownership of client data, or of deliverables the client paid for, or the right to train on client data. |
| **Severity** | High: client data or core deliverables. Medium: licence scope. Low: feedback clauses. |

## 4. Confidentiality and data protection

| | |
|---|---|
| **Preferred** | Mutual confidentiality for at least 3 years after termination (trade secrets indefinitely); a data processing addendum where personal data is involved; security standard stated; breach notice within 72 hours. |
| **Fallback** | Breach notice "without undue delay" with a fixed outer limit. |
| **Escalate if** | No DPA for personal data; sensitive, health or financial data without a security standard; or offshore processing not disclosed. |
| **Severity** | High: personal data without a DPA or security terms. Medium: notice timing. Low: term length. |

## 5. Term, termination and renewal

| | |
|---|---|
| **Preferred** | Termination for convenience on 30 days' notice; termination for material breach after a 30-day cure period; renewal only on written confirmation. |
| **Fallback** | Auto-renewal with at least 60 days' notice to opt out and a cap on renewal price increases. |
| **Escalate if** | Multi-year lock-in with no convenience termination and early termination fees; or auto-renewal with price uplift uncapped. |
| **Severity** | High: lock-in with fees. Medium: uncapped uplift. Low: notice mechanics. |

## 6. Payment

| | |
|---|---|
| **Preferred** | Net 30 from a correct invoice; good-faith disputes may be withheld; no suspension without written notice and a cure period. |
| **Fallback** | Late interest at a stated rate not above the state's legal maximum. |
| **Escalate if** | The vendor may suspend service without notice, or fees are subject to unilateral change. |
| **Severity** | Medium: unilateral fee change or suspension. Low: payment timing. |

## 7. Assignment and change of control

| | |
|---|---|
| **Preferred** | Neither party may assign without consent, except to a successor in a merger or sale of substantially all assets. |
| **Fallback** | Consent not to be unreasonably withheld. |
| **Escalate if** | The counterparty may terminate on the client's change of control; or the counterparty may assign to a competitor of the client. |
| **Severity** | Medium: change-of-control termination. Low: consent mechanics. |

## 8. Governing law and disputes

| | |
|---|---|
| **Preferred** | The client's home state law and courts, or arbitration seated in its home city. |
| **Fallback** | Neutral forum (for example, New York or Delaware law) with a mutual jury waiver. |
| **Escalate if** | Foreign governing law or forum, or a one-sided arbitration clause restricting only the client's remedies. |
| **Severity** | Medium: inconvenient or foreign forum. Low: neutral forum. |
`,
  },
];
