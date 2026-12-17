// Family, naturalization, asylum and removal defense: firm-standard playbooks,
// clauses and templates. Regulatory citations were checked against the eCFR text
// current as of September 2026. Anything that moves by rule, court order or agency
// policy (fees, EAD clocks, appeal periods, civics test versions) says "confirm
// current" rather than hard-coding a number.
import type { PlaybookSeed } from './playbooks.js';
import type { ClauseSeed } from './clauses.js';
import type { DocSeed } from './templates.js';

export const IMM_PLAYBOOKS: PlaybookSeed[] = [
  {
    name: 'Marriage-based green card (I-130 and I-485): firm standard',
    practice: 'Immigration',
    owner: 'Immigration practice group',
    description: 'Pre-filing review of a spousal petition with adjustment of status: eligibility to adjust, bona fide marriage evidence, prior marriages, marriage during proceedings, the 204(c) fraud bar, the affidavit of support, inadmissibility and conditional residence.',
    md: `# Marriage-based green card (I-130 and I-485): firm standard

**Practice:** Immigration (family-based, adjustment of status)
**Primary sources:** INA §§ 201(b)(2)(A)(i), 204(a)(2), 204(c), 204(g), 212(a), 213A, 216, 245(a), 245(c), 245(e); 8 CFR 204.2(a); 8 CFR 213a.2; 8 CFR 216.4; 8 CFR 245.1; USCIS Policy Manual, Volume 6, Part B and Volume 7, Part B; *Matter of Laureano*, 19 I&N Dec. 1 (BIA 1983).
**Status:** Firm-standard review positions. Confirm current forms, fees, filing locations and public charge policy before every filing.

---

## How to use this playbook

Review the package (Forms I-130, I-130A, I-485, I-864, I-693, and any I-765 and I-131) against each position. **Preferred** is the package we want to file; **Fallback** is acceptable with the stated support; **Escalate if** means the responsible attorney decides before filing. The standard is preponderance of the evidence unless a position states a higher one.

---

## 1. Eligibility to adjust in the United States

| | |
|---|---|
| **Preferred** | The beneficiary was inspected and admitted or paroled (INA 245(a)), and the petitioner is a U.S. citizen, so the beneficiary is an immediate relative and exempt from the unlawful status and unauthorized employment bars at INA 245(c)(2), (7) and (8) (Policy Manual, Vol. 7, Part B). |
| **Fallback** | Beneficiary of an LPR petitioner who has maintained lawful status throughout, or who qualifies under INA 245(k) or 245(i), with the evidence in the file. |
| **Escalate if** | Entry without inspection with no 245(i) basis; entry on a K-1 visa to marry a different person; J-1 two-year home residence requirement; crewman entry; Visa Waiver Program entry with a pending removal order; or any facts suggesting consular processing (with its unlawful presence departure bars) is the only route. |
| **Severity** | High: no lawful basis to adjust. Medium: status history documented only in part. Low: routine proof of admission (I-94) missing but obtainable. |

## 2. Bona fide marriage evidence

| | |
|---|---|
| **Preferred** | Several independent categories of evidence that the couple intended to establish a life together when they married (*Laureano*): joint lease or deed, commingled finances, joint tax returns, shared insurance, children born to the marriage, and photographs over time, supported by third-party affidavits. 8 CFR 216.4(a)(5) lists the same categories for removal of conditions. |
| **Fallback** | A recent marriage with limited joint documents, supplemented by detailed declarations from both spouses and third parties and a plan to add documents before the interview. |
| **Escalate if** | Separate residences; large age or language gaps without explanation; the marriage followed a denial, a removal order or loss of status; a prior spousal petition by either party; or inconsistent answers between the spouses. |
| **Severity** | High: no joint documents at all. Medium: one category only. Low: good record with minor gaps. |

## 3. Prior marriages and the petitioner's own history

| | |
|---|---|
| **Preferred** | Proof of legal termination of all prior marriages of both spouses (8 CFR 204.2(a)(2)) and a petitioner who did not obtain residence through a prior marriage. |
| **Fallback** | A petitioner who gained residence through a prior marriage more than five years ago, or who can show by clear and convincing evidence that the prior marriage was bona fide (INA 204(a)(2); 8 CFR 204.2(a)(1)(i)). |
| **Escalate if** | A divorce decree is missing, foreign, or post-dates the current marriage (a bigamous marriage is void); or the petitioner obtained residence through a prior marriage within the last five years. |
| **Severity** | High: prior marriage not legally ended before this one. Medium: foreign decree needing review. Low: certified copy still to be ordered. |

## 4. Marriage during removal proceedings

| | |
|---|---|
| **Preferred** | The marriage took place before any removal proceedings began, or after they ended. |
| **Fallback** | Marriage during proceedings with a request for the bona fide marriage exemption, supported by clear and convincing evidence (INA 245(e)(3); 8 CFR 204.2(a)(1)(iii)). |
| **Escalate if** | The beneficiary is or was in proceedings at the time of the marriage, or has a final order; coordinate with removal counsel on jurisdiction (the immigration court, not USCIS, may have jurisdiction over adjustment). |
| **Severity** | High: marriage during proceedings with no exemption request. Medium: exemption requested on a thin record. Low: proceedings ended before the marriage, documented. |

## 5. Marriage fraud bar (INA 204(c))

| | |
|---|---|
| **Preferred** | No prior petition for the beneficiary and no fact suggesting an earlier sham marriage. |
| **Fallback** | A prior petition that was withdrawn or denied on grounds unrelated to fraud, explained with evidence. |
| **Escalate if** | Any prior finding, or substantial and probative evidence, that the beneficiary attempted or conspired to enter a marriage to evade the immigration laws. The bar is permanent and applies whether or not a benefit was obtained (8 CFR 204.2(a)(1)(ii)). |
| **Severity** | High: any 204(c) indicator. Medium: prior petition history not yet obtained (request FOIA). Low: none. |

## 6. Affidavit of support (Form I-864)

| | |
|---|---|
| **Preferred** | The petitioner's income is at least 125 percent of the Federal poverty line for the household size (8 CFR 213a.2), shown by the most recent tax return and current employment evidence. |
| **Fallback** | Assets meeting the regulatory multiple, a household member's Form I-864A, or a qualifying joint sponsor. |
| **Escalate if** | The petitioner has no income and no assets; a joint sponsor is not a U.S. citizen, national or LPR, or is not domiciled in the United States; or the client does not understand the obligation. Tell both spouses that the obligation is enforceable, survives divorce, and ends only on the events in 8 CFR 213a.2 (for example naturalization, 40 qualifying quarters, death or departure with loss of residence). |
| **Severity** | High: sponsor below the threshold with no joint sponsor. Medium: self-employed sponsor with weak proof. Low: missing a tax transcript. |

## 7. Inadmissibility screening

| | |
|---|---|
| **Preferred** | Screened for every ground in INA 212(a): criminal history (certified dispositions), prior misrepresentation (212(a)(6)(C)(i)), prior removals and unlawful presence (212(a)(9)), health (Form I-693) and public charge. None applies. |
| **Fallback** | A ground applies but a waiver is available and the qualifying relative and hardship evidence is in hand (for example Form I-601). |
| **Escalate if** | Any arrest anywhere; a false claim to U.S. citizenship (no waiver); multiple entries without inspection after unlawful presence (212(a)(9)(C)); or a prior removal order. |
| **Severity** | High: unwaivable ground. Medium: waiver needed. Low: documents only. |

## 8. Conditional residence and Form I-751

| | |
|---|---|
| **Preferred** | Tell the client in writing that if the marriage is less than two years old on the day residence is granted, residence is conditional (INA 216), and calendar the Form I-751 window: the 90 days immediately before the second anniversary of residence (8 CFR 216.4(a)(1)). |
| **Fallback** | If the marriage has ended or the spouse will not sign, a waiver petition based on a good-faith marriage, extreme hardship or battery, which is not tied to the 90-day window. |
| **Escalate if** | The window is missed: residence terminates automatically and removal proceedings may start (8 CFR 216.4(a)(6)); a late petition needs a written explanation of good cause. |
| **Severity** | High: window missed. Medium: window approaching with evidence thin. Low: calendared. |
`,
  },
  {
    name: 'Naturalization (N-400) eligibility review: firm standard',
    practice: 'Immigration',
    owner: 'Immigration practice group',
    description: 'Pre-filing naturalization review: residence, physical presence, early filing, trips abroad, good moral character, criminal and immigration history risks, marriage-based three-year route, English and civics.',
    md: `# Naturalization (N-400) eligibility review: firm standard

**Practice:** Immigration (naturalization)
**Primary sources:** INA §§ 101(f), 312, 316, 319(a), 334; 8 CFR 316.2, 316.5, 316.10, 319.1, 334.2; USCIS Policy Manual, Volume 12.
**Status:** Firm-standard review positions. Confirm the current form edition, fee and civics test version before filing.

---

## How to use this playbook

Build a residence and travel timeline, then review against each position. The applicant bears the burden of proving every element. A naturalization application puts the applicant's whole immigration history in front of USCIS: a filing can expose a client to removal, so position 6 is reviewed first.

---

## 1. Lawful permanent residence

| | |
|---|---|
| **Preferred** | The client was lawfully admitted for permanent residence (8 CFR 316.2(a)(2)) through a process with no defect: the right category, no misrepresentation, no ineligibility at the time. |
| **Fallback** | A residence grant with a curable issue identified and explained. |
| **Escalate if** | Residence was obtained through a marriage later questioned, while an undisclosed ground of inadmissibility applied, or through a petition later revoked. USCIS can find the client was never "lawfully" admitted. |
| **Severity** | High: residence may not have been lawfully obtained. Medium: file history incomplete (request FOIA). Low: none. |

## 2. Continuous residence

| | |
|---|---|
| **Preferred** | Five years of continuous residence after admission (8 CFR 316.2(a)(3)), or three years for a spouse living in marital union with a U.S. citizen spouse of three years (INA 319(a); 8 CFR 319.1), with no trip abroad of six months or more. |
| **Fallback** | A trip of six months to one year, with evidence rebutting the presumption that continuity was broken: kept U.S. employment, home, family and tax filings as a resident (8 CFR 316.5(c)(1)(i)). |
| **Escalate if** | Any absence of one year or more (continuity is broken unless an approved Form N-470 applies); filing nonresident tax returns; or long periods abroad on reentry permits. |
| **Severity** | High: absence of one year or more. Medium: six to twelve month absence. Low: short trips only. |

## 3. Physical presence and state residence

| | |
|---|---|
| **Preferred** | Physically present for at least 30 months of the five years before filing (8 CFR 316.2(a)(4)), or half of the three-year period for the marriage route, and three months of residence in the state or USCIS district before filing (8 CFR 316.2(a)(5)). |
| **Fallback** | Counts that clear the minimum narrowly, checked against CBP travel history as well as the client's list. |
| **Escalate if** | The client's travel list and CBP records do not match. |
| **Severity** | High: short of the minimum. Medium: within a few days of it. Low: comfortably clear. |

## 4. Early filing window

| | |
|---|---|
| **Preferred** | Filed no earlier than 90 days before the client completes the residence period (8 CFR 334.2(b)). Compute the date from the residence date on the green card. |
| **Fallback** | None. A premature application is denied. |
| **Escalate if** | The client wants to file earlier for travel or voting reasons. |
| **Severity** | High: premature. Low: date confirmed. |

## 5. Good moral character

| | |
|---|---|
| **Preferred** | No statutory bar under INA 101(f) or 8 CFR 316.10(b) during the statutory period and through the oath, and no conduct that falls under the unlawful-acts catch-all (8 CFR 316.10(b)(3)(iii)). Taxes filed and paid; child support current; selective service registered if required. |
| **Fallback** | Minor issues with documentation of rehabilitation, payment plans, or a status information letter for selective service, and a decision to wait if the issue falls inside the period. |
| **Escalate if** | Any arrest, citation, probation, DUI, or unpaid taxes; false claim to citizenship or unlawful voting; or any false statement to obtain a benefit. False testimony under oath is itself a bar (INA 101(f)(6)). |
| **Severity** | High: statutory bar. Medium: discretionary concern. Low: resolved and documented. |

## 6. Removal risk review

| | |
|---|---|
| **Preferred** | The client is not removable: no conviction that makes the client deportable under INA 237, no abandonment of residence, no issue with how residence was obtained. |
| **Fallback** | The client understands a disclosed risk in writing and chooses to file. |
| **Escalate if** | Any criminal conviction (including expunged or sealed), any immigration fraud indicator, or long absences. The firm does not file without partner sign-off. |
| **Severity** | High: any deportability ground. Medium: facts not yet verified with certified records. Low: none. |

## 7. English and civics

| | |
|---|---|
| **Preferred** | The client is ready for the English and civics tests (INA 312) on the civics test version that applies on the filing date (confirm current). |
| **Fallback** | An age and residence exemption, or a medical disability exception on Form N-648 completed by a qualified medical professional. |
| **Escalate if** | The client cannot meet either requirement and no exception applies. |
| **Severity** | Medium: not ready. Low: ready. |
`,
  },
  {
    name: 'Asylum application (I-589): firm standard',
    practice: 'Immigration',
    owner: 'Immigration practice group',
    description: 'Review of an affirmative or defensive asylum claim: one-year deadline and exceptions, protected ground and nexus, persecution and well-founded fear, bars, credibility and corroboration, withholding and CAT, and the frivolous application warning.',
    md: `# Asylum application (I-589): firm standard

**Practice:** Immigration (humanitarian)
**Primary sources:** INA §§ 101(a)(42), 208, 241(b)(3); 8 CFR 208.4, 208.13, 208.16 to 208.18 (and the parallel 8 CFR part 1208 in immigration court); *INS v. Cardoza-Fonseca*, 480 U.S. 421 (1987); *Matter of Mogharrabi*, 19 I&N Dec. 439 (BIA 1987).
**Status:** Firm-standard review positions. Asylum procedure (EAD clocks, bars added by regulation, filing locations) changes often by rule and court order: confirm current rules before every filing.

---

## How to use this playbook

Review the draft Form I-589, declaration and evidence against each position. Treat the declaration as the claim: it must be detailed, chronological and consistent with every other statement the client has made (border interview, credible fear notes, prior applications).

---

## 1. One-year filing deadline

| | |
|---|---|
| **Preferred** | Filed within one year of the client's last arrival, shown by clear and convincing evidence (8 CFR 208.4(a)(2)). |
| **Fallback** | Filed late with an exception: changed circumstances materially affecting eligibility (8 CFR 208.4(a)(4)) or extraordinary circumstances directly related to the delay (8 CFR 208.4(a)(5)), and filed within a reasonable period after them. |
| **Escalate if** | The deadline has passed with no exception. Advise on withholding of removal and CAT protection, which have no one-year deadline but a higher standard and fewer benefits. |
| **Severity** | High: late with no exception. Medium: exception depends on facts to be documented. Low: timely, proof in hand. |

## 2. Protected ground and nexus

| | |
|---|---|
| **Preferred** | Harm on account of race, religion, nationality, membership in a particular social group or political opinion (INA 101(a)(42)), with that ground as at least one central reason (INA 208(b)(1)(B)(i)). For a particular social group, define it precisely and support immutability, particularity and social distinction with country evidence. |
| **Fallback** | A mixed-motive claim with evidence that the protected ground was more than incidental. |
| **Escalate if** | The harm appears to be general crime, personal disputes or extortion without a protected ground; or the claim relies on a particular social group definition that is circular or has been rejected. Check the current precedent in the circuit where the case sits. |
| **Severity** | High: no identifiable ground. Medium: social group formulation contested. Low: political opinion or religion clearly shown. |

## 3. Persecution and well-founded fear

| | |
|---|---|
| **Preferred** | Past persecution by the government or by actors the government is unable or unwilling to control, which raises a presumption of future fear (8 CFR 208.13(b)(1)); or a well-founded fear shown as a reasonable possibility of persecution (*Cardoza-Fonseca*; *Mogharrabi*). |
| **Fallback** | Future fear only, supported by the treatment of similarly situated people and current country conditions evidence. |
| **Escalate if** | Safe internal relocation appears reasonable, or conditions have fundamentally changed; either can rebut the presumption. |
| **Severity** | High: harm does not rise to persecution and no future fear evidence. Medium: relocation issue. Low: strong record. |

## 4. Mandatory bars

| | |
|---|---|
| **Preferred** | No bar under INA 208(b)(2): not a persecutor of others, no particularly serious crime, no serious nonpolitical crime abroad, not a danger to security, not firmly resettled in another country, and no terrorism-related ground. |
| **Fallback** | A potential bar analysed with an exception or a factual basis for why it does not apply. |
| **Escalate if** | Any military, police, militia or armed group service; any payment to an armed group (material support); any conviction; any status offered in a third country. Check for any bar added by rule or proclamation since the last filing. |
| **Severity** | High: a bar appears to apply. Medium: facts unclear. Low: none. |

## 5. Credibility and corroboration

| | |
|---|---|
| **Preferred** | A detailed declaration consistent with every prior statement, corroborated by documents, witness statements, medical or psychological evaluations and country reports; certified translations for every foreign-language document (8 CFR 103.2(b)(3) for USCIS filings). |
| **Fallback** | An explanation, in the declaration, of why reasonably available corroboration cannot be obtained. |
| **Escalate if** | Differences between the declaration and border or credible fear records, prior visa applications, or social media. The trier of fact weighs the totality of the circumstances (INA 208(b)(1)(B)(iii)). |
| **Severity** | High: material inconsistency. Medium: corroboration gaps. Low: consistent and corroborated. |

## 6. Frivolous application warning and signature

| | |
|---|---|
| **Preferred** | The client has been told, in a language the client understands, that knowingly filing a frivolous application brings a permanent bar to immigration benefits (INA 208(d)(6)), and the preparer section is completed. |
| **Fallback** | None. |
| **Escalate if** | The client wants to add facts that are not true, or a prior preparer filed an application the client did not review. |
| **Severity** | High: any doubt about the truth of the application. |

## 7. Withholding of removal and CAT

| | |
|---|---|
| **Preferred** | Every I-589 also requests withholding of removal (INA 241(b)(3), more likely than not) and protection under the Convention Against Torture (8 CFR 208.16 to 208.18), with evidence on each. |
| **Fallback** | None. The same form covers all three. |
| **Escalate if** | The client is barred from asylum; the alternate claims become the case. |
| **Severity** | Medium: alternate claims not developed. |

## 8. Employment authorization

| | |
|---|---|
| **Preferred** | Calendar the earliest date the client can file Form I-765 under the asylum clock rules that apply on the filing date (8 CFR 208.7; confirm current rules and any court order affecting them), and tell the client that delays the client causes stop the clock. |
| **Fallback** | Other work authorization the client already holds. |
| **Escalate if** | Adjournments or rescheduled interviews requested by the client. |
| **Severity** | Low. |
`,
  },
  {
    name: 'Removal defense and cancellation of removal: firm standard',
    practice: 'Immigration',
    owner: 'Immigration practice group',
    description: 'Removal defense review: charging document and stop-time rule, LPR and non-LPR cancellation, hardship evidence, motion and appeal deadlines, and ineffective assistance claims.',
    md: `# Removal defense and cancellation of removal: firm standard

**Practice:** Immigration (removal defense, EOIR)
**Primary sources:** INA §§ 239(a), 240, 240A; 8 CFR 1003.23, 1003.38, 1240.20; *Pereira v. Sessions*, 585 U.S. 198 (2018); *Niz-Chavez v. Garland*, 593 U.S. 155 (2021); *Matter of Monreal-Aguinaga*, 23 I&N Dec. 56 (BIA 2001); *Matter of Recinas*, 23 I&N Dec. 467 (BIA 2002); *Matter of Lozada*, 19 I&N Dec. 637 (BIA 1988).
**Status:** Firm-standard review positions. EOIR procedure has changed by rule in recent years: confirm the current appeal and motion periods in 8 CFR 1003.38 and 1003.23 on the day of the decision.

---

## How to use this playbook

Start every new removal matter with positions 1 and 6 (charging document and deadlines), then assess relief. Get the client's full record: the A-file (FOIA), EOIR record of proceedings, certified criminal dispositions and all prior applications.

---

## 1. Notice to Appear and the stop-time rule

| | |
|---|---|
| **Preferred** | Review the Notice to Appear for the time and place of the hearing. A notice that omits them does not stop the clock for cancellation (*Pereira*), and the government cannot cure that with a later hearing notice: the information must be in a single document (*Niz-Chavez*). Compute continuous presence or residence to the date of a compliant notice, or to the date of any offense that stops time under INA 240A(d)(1). |
| **Fallback** | Preserve the argument where circuit law on remedies (termination, motion to reopen) is unsettled. |
| **Escalate if** | The client is close to the 7 or 10 year mark, or a notice was never received (possible in absentia rescission). |
| **Severity** | High: stop-time question decides eligibility. Medium: preserved issue. Low: none. |

## 2. Cancellation for lawful permanent residents (INA 240A(a))

| | |
|---|---|
| **Preferred** | The client has been an LPR for at least five years, has resided continuously for seven years after admission in any status, and has no aggravated felony conviction. |
| **Fallback** | Eligibility turns on a stop-time date or on whether a conviction is an aggravated felony; brief the categorical approach analysis. |
| **Escalate if** | Any conviction that may be an aggravated felony, or a prior grant of cancellation or suspension. |
| **Severity** | High: statutory ineligibility. Medium: contested conviction analysis. Low: clear eligibility; the case turns on discretion. |

## 3. Cancellation for non-permanent residents (INA 240A(b)(1))

| | |
|---|---|
| **Preferred** | Ten years of continuous physical presence before a compliant NTA, good moral character during that period, no disqualifying conviction under INA 212(a)(2), 237(a)(2) or 237(a)(3), and exceptional and extremely unusual hardship to a U.S. citizen or LPR spouse, parent or child. |
| **Fallback** | A break in presence argument: a single departure over 90 days or aggregate departures over 180 days break presence (INA 240A(d)(2)); document each trip. |
| **Escalate if** | Any conviction, any departure under a removal or voluntary departure order, or no qualifying relative. Grants are subject to an annual numerical cap (INA 240A(e)); tell the client a grant may be reserved until a number is available. |
| **Severity** | High: no qualifying relative or a disqualifying conviction. Medium: presence gaps. Low: eligible; hardship to be proven. |

## 4. Hardship evidence

| | |
|---|---|
| **Preferred** | Hardship substantially beyond what would ordinarily be expected from a family member's removal (*Monreal*), shown cumulatively (*Recinas*): serious medical or educational needs of the qualifying relative with expert and school records, the family's financial dependence, lack of support in the country of return, and country conditions. |
| **Fallback** | Ordinary family hardship strengthened by expert evaluations and a clear account of the qualifying relative's specific circumstances. |
| **Escalate if** | The only hardship is economic or the ordinary hardship of separation. |
| **Severity** | High: no evidence beyond ordinary hardship. Medium: evidence to be gathered. Low: documented. |

## 5. Other relief and voluntary departure

| | |
|---|---|
| **Preferred** | Screen every client for asylum, withholding and CAT, adjustment through a family member, special immigrant juvenile status, U or T visas, VAWA and prosecutorial discretion, and plead all relief the facts support. |
| **Fallback** | Voluntary departure under INA 240B with the bond and departure deadline explained in writing; failure to depart brings penalties and bars. |
| **Escalate if** | The client wants to accept voluntary departure while other relief might be available. |
| **Severity** | Medium: relief not screened. |

## 6. Motions and appeals

| | |
|---|---|
| **Preferred** | Calendar the appeal deadline on the day of the decision. As of the September 2026 eCFR text, 8 CFR 1003.38(b) sets 10 calendar days for most Notices of Appeal (Form EOIR-26), and 30 days where the judge adjudicated an asylum application and did not deny it under INA 208(a)(2)(A) to (C); confirm the current rule, because this period has changed. Motions to reopen before the immigration court are generally due within 90 days of a final order and motions to reconsider within 30 days, one of each (8 CFR 1003.23(b)(1)). |
| **Fallback** | A motion outside the limits based on an exception: rescission of an in absentia order for lack of notice, changed country conditions for asylum, or equitable tolling. |
| **Escalate if** | Any deadline within five business days, a departure from the United States (which withdraws a pending motion under 8 CFR 1003.23(b)(1)), or a new client with a final order. |
| **Severity** | High: deadline within five days or missed. Medium: exception-based motion. Low: calendared. |

## 7. Ineffective assistance of prior counsel

| | |
|---|---|
| **Preferred** | A motion based on ineffective assistance meets *Lozada*: the client's affidavit setting out the agreement with prior counsel, notice to prior counsel with a chance to respond, and a statement whether a complaint was filed with the disciplinary authority and, if not, why. Show prejudice. |
| **Fallback** | Substantial compliance where the ineffectiveness is plain on the record (check circuit law). |
| **Escalate if** | Prior counsel was a notario or non-attorney; consider fraud reporting and equitable tolling arguments. |
| **Severity** | Medium. |
`,
  },
];

