export type ClauseCategory =
  | 'boilerplate'
  | 'confidentiality'
  | 'indemnification'
  | 'dispute-resolution'
  | 'governing-law'
  | 'force-majeure'
  | 'limitation-of-liability'
  | 'termination'
  | 'intellectual-property'
  | 'employment';

export interface LegalClause {
  id: string;
  name: string;
  category: ClauseCategory;
  description: string;
  text: string;
  /** Optional variants (e.g., "mutual" vs "unilateral" indemnification) */
  variants?: { name: string; text: string }[];
  /** Tags for search matching */
  tags: string[];
}
