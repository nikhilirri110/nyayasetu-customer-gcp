import type { LegalClause } from '../types';

export const intellectualPropertyClauses: LegalClause[] = [
  {
    id: 'ip-ownership',
    name: 'Intellectual Property Ownership',
    category: 'intellectual-property',
    description: 'Clarifies ownership of intellectual property.',
    text: 'Each Party shall retain all right, title, and interest in and to its pre-existing intellectual property. Any intellectual property created, developed, or conceived by a Party independently of this Agreement shall be owned exclusively by such Party. Any intellectual property jointly developed by the Parties in connection with this Agreement shall be jointly owned, and each Party shall have a non-exclusive, worldwide, royalty-free license to use, modify, and sublicense such jointly developed intellectual property.',
    tags: ['intellectual property', 'IP', 'ownership', 'copyright', 'patent'],
  },
  {
    id: 'work-for-hire',
    name: 'Work for Hire',
    category: 'intellectual-property',
    description: 'All work product created under the agreement belongs to the commissioning party.',
    text: 'All work product, deliverables, and materials created by [Service Provider] in connection with this Agreement (collectively, "Work Product") shall be deemed "works made for hire" as defined by the United States Copyright Act. To the extent any Work Product does not qualify as a work made for hire, [Service Provider] hereby irrevocably assigns to [Client] all right, title, and interest in and to such Work Product, including all intellectual property rights therein.',
    tags: ['work for hire', 'assignment', 'copyright', 'deliverables', 'ownership'],
  },
];