export const IMM_CLAUSES: ClauseSeed[] = [
  {
    key: 'imm-i864-sponsor-acknowledgment',
    title: 'Affidavit of support: sponsor acknowledgment',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Sponsor confirms that the Firm has explained that by signing Form I-864 the Sponsor makes a contract with the U.S. government to maintain the sponsored immigrant at an income of at least 125 percent of the Federal poverty line for the Sponsor's household size, that the sponsored immigrant and certain government agencies may enforce the contract, that the obligation continues after a divorce, and that it ends only on an event stated in the regulations, such as the sponsored immigrant becoming a U.S. citizen or being credited with 40 qualifying quarters of work. The Firm represents [the Petitioner / the Beneficiary] and does not advise the Sponsor on the Sponsor's personal financial or tax position.`,
    guidance: `The threshold and termination events are in 8 CFR 213a.2 and INA 213A. Obtain this acknowledgment from every sponsor, joint sponsor and household member signing Form I-864A. Where the firm does not represent a joint sponsor, say so and recommend independent advice.`,
    tags: ['I-864', 'affidavit of support', 'family-based', 'engagement'],
    source: '8 CFR 213a.2; INA 213A',
  },
  {
    key: 'imm-translation-certification',
    title: 'Translator certification (USCIS filings)',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `I, [translator name], certify that I am competent to translate from [language] into English, and that the attached English translation of [document title], dated [date of original], is complete and accurate to the best of my knowledge and ability.

Signature: ______________________
Name: [translator name]
Address: [address]
Date: [date]`,
    guidance: `8 CFR 103.2(b)(3) requires a full English translation of any foreign-language document, certified by the translator as complete and accurate and as competent to translate. A summary translation does not meet the rule. Translate stamps, seals and handwritten notes. For immigration court filings, follow the EOIR Practice Manual.`,
    tags: ['translation', 'evidence', 'USCIS'],
    source: '8 CFR 103.2(b)(3)',
  },
  {
    key: 'imm-naturalization-disclosure',
    title: 'Naturalization: duty to disclose history',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Client will tell the Firm about every arrest, citation, detention, charge and conviction anywhere in the world, including matters that were dismissed, expunged, sealed or handled as juvenile or traffic matters, and about every trip outside the United States, every prior immigration application, and all tax filings since becoming a permanent resident. The Client understands that answers on Form N-400 are given under penalty of perjury, that false testimony to obtain naturalization is a bar to good moral character, and that some history can make a permanent resident removable. The Firm will not file the application until it has reviewed certified records of any criminal matter.`,
    guidance: `Supports the removal risk screen in the naturalization playbook. False testimony: INA 101(f)(6). Statutory and discretionary bars: 8 CFR 316.10. Expunged convictions generally remain convictions for immigration purposes; review with a crimmigration specialist before filing.`,
    tags: ['N-400', 'naturalization', 'criminal history', 'engagement'],
    source: 'INA 101(f)(6); 8 CFR 316.10',
  },
  {
    key: 'imm-asylum-deadline-acknowledgment',
    title: 'Asylum: one-year deadline and truthfulness acknowledgment',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Client has told the Firm that the Client last arrived in the United States on [date]. The Firm has explained that an asylum application must generally be filed within one year of the last arrival unless an exception applies, that the Firm will prepare the application to be filed by [target filing date], and that the Client must give the Firm the information and documents it requests by [date]. The Firm has also explained, in [language], that knowingly filing a frivolous asylum application results in a permanent bar to immigration benefits, and the Client confirms that everything the Client has told the Firm is true.`,
    guidance: `One-year rule and exceptions: 8 CFR 208.4(a)(2), (4) and (5). Frivolous application warning: INA 208(d)(6). Record the arrival date evidence (I-94, passport stamps, affidavits) in the file; the client must prove timely filing by clear and convincing evidence.`,
    tags: ['asylum', 'I-589', 'deadline', 'engagement'],
    source: '8 CFR 208.4; INA 208(d)(6)',
  },
];

export const IMM_TEMPLATES: DocSeed[] = [
  {
    key: 'i130-marriage-cover-letter',
    title: 'I-130 and I-485 concurrent filing cover letter (spouse of U.S. citizen)',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Cover letter for a concurrently filed spousal petition and adjustment application, with an indexed list of forms and evidence.',
    tags: ['I-130', 'I-485', 'marriage', 'cover letter'],
    text: `[FIRM LETTERHEAD]

[Date]

U.S. Citizenship and Immigration Services
[Lockbox address for this filing, confirmed on uscis.gov on (date)]

Re: Concurrent filing of Form I-130 and Form I-485
Petitioner: [U.S. citizen spouse name]
Beneficiary: [Beneficiary name], A-number [if any]
Date of marriage: [date]

Dear Officer:

We submit the enclosed Form I-130, Petition for Alien Relative, filed by [Petitioner], a U.S. citizen, for [Beneficiary], [his/her/their] spouse, with the Beneficiary's concurrent Form I-485. The Beneficiary was inspected and admitted on [date] at [port] and is an immediate relative under INA 201(b)(2)(A)(i), eligible to adjust under INA 245(a).

Enclosed, in this order:

Tab A: Form G-28 for each client
Tab B: Form I-130 and Form I-130A, with filing fee
Tab C: Evidence of the Petitioner's U.S. citizenship: [passport / naturalization certificate / birth certificate]
Tab D: Marriage certificate issued by civil authorities
Tab E: Proof of legal termination of all prior marriages of both spouses: [list, or "none"]
Tab F: Evidence of a bona fide marriage: [joint lease or deed; joint bank statements; joint tax returns; insurance; photographs over time; affidavits]
Tab G: Form I-485 with filing fee
Tab H: Evidence of admission: Form I-94 and passport biographic and visa pages
Tab I: Form I-864 with the Petitioner's most recent federal tax return and employment letter [and joint sponsor documents]
Tab J: Form I-693 [enclosed in the civil surgeon's sealed envelope / to follow as instructed]
Tab K: Birth certificate of the Beneficiary with certified translation
Tab L: Two passport-style photographs of each spouse
Tab M: [Form I-765 and Form I-131, if filed]

Please direct all correspondence to the undersigned.

Respectfully submitted,

[Attorney name]
[Firm], counsel for Petitioner and Beneficiary
`,
  },
  {
    key: 'bona-fide-marriage-checklist',
    title: 'Bona fide marriage evidence checklist',
    kind: 'checklist',
    practice: 'Immigration',
    summary: 'Evidence to collect for a spousal petition, a marriage-based adjustment interview or Form I-751, organised by the categories USCIS looks for.',
    tags: ['marriage', 'I-130', 'I-751', 'evidence', 'checklist'],
    text: `BONA FIDE MARRIAGE EVIDENCE CHECKLIST

Aim for several categories, each covering the whole period of the marriage. Categories follow 8 CFR 216.4(a)(5).

Shared residence
[ ] Joint lease, or deed or mortgage in both names
[ ] Utility, internet or phone bills at the same address in both names
[ ] Mail, driver's licenses and IDs showing the same address
[ ] Renter's or homeowner's insurance naming both

Commingled finances
[ ] Joint bank account statements showing use by both (not only opening deposits)
[ ] Joint credit cards, loans or car titles
[ ] Joint federal tax returns (married filing jointly) or an explanation
[ ] Each spouse named as beneficiary on life insurance, retirement accounts or employer benefits

Family and children
[ ] Birth certificates of children born to the marriage
[ ] Proof of pregnancy, adoption or fertility treatment, if applicable

Life together over time
[ ] Photographs across different dates, places and events, with family and friends (label date and place)
[ ] Travel records together
[ ] Correspondence and messages from the relationship before and after marriage

Third-party affidavits
[ ] Two or more sworn affidavits from people who know the couple, stating how they know them and specific facts

Prior history (both spouses)
[ ] Divorce decrees or death certificates ending every prior marriage
[ ] Any prior immigration petitions filed by or for either spouse (FOIA if unsure)

Red flags to raise with the attorney
[ ] Separate addresses
[ ] Marriage after a denial, loss of status or removal order
[ ] Marriage while in removal proceedings (bona fide marriage exemption needed)
[ ] Any prior spousal petition for the beneficiary
`,
  },
  {
    key: 'n400-eligibility-checklist',
    title: 'Naturalization (N-400) eligibility and document checklist',
    kind: 'checklist',
    practice: 'Immigration',
    summary: 'Timeline and document checklist for a naturalization application, including early filing date, travel and good moral character review.',
    tags: ['N-400', 'naturalization', 'checklist'],
    text: `NATURALIZATION (N-400) ELIGIBILITY AND DOCUMENT CHECKLIST

Timeline
[ ] Residence date on the green card: [date]
[ ] Route: [5 years / 3 years married to and living with a U.S. citizen spouse who has been a citizen for 3 years]
[ ] Earliest filing date (90 days before completing the period, 8 CFR 334.2(b)): [date]
[ ] Three months' residence in the current state or USCIS district before filing: [yes/no]

Travel (compare the client's list with CBP travel history)
[ ] Every trip outside the U.S. since residence, with dates
[ ] Days abroad total; physical presence at least half the period: [count]
[ ] Any trip of 6 months to 1 year (rebuttal evidence needed)
[ ] Any trip of 1 year or more (continuity broken unless N-470 approved)

Good moral character
[ ] Every arrest, citation, charge and conviction anywhere, with certified dispositions
[ ] Federal and state tax returns or IRS transcripts for the statutory period; payment plans for any balance
[ ] Child support orders and proof of payment
[ ] Selective service registration (men who lived in the U.S. between 18 and 26)
[ ] Any claim to U.S. citizenship or voting
[ ] Any false statement on a prior immigration application

Removal risk (partner sign-off if any box is ticked)
[ ] Any conviction, including expunged or sealed
[ ] Residence obtained through a marriage or petition that could be questioned
[ ] Long absences or nonresident tax filings

Documents
[ ] Green card (front and back)
[ ] Marriage certificate and spouse's citizenship evidence (3-year route)
[ ] Divorce decrees for prior marriages
[ ] Form N-648 if requesting a disability exception
[ ] Current form edition and fee confirmed on uscis.gov on [date]

English and civics
[ ] Civics test version that applies on the filing date: [confirm]
[ ] Age and residence exemption, if any: [ ]
`,
  },
  {
    key: 'asylum-declaration-outline',
    title: 'Asylum declaration outline',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Structure for the applicant declaration supporting Form I-589: background, each incident of harm, the protected ground, why protection is not available, and fear of return.',
    tags: ['asylum', 'I-589', 'declaration'],
    text: `DECLARATION OF [APPLICANT NAME] IN SUPPORT OF APPLICATION FOR ASYLUM, WITHHOLDING OF REMOVAL AND PROTECTION UNDER THE CONVENTION AGAINST TORTURE

I, [name], declare:

1. Introduction
I am [age], a citizen of [country]. I was born on [date] in [place]. I arrived in the United States on [date] at [place]. [State language of the declaration and interpreter, if any.]

2. Background
[Family, education, work, community, religion, political or social activities. Describe the characteristic or belief the persecutors targeted.]

3. Harm I suffered
[One section per incident, in date order. For each: date, place, who did it and how you know, what they said, what they did, injuries, medical treatment, witnesses. Quote the words the persecutors used about why they targeted you.]

4. Why they targeted me
[Explain how you know the harm was because of your (race / religion / nationality / political opinion / membership in [defined group]). Link to the words and actions in section 3.]

5. Seeking protection at home
[Did you report to police or authorities? What happened? If not, why not (for example the police were involved or had ignored others).]

6. Could I live safely elsewhere in [country]?
[Explain why relocating would not be safe or reasonable.]

7. Leaving and arriving
[How you left, the route, time spent in other countries and whether any offered you status.]

8. Filing within one year
[Date of last arrival and filing. If more than one year, explain the changed or extraordinary circumstances and why you filed when you did.]

9. What I fear if returned
[Who, what and why now. Recent events affecting you or people like you.]

10. Documents
[List corroborating documents and explain any that cannot reasonably be obtained.]

I declare under penalty of perjury under the laws of the United States that the foregoing is true and correct.

Executed on [date] at [city, state].

______________________
[Name]

[Interpreter certification if the declaration was read back in another language.]
`,
  },
  {
    key: 'translation-certificate',
    title: 'Certificate of translation',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Translator certification meeting 8 CFR 103.2(b)(3) for USCIS filings.',
    tags: ['translation', 'certificate', 'evidence'],
    text: `CERTIFICATE OF TRANSLATION

I, [translator full name], certify that I am competent to translate from [source language] into English, and that the attached English translation of the document titled [document title], issued on [date] by [issuing authority], is a complete and accurate translation of the original.

Signature: ______________________
Printed name: [name]
Address: [street, city, state, ZIP]
Telephone or email: [contact]
Date: [date]

Notes for the preparer (delete before filing):
- 8 CFR 103.2(b)(3): a full translation is required; summaries do not qualify.
- Attach the translation directly behind a copy of the original.
- Translate every stamp, seal, marginal note and handwritten entry, and mark illegible text as [illegible].
`,
  },
  {
    key: 'i751-cover-letter',
    title: 'I-751 joint petition cover letter (remove conditions on residence)',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Cover letter for a joint Form I-751 filed in the 90-day window before the second anniversary of conditional residence.',
    tags: ['I-751', 'conditional residence', 'cover letter'],
    text: `[FIRM LETTERHEAD]

[Date]

U.S. Citizenship and Immigration Services
[Filing address for Form I-751, confirmed on uscis.gov on (date)]

Re: Form I-751, Petition to Remove Conditions on Residence (joint petition)
Conditional resident: [name], A-number [A-number]
Petitioning spouse: [name]
Conditional residence granted: [date]; second anniversary: [date]
Filing window (8 CFR 216.4(a)(1)): [date] to [date]

Dear Officer:

We submit the enclosed joint Form I-751 on behalf of [conditional resident] and [spouse], filed within the 90 days immediately before the second anniversary of conditional residence. The marriage was entered into in good faith and continues. [Include children who received conditional residence through the same marriage, or state that each files separately.]

Enclosed, in this order:

Tab A: Form G-28 for each client
Tab B: Form I-751 with filing fee [and biometrics fee, if required]
Tab C: Copy of both sides of each conditional resident's green card
Tab D: Evidence the marriage was not entered into to evade the immigration laws (8 CFR 216.4(a)(5)):
  1. Joint ownership of property or joint lease: [ ]
  2. Commingled finances: [ ]
  3. Birth certificates of children born to the marriage: [ ]
  4. Affidavits of [number] third parties with knowledge of the marriage
  5. Other: [photographs, travel, insurance]
Tab E: [Certified dispositions of any arrest since residence was granted]

Please direct all correspondence to the undersigned.

Respectfully submitted,

[Attorney name]
[Firm], counsel for the Petitioners
`,
  },
];
