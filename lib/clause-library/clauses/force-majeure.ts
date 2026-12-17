import type { LegalClause } from '../types';

export const forceMajeureClauses: LegalClause[] = [
  {
    id: 'force-majeure',
    name: 'Force Majeure',
    category: 'force-majeure',
    description: 'Excuses performance due to extraordinary events beyond control.',
    text: 'Neither Party shall be liable for any failure or delay in performing its obligations under this Agreement where such failure or delay results from Force Majeure. "Force Majeure" means any event beyond the reasonable control of the affected Party, including but not limited to: acts of God, flood, fire, earthquake, epidemic, pandemic, war, terrorism, strikes, lockouts, riots, government orders, embargoes, or other similar events. The affected Party shall give prompt written notice to the other Party of the Force Majeure event and shall use commercially reasonable efforts to mitigate the effects of such event. If a Force Majeure event continues for more than ninety (90) consecutive days, either Party may terminate this Agreement upon written notice to the other Party.',
    tags: ['force majeure', 'act of god', 'pandemic', 'unforeseeable', 'excuse'],
  },
];
