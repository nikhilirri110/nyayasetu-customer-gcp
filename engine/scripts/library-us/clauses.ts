// Firm clauses for US immigration and employment work. Each cites the rule it
// implements so a reviewer can check it before use.

export type ClauseSeed = {
  key: string; title: string; category: string; jurisdiction: string;
  position: 'favorable' | 'balanced' | 'concessive' | 'fallback';
  body: string; guidance: string; tags: string[]; source: string;
  variants?: { label: string; text: string }[];
};

export const CLAUSES: ClauseSeed[] = [
  {
    key: 'imm-h1b-wage-commitment',
    title: 'H-1B wage and nonproductive time commitment',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Company will pay the Employee a salary of not less than the greater of the actual wage and the prevailing wage stated in the certified Labor Condition Application for the position, beginning on the date the Employee enters into employment under the approved petition and in any event no later than 30 days after the Employee is first admitted in H-1B status (or 60 days after the petition becomes effective, if the Employee is already in the United States). If the Employee is not performing work because of a decision of the Company, such as lack of assigned work, the Company will continue to pay the required wage for that nonproductive time.`,
    guidance: `Implements the required-wage and "benching" rules at 20 CFR 655.731(a) and (c)(7). An employer need not pay for nonproductive time caused by conditions unrelated to employment that take the employee away from work at the employee's voluntary request and convenience (655.731(c)(7)(ii)). Keep the salary figure consistent with the LCA wage level.`,
    tags: ['H-1B', 'LCA', 'wages', 'offer letter'],
    source: '20 CFR 655.731',
  },
  {
    key: 'imm-h1b-fees-employer-paid',
    title: 'H-1B petition fees borne by employer',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Company will pay all filing fees and costs of preparing and filing the H-1B petition, including the ACWIA training fee and the fraud prevention and detection fee, and all attorney fees for that petition. The Company will not deduct any of these amounts from the Employee's wages or seek reimbursement for them from the Employee, directly or indirectly.`,
    guidance: `The ACWIA fee may not be recouped from the employee in any way (20 CFR 655.731(c)(10)(ii)). Business expenses such as attorney fees for the petition may not be passed to the employee where that would reduce pay below the required wage (655.731(c)(9) and (c)(12)). Optional premium processing for the employee's own benefit is the one cost sometimes shared: record it separately.`,
    tags: ['H-1B', 'fees', 'ACWIA', 'offer letter'],
    source: '20 CFR 655.731(c)(9), (10) and (12)',
  },
  {
    key: 'imm-h1b-return-transportation',
    title: 'Return transportation on early termination (H-1B)',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `If the Company dismisses the Employee before the end of the period of authorized H-1B employment, the Company will pay the reasonable cost of the Employee's return transportation to the Employee's last place of foreign residence. The Company will notify U.S. Citizenship and Immigration Services that the employment has ended and will withdraw the related Labor Condition Application.`,
    guidance: `Required by 8 CFR 214.2(h)(4)(iii)(E) for dismissal before the end of the authorized period (not for voluntary resignation). Notice to USCIS and payment of return transport are the steps DOL looks for in a "bona fide termination" ending back-wage liability under 20 CFR 655.731(c)(7)(ii).`,
    tags: ['H-1B', 'termination', 'return transportation'],
    source: '8 CFR 214.2(h)(4)(iii)(E)',
  },
  {
    key: 'imm-liquidated-damages',
    title: 'Early departure liquidated damages (H-1B)',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'concessive',
    body: `If the Employee voluntarily resigns within [twelve] months after the Employee's H-1B start date, the Employee will pay the Company liquidated damages of $[amount], which the parties agree is a reasonable pre-estimate of the Company's actual costs of recruitment and training caused by an early departure and is not a penalty. This amount does not include, and the Company will not seek, any H-1B filing fee or other cost the Company is required to bear.`,
    guidance: `Permitted only if it is bona fide liquidated damages valid under the governing state's law, not a penalty (20 CFR 655.731(c)(10)(i)(B)-(C)). DOL looks at the relationship to the employer's actual losses. It may never include the ACWIA fee. Check state wage-deduction law before any payroll set-off; the safer course is no deduction from wages.`,
    tags: ['H-1B', 'liquidated damages', 'resignation'],
    source: '20 CFR 655.731(c)(10)(i)',
    variants: [{ label: 'Pro-rated', text: 'The amount reduces by one-twelfth for each full month of employment completed after the H-1B start date.' }],
  },
  {
    key: 'imm-sponsorship-offer',
    title: 'Immigration sponsorship in an offer letter',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Company intends to sponsor the Employee for [H-1B status / permanent residence] and will engage and pay immigration counsel of its choosing for that purpose. The Employee will provide accurate, complete and timely information and documents requested by the Company or its counsel. The Company cannot guarantee any outcome, which depends on government agencies, and continued employment remains subject to the Employee maintaining authorization to work in the United States.`,
    guidance: `Keeps counsel selection with the employer (the employer is the petitioner) and avoids a promise of result. Pair with the dual-representation disclosure in the engagement letter when the firm will also advise the employee.`,
    tags: ['sponsorship', 'offer letter', 'green card', 'H-1B'],
    source: 'Firm standard',
  },
  {
    key: 'imm-perm-costs',
    title: 'Labor certification costs paid by employer',
    category: 'Immigration',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Company will pay all costs of preparing, filing and obtaining the permanent labor certification, including attorney fees and recruitment costs. The Employee will not pay, reimburse or otherwise bear any of these costs, directly or indirectly, including by wage deduction or a repayment obligation.`,
    guidance: `20 CFR 656.12(b) prohibits the employer from seeking or receiving payment of any kind for the labor certification, including attorney and recruitment costs. Any repayment clause in the offer letter must exclude the PERM stage. Costs of the I-140 and I-485 may be allocated differently; document them separately.`,
    tags: ['PERM', 'labor certification', 'green card', 'costs'],
    source: '20 CFR 656.12(b)',
  },
  {
    key: 'imm-dual-representation',
    title: 'Joint representation of employer and employee',
    category: 'Engagement',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Firm will represent both the Company, as petitioner, and the Employee, as beneficiary, in the immigration matters described in this letter. Each client agrees that information either provides to the Firm about these matters may be shared with the other. If a conflict arises between the Company and the Employee that the Firm cannot resolve, the Firm may be required to withdraw from representing one or both clients. The Firm will not advise the Employee on the Employee's employment rights against the Company. Each client may seek independent counsel at any time.`,
    guidance: `Supports informed consent to a concurrent-client arrangement under ABA Model Rule 1.7 and the parallel state rule. Obtain written consent from both clients, and confirm the scope in the engagement letter. Revisit on any dispute, termination or change in sponsorship.`,
    tags: ['engagement letter', 'conflicts', 'joint representation'],
    source: 'ABA Model Rule 1.7',
  },
  {
    key: 'crim-immigration-advisal',
    title: 'Immigration consequences advisal (criminal matters)',
    category: 'Criminal defense',
    jurisdiction: 'United States',
    position: 'balanced',
    body: `The Client has told the Firm that the Client is not a U.S. citizen. The Firm has advised the Client that a plea or conviction in this matter may carry immigration consequences, including removal, inadmissibility and ineligibility for naturalization or other relief, and has [referred the Client to immigration counsel / reviewed those consequences with the Client]. The Client will not enter any plea until that advice has been given.`,
    guidance: `Defense counsel must advise a noncitizen client of the risk of deportation; where the consequence is clear, the advice must be correspondingly clear (Padilla v. Kentucky, 559 U.S. 356 (2010)). Record the advice in the file.`,
    tags: ['criminal', 'Padilla', 'immigration consequences'],
    source: 'Padilla v. Kentucky, 559 U.S. 356 (2010)',
  },
];
