import type { LegalClause } from '../types';

export const disputeResolutionClauses: LegalClause[] = [
  {
    id: 'arbitration',
    name: 'Arbitration',
    category: 'dispute-resolution',
    description: 'Binding arbitration clause for resolving disputes.',
    text: 'Any dispute, controversy, or claim arising out of or relating to this Agreement, or the breach, termination, or invalidity thereof, shall be settled by binding arbitration administered by the American Arbitration Association ("AAA") in accordance with its Commercial Arbitration Rules. The arbitration shall be conducted by a single arbitrator mutually agreed upon by the Parties, or if the Parties are unable to agree, appointed by the AAA. The place of arbitration shall be [City, State]. The language of the arbitration shall be English. Judgment on the award rendered by the arbitrator may be entered in any court having jurisdiction thereof.',
    variants: [
      {
        name: 'JAMS Arbitration',
        text: 'Any dispute, controversy, or claim arising out of or relating to this Agreement shall be resolved by final and binding arbitration administered by JAMS pursuant to its Comprehensive Arbitration Rules and Procedures. The arbitration shall be conducted by a single arbitrator. The place of arbitration shall be [City, State]. Judgment on the award may be entered in any court having jurisdiction thereof.',
      },
    ],
    tags: ['arbitration', 'AAA', 'JAMS', 'binding', 'dispute'],
  },
  {
    id: 'mediation',
    name: 'Mediation Before Arbitration',
    category: 'dispute-resolution',
    description: 'Requires mediation before proceeding to arbitration.',
    text: 'In the event of any dispute arising out of or relating to this Agreement, the Parties shall first attempt to resolve the dispute through good faith negotiations. If the dispute cannot be resolved through negotiations within thirty (30) days, the Parties agree to submit the dispute to mediation administered by the American Arbitration Association under its Commercial Mediation Procedures before resorting to arbitration or litigation. The costs of mediation shall be shared equally by the Parties. If mediation is unsuccessful, either Party may initiate binding arbitration as set forth herein.',
    tags: ['mediation', 'negotiation', 'dispute', 'resolution', 'alternative'],
  },
  {
    id: 'forum-selection',
    name: 'Forum Selection',
    category: 'dispute-resolution',
    description: 'Specifies the exclusive jurisdiction and venue for litigation.',
    text: 'Each Party irrevocably and unconditionally submits to the exclusive jurisdiction of the courts of the State of [State] and the United States District Court for the [District] for the purpose of any suit, action, or other judicial proceeding arising out of or relating to this Agreement. Each Party agrees not to commence any such suit, action, or proceeding except in such courts and irrevocably waives any objection to the laying of venue of any such suit, action, or proceeding in such courts.',
    tags: ['forum', 'jurisdiction', 'venue', 'courts', 'exclusive'],
  },
  {
    id: 'jury-waiver',
    name: 'Jury Trial Waiver',
    category: 'dispute-resolution',
    description: 'Both parties waive the right to a jury trial.',
    text: 'EACH PARTY ACKNOWLEDGES AND AGREES THAT ANY CONTROVERSY WHICH MAY ARISE UNDER THIS AGREEMENT IS LIKELY TO INVOLVE COMPLICATED AND DIFFICULT ISSUES AND, THEREFORE, EACH PARTY IRREVOCABLY AND UNCONDITIONALLY WAIVES ANY RIGHT IT MAY HAVE TO A TRIAL BY JURY IN RESPECT OF ANY LEGAL ACTION ARISING OUT OF OR RELATING TO THIS AGREEMENT OR THE TRANSACTIONS CONTEMPLATED HEREBY.',
    tags: ['jury', 'waiver', 'trial', 'bench'],
  },
  {
    id: 'attorneys-fees',
    name: "Attorneys' Fees",
    category: 'dispute-resolution',
    description: 'Prevailing party entitled to recover attorneys\' fees.',
    text: 'In any action or proceeding to enforce rights under this Agreement, the prevailing Party shall be entitled to recover its reasonable attorneys\' fees, costs, and other expenses of litigation from the non-prevailing Party, in addition to any other relief to which such prevailing Party may be entitled.',
    tags: ['attorneys fees', 'costs', 'prevailing party', 'litigation'],
  },
];
