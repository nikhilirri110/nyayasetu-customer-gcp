import type { LegalClause } from '../types';

export const terminationClauses: LegalClause[] = [
  {
    id: 'termination-for-convenience',
    name: 'Termination for Convenience',
    category: 'termination',
    description: 'Allows either party to terminate with written notice.',
    text: 'Either Party may terminate this Agreement at any time, with or without cause, upon thirty (30) days\' prior written notice to the other Party. Upon termination, all rights and obligations of the Parties under this Agreement shall cease, except as otherwise provided herein.',
    tags: ['termination', 'convenience', 'notice', 'without cause'],
  },
  {
    id: 'termination-for-breach',
    name: 'Termination for Material Breach',
    category: 'termination',
    description: 'Allows termination if a party materially breaches the agreement.',
    text: 'Either Party may terminate this Agreement upon written notice to the other Party if the other Party materially breaches this Agreement and such breach remains uncured for a period of thirty (30) days after receipt of written notice specifying the breach in reasonable detail. Termination shall not limit either Party\'s right to pursue any other remedies available at law or in equity.',
    tags: ['termination', 'breach', 'material', 'cure', 'default'],
  },
  {
    id: 'effect-of-termination',
    name: 'Effect of Termination',
    category: 'termination',
    description: 'Outlines what happens upon termination or expiration.',
    text: 'Upon expiration or termination of this Agreement: (a) each Party shall promptly return to the other Party, or destroy, all Confidential Information of the other Party in its possession or control, and certify in writing that it has done so; (b) all licenses granted hereunder shall immediately terminate; (c) any amounts owed to either Party under this Agreement prior to such termination shall be immediately due and payable; and (d) the provisions of this Agreement that by their nature should survive termination shall so survive.',
    tags: ['termination', 'effect', 'return', 'destroy', 'confidential'],
  },
];
