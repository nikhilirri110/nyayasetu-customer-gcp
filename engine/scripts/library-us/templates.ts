// Firm templates and checklists (authored). Placeholders are in [brackets] so
// "Draft from this" can fill them from a matter.

export type DocSeed = { key: string; title: string; kind: 'template' | 'checklist' | 'guidance' | 'precedent' | 'form'; practice: string; summary: string; tags: string[]; text: string };

export const TEMPLATES: DocSeed[] = [
  {
    key: 'h1b-support-letter',
    title: 'H-1B employer support letter',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Petitioner support letter for an H-1B specialty occupation petition: the employer, the position and its duties, why the role requires a specific degree, and the beneficiary\'s qualifications.',
    tags: ['H-1B', 'I-129', 'support letter'],
    text: `[COMPANY LETTERHEAD]

[Date]

U.S. Citizenship and Immigration Services
[Service Center address]

Re: Form I-129 Petition for a Nonimmigrant Worker (H-1B)
Petitioner: [Company legal name]
Beneficiary: [Beneficiary full name]
Position: [Job title] (SOC [code], wage level [I to IV])

Dear Officer:

[Company legal name] ("the Company") respectfully submits this petition to employ [Beneficiary full name] in H-1B status as a [Job title] from [start date] to [end date].

1. The Company
[Describe the business, year founded, number of U.S. employees, annual revenue, and the work location(s) covered by the certified Labor Condition Application.]

2. The position
The [Job title] reports to [supervisor title] and will perform the following duties (approximate percentage of time):
- [Duty] ([ ]%)
- [Duty] ([ ]%)
- [Duty] ([ ]%)

3. Why the position is a specialty occupation
The duties require the theoretical and practical application of a body of highly specialized knowledge in [field], and the Company normally requires at least a bachelor's degree in [specific specialty or directly related fields] for this position. [Explain how each degree field relates directly to the duties. Cite the Company's hiring history for the role and any industry sources.]

4. The beneficiary's qualifications
[Beneficiary full name] holds [degree] in [field] from [institution] ([year]). [If foreign degree: a credential evaluation confirms U.S. equivalency.] [Summarise relevant experience.]

5. Terms of employment
The Company will pay a salary of $[amount] per [year], which is at least the higher of the actual and prevailing wage stated in the certified LCA. The Company will comply with the terms of the LCA and with 20 CFR 655.731, and will pay the reasonable cost of return transportation if it dismisses the beneficiary before the end of the authorized period.

For these reasons, we respectfully request approval of the petition.

Sincerely,

[Name]
[Title], [Company legal name]
`,
  },
  {
    key: 'rfe-response-cover',
    title: 'RFE response cover letter',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Cover letter responding to a USCIS Request for Evidence: restates each request, lists the evidence submitted for it, and explains how the record now meets the standard.',
    tags: ['RFE', 'USCIS', 'response'],
    text: `[FIRM LETTERHEAD]

[Date]

U.S. Citizenship and Immigration Services
[Address from the RFE notice]

Re: Response to Request for Evidence
Receipt number: [receipt number]
Form: [I-129 / I-140 / I-485]
Petitioner/Applicant: [name]
Beneficiary: [name]
RFE dated: [date]; response due: [date]

Dear Officer:

We submit this response, with the original Request for Evidence notice placed on top as instructed, on behalf of [petitioner/applicant]. The response is organised by the issues raised in the notice.

Issue 1: [Restate the request in USCIS's words]
Evidence submitted:
Exhibit A: [description]
Exhibit B: [description]
Discussion: [Explain how the evidence answers the request and why, taken with the record, eligibility is established by a preponderance of the evidence.]

Issue 2: [Restate the request]
Evidence submitted:
Exhibit C: [description]
Discussion: [ ]

Conclusion
The record establishes eligibility for the benefit sought. Please contact the undersigned with any questions.

Respectfully submitted,

[Attorney name]
[Firm], counsel for [client] (Form G-28 on file)
`,
  },
  {
    key: 'engagement-immigration',
    title: 'Engagement letter: employer-sponsored immigration matter',
    kind: 'template',
    practice: 'Immigration',
    summary: 'Engagement letter for an employer-sponsored petition with joint representation of the employer and the employee, scope, fees and who pays them, confidentiality between clients and termination.',
    tags: ['engagement letter', 'joint representation', 'fees'],
    text: `[FIRM LETTERHEAD]

[Date]

[Company contact name], [Title]
[Company legal name]
[Address]

and

[Employee name]
[Address]

Re: Engagement for [H-1B petition / PERM labor certification, Form I-140 and Form I-485] for [Employee name]

Dear [Company contact] and [Employee name]:

Thank you for choosing [Firm]. This letter sets out the terms of our engagement.

1. Clients and scope. We will represent [Company legal name] as petitioner and [Employee name] as beneficiary in preparing and filing: [list filings]. The scope does not include [employment advice, tax advice, dependents' filings unless listed, litigation or appeals] unless we agree in writing.

2. Joint representation. We will represent both of you in this matter. Information either of you gives us about it may be shared with the other. If a conflict arises that we cannot resolve, we may have to withdraw from representing one or both of you. We will not advise [Employee name] about any employment claim against the Company. Either of you may consult independent counsel at any time.

3. Fees and costs. Our fees are [flat fee / hourly rates] as set out in Schedule A. The Company will pay all fees and costs that the law requires an employer to bear, including all costs of the labor certification and the H-1B petition fees. [State any costs the employee may pay.]

4. Your responsibilities. You agree to give us accurate, complete and timely information. Government agencies decide these matters; we cannot guarantee any result or processing time.

5. Termination. Either of you may end this engagement at any time by written notice. We may withdraw as the applicable rules of professional conduct permit.

Please sign below to confirm your agreement.

Sincerely,
[Attorney name], [Firm]

Agreed: ______________________ [Company contact], for [Company legal name]   Date: ______
Agreed: ______________________ [Employee name]   Date: ______
`,
  },
  {
    key: 'h1b-intake-checklist',
    title: 'H-1B petition intake checklist',
    kind: 'checklist',
    practice: 'Immigration',
    summary: 'Documents and facts to collect from the employer and the beneficiary before drafting an H-1B petition.',
    tags: ['H-1B', 'intake', 'checklist'],
    text: `H-1B PETITION INTAKE CHECKLIST

From the employer
[ ] Legal name, FEIN, address, NAICS code, year established, number of U.S. employees, gross and net annual income
[ ] Job title, full duty description with percentages, reporting line, minimum degree and field required
[ ] Worksite address(es), including home-office days and any third-party client sites
[ ] Offered salary and pay frequency; confirm at least the LCA required wage
[ ] For off-site work: client contract, statement of work or end-client letter, and itinerary
[ ] Registration selection notice (cap cases) or evidence of cap exemption
[ ] Signed Form G-28

From the beneficiary
[ ] Passport biographic page and all U.S. visas
[ ] Most recent Form I-94 and prior approval notices (I-797)
[ ] Degree certificates and transcripts; credential evaluation for foreign degrees
[ ] Resume and experience letters (letterhead, title, dates, duties) where experience is relied on
[ ] Current status documents: I-20s and EAD (F-1), prior H-1B pay records, or other status evidence
[ ] Dependents: passports, I-94s, marriage and birth certificates

Firm steps
[ ] Choose SOC code and wage level against the duties and requirements
[ ] File LCA; post notice for 10 business days at each worksite or notify electronically
[ ] Open public access file within one working day of filing the LCA
[ ] Check status dates and grace periods; calendar I-94 expiry
[ ] Confirm current USCIS fees, form edition and any payment or restriction that applies to new petitions
`,
  },
  {
    key: 'i485-checklist',
    title: 'Adjustment of status (I-485) document checklist',
    kind: 'checklist',
    practice: 'Immigration',
    summary: 'Documents for an employment-based adjustment of status filing with work and travel permits.',
    tags: ['I-485', 'green card', 'checklist'],
    text: `ADJUSTMENT OF STATUS (I-485) DOCUMENT CHECKLIST (employment-based)

Eligibility
[ ] I-140 receipt or approval notice; priority date current under the chart USCIS designates this month
[ ] Evidence of lawful status: I-94, current and prior approval notices, pay records for the last [ ] years
[ ] Any status violations since last admission counted (INA 245(k): 180 days or less)

Identity and civil documents
[ ] Birth certificate with certified English translation
[ ] Passport biographic page and all U.S. visas
[ ] Two passport-style photographs
[ ] Marriage certificate and divorce decrees, if applicable

Employment
[ ] Form I-485 Supplement J with the job offer confirmation (at filing or when requested)
[ ] Employment verification letter on company letterhead

Medical and background
[ ] Form I-693, completed by a designated civil surgeon, in a sealed envelope as current instructions require
[ ] Certified court dispositions for any arrest or citation
[ ] Evidence for any prior immigration violation or removal proceeding

Optional filings
[ ] Form I-765 (employment authorization)
[ ] Form I-131 (advance parole)

Dependents
[ ] Separate I-485 packages for spouse and children under 21, each with the documents above
`,
  },
  {
    key: 'separation-agreement',
    title: 'Separation agreement and general release (OWBPA compliant)',
    kind: 'template',
    practice: 'Employment',
    summary: 'Separation agreement with a general release that meets the ADEA/OWBPA waiver requirements for employees aged 40 and over, with protected-rights carve-outs.',
    tags: ['separation', 'release', 'OWBPA', 'ADEA'],
    text: `SEPARATION AGREEMENT AND GENERAL RELEASE

This Separation Agreement and General Release ("Agreement") is between [Company legal name] ("Company") and [Employee name] ("Employee").

1. Separation. Employee's employment ends on [Separation Date]. Company will pay Employee's final wages and accrued, unused paid time off through the Separation Date as required by law, whether or not Employee signs this Agreement.

2. Severance. If Employee signs this Agreement and does not revoke it, Company will pay Employee [amount], less applicable withholdings, within [ ] days after the Effective Date. Employee agrees this is consideration to which Employee is not otherwise entitled.

3. General release. Employee releases Company and its affiliates, officers, directors and employees from all claims arising on or before the date Employee signs this Agreement, including claims under the Age Discrimination in Employment Act, Title VII of the Civil Rights Act of 1964, the Americans with Disabilities Act and [state statutes], to the fullest extent permitted by law. Employee does not waive rights or claims that arise after signing.

4. Rights not released. Nothing in this Agreement waives: vested benefits; unemployment or workers' compensation benefits; rights to indemnification or insurance coverage; or the right to file a charge with, communicate with, or participate in an investigation by the Equal Employment Opportunity Commission, National Labor Relations Board, Securities and Exchange Commission or any other government agency, or to receive a whistleblower award. Employee waives any right to recover individual monetary relief from Company in a charge filed by Employee or on Employee's behalf, except where that waiver is prohibited.

5. Confidentiality and non-disparagement. [Scope.] Nothing in this Agreement prevents Employee from making disclosures protected by law, including disclosures about sexual assault or sexual harassment disputes that the law does not allow to be restricted.

6. ADEA/OWBPA acknowledgments. Employee acknowledges that: (a) Employee has read and understands this Agreement; (b) Company advises Employee in writing to consult an attorney before signing; (c) Employee has [21] days to consider this Agreement, and changes to it, whether material or not, do not restart that period; (d) Employee may revoke this Agreement within 7 days after signing by written notice to [name and email]; and (e) this Agreement becomes effective on the eighth day after Employee signs it without revoking ("Effective Date").

7. Governing law. This Agreement is governed by the laws of [State].

[Signature blocks]

Drafting notes (delete before sending): use 45 days and attach the decisional-unit disclosures for a group termination program (29 U.S.C. § 626(f)(1)(F)(ii), (H)). If the consideration and revocation periods can span year-end, fix payment in the later tax year (§ 409A). For an H-1B employee, add the bona fide termination steps and do not release wage claims under 20 CFR 655.731.
`,
  },
];
