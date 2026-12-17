import type { LegalClause } from '../types';

export const indemnificationClauses: LegalClause[] = [
  {
    id: 'mutual-indemnification',
    name: 'Mutual Indemnification',
    category: 'indemnification',
    description: 'Both parties indemnify each other for breaches and third-party claims.',
    text: 'Each Party (the "Indemnifying Party") agrees to indemnify, defend, and hold harmless the other Party and its officers, directors, employees, agents, and successors (collectively, the "Indemnified Party") from and against any and all losses, damages, liabilities, deficiencies, claims, actions, judgments, settlements, interest, awards, penalties, fines, costs, or expenses, including reasonable attorneys\' fees, arising out of or resulting from: (a) any breach of any representation, warranty, or obligation of the Indemnifying Party under this Agreement; or (b) any negligent or wrongful act or omission of the Indemnifying Party or its personnel.',
    variants: [
      {
        name: 'Unilateral Indemnification',
        text: 'The Indemnifying Party agrees to indemnify, defend, and hold harmless the Indemnified Party and its officers, directors, employees, agents, and successors from and against any and all losses, damages, liabilities, deficiencies, claims, actions, judgments, settlements, interest, awards, penalties, fines, costs, or expenses, including reasonable attorneys\' fees, arising out of or resulting from: (a) any breach of any representation, warranty, or obligation of the Indemnifying Party under this Agreement; or (b) any negligent or wrongful act or omission of the Indemnifying Party or its personnel.',
      },
    ],
    tags: ['indemnification', 'indemnify', 'hold harmless', 'defend', 'losses'],
  },
  {
    id: 'indemnification-procedure',
    name: 'Indemnification Procedure',
    category: 'indemnification',
    description: 'Procedure for making and defending indemnification claims.',
    text: 'The Indemnified Party shall promptly notify the Indemnifying Party in writing of any claim for which indemnification is sought. The Indemnifying Party shall have the right to assume the defense of such claim with counsel reasonably satisfactory to the Indemnified Party. The Indemnified Party shall cooperate in good faith with the Indemnifying Party in the defense of such claim. The Indemnifying Party shall not settle any claim without the prior written consent of the Indemnified Party, which consent shall not be unreasonably withheld.',
    tags: ['indemnification', 'procedure', 'notice', 'defense', 'claim'],
  },
];
