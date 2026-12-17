import type { LegalClause } from '../types';

export const confidentialityClauses: LegalClause[] = [
  {
    id: 'nda-mutual',
    name: 'Mutual Non-Disclosure',
    category: 'confidentiality',
    description: 'Mutual obligation for both parties to protect confidential information.',
    text: 'Each Party (as "Receiving Party") agrees that it shall not disclose to any third party, or use for any purpose other than as contemplated by this Agreement, any Confidential Information of the other Party (as "Disclosing Party") without the prior written consent of the Disclosing Party. "Confidential Information" means all non-public information disclosed by a Party to the other Party, whether orally, in writing, or by inspection, that is designated as confidential or that a reasonable person would understand to be confidential given the nature of the information and the circumstances of disclosure.',
    variants: [
      {
        name: 'Unilateral NDA',
        text: 'The Receiving Party agrees that it shall not disclose to any third party, or use for any purpose other than as contemplated by this Agreement, any Confidential Information of the Disclosing Party without the prior written consent of the Disclosing Party. "Confidential Information" means all non-public information disclosed by the Disclosing Party to the Receiving Party, whether orally, in writing, or by inspection, that is designated as confidential or that a reasonable person would understand to be confidential given the nature of the information and the circumstances of disclosure.',
      },
    ],
    tags: ['nda', 'confidential', 'non-disclosure', 'secret', 'proprietary'],
  },
  {
    id: 'confidentiality-exceptions',
    name: 'Confidentiality Exceptions',
    category: 'confidentiality',
    description: 'Standard exceptions to confidentiality obligations.',
    text: 'The obligations of confidentiality set forth herein shall not apply to information that: (a) is or becomes generally available to the public other than as a result of disclosure by the Receiving Party; (b) was available to the Receiving Party on a non-confidential basis prior to its disclosure by the Disclosing Party; (c) becomes available to the Receiving Party on a non-confidential basis from a source other than the Disclosing Party, provided that such source is not known by the Receiving Party to be bound by a confidentiality agreement with the Disclosing Party; or (d) was independently developed by the Receiving Party without use of or reference to the Disclosing Party\'s Confidential Information.',
    tags: ['confidentiality', 'exceptions', 'exclusions', 'public', 'independent'],
  },
  {
    id: 'trade-secret',
    name: 'Trade Secret Protection',
    category: 'confidentiality',
    description: 'Enhanced protection for trade secrets beyond standard confidentiality.',
    text: 'The Receiving Party acknowledges that certain Confidential Information may constitute trade secrets under applicable law. The Receiving Party agrees to take all reasonable measures to protect the secrecy of and avoid disclosure and unauthorized use of such trade secrets. The Receiving Party shall promptly notify the Disclosing Party in writing of any unauthorized use or disclosure, or suspected unauthorized use or disclosure, of trade secrets of which the Receiving Party becomes aware. The obligations under this Section shall survive in perpetuity with respect to information that constitutes a trade secret under applicable law.',
    tags: ['trade secret', 'proprietary', 'secrecy', 'perpetuity'],
  },
];
