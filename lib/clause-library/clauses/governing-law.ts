import type { LegalClause } from '../types';

export const governingLawClauses: LegalClause[] = [
  {
    id: 'governing-law-standard',
    name: 'Governing Law',
    category: 'governing-law',
    description: 'Standard choice of law clause.',
    text: 'This Agreement and all related documents, and all matters arising out of or relating to this Agreement, whether sounding in contract, tort, or statute, shall be governed by, and construed in accordance with, the laws of the State of [State], without giving effect to the conflict of laws provisions thereof to the extent such principles or rules would require or permit the application of the laws of any jurisdiction other than those of the State of [State].',
    tags: ['governing law', 'choice of law', 'applicable law', 'state law'],
  },
];
