// Capability registry — the typed vocabulary Nyaya Setu's plans are compiled into.
// Risk class comes from HERE, never from the model's plan (plan §9.2: "the
// policy engine can deterministically deny or modify execution").
import { COUNTRY } from './country.js';

export type RiskClass = 0 | 1 | 2 | 3 | 4;

export interface CapabilityMeta {
  id: string;
  label: string;
  risk: RiskClass;
  usesModel: boolean;
  description: string;       // shown to the planner
  lawyerVerb: string;        // how the plan reads to a lawyer
}

export const CAPABILITIES: CapabilityMeta[] = [
  { id: 'source.ingest', label: 'Index matter sources', risk: 0, usesModel: false, lawyerVerb: 'Index', description: 'Extract text from every authorized matter source (data room, uploads, email), segment it into addressable sections, hash each version and scan it for untrusted instructions. Always first.' },
  { id: 'matter.brief', label: 'Brief the matter', risk: 1, usesModel: true, lawyerVerb: 'Brief', description: 'Any practice area (immigration, litigation, family, corporate, real estate…): read the matter file and produce a matter brief (where things stand, key facts, dates, open items, next steps), put verified deadlines/expirations/hearings on the matter calendar and verified open items on the register. Use for "get me up to speed", "what is due", "brief me" on non-transactional matters. Run after source.ingest.' },
  { id: 'document.classify', label: 'Classify documents', risk: 1, usesModel: true, lawyerVerb: 'Classify', description: 'Identify each document type, counterparty, parties, governing law, date and a two-sentence summary. Cheap; run before review.' },
  { id: 'diligence.review', label: 'Clause & risk review', risk: 1, usesModel: true, lawyerVerb: 'Review', description: 'Review each contract against the client playbook topics (change of control, assignment, consents, termination rights and fees, exclusivity, non-compete, IP ownership, indebtedness, employment CoC payments, real-estate transfer, litigation, regulatory). Produces evidence-linked issues with severity, consent requirement and playbook deviation. params: { "topics": string[] (optional focus), "folders": string[] (optional) }.' },
  { id: 'evidence.verify', label: 'Verify every citation', risk: 0, usesModel: false, lawyerVerb: 'Verify', description: 'Deterministically resolve every quoted passage to its exact span in the source version. Unverifiable conclusions are excluded from work product. Run after review.' },
  { id: 'council.review', label: 'Second-opinion review', risk: 1, usesModel: true, lawyerVerb: 'Challenge', description: 'An independent reviewer re-reads the source for every high-severity or ambiguous issue and confirms, revises or disputes the conclusion. Surfaces two plausible readings where the drafting is genuinely ambiguous.' },
  { id: 'research.authority', label: 'Find supporting authority', risk: 0, usesModel: true, lawyerVerb: 'Research', description: COUNTRY.code === 'IN'
    ? 'For ambiguous legal questions (e.g. whether a transfer of shares is an assignment of contracts held by the company), search Indian Kanoon for real judgments of the Supreme Court, High Courts and tribunals and attach only authorities that resolve to a verifiable record. params: { "question": string }'
    : 'For ambiguous legal questions (e.g. whether a stock sale is an "assignment by operation of law"), search CourtListener for real opinions and attach only authorities that resolve to a verifiable record. params: { "question": string }' },
  { id: 'judgment.collect', label: 'Bring judgment calls to the lawyer', risk: 0, usesModel: false, lawyerVerb: 'Ask', description: 'Route every issue that needs professional judgment (ambiguity, playbook conflict, escalation rule) to the responsible lawyer and wait until each is resolved. Downstream drafting depends on this.' },
  { id: 'consent.matrix', label: 'Build consent matrix', risk: 1, usesModel: false, lawyerVerb: 'Build', description: 'Build the consent & notice matrix from verified issues: counterparty, agreement, clause, consent/notice requirement, timing, status, owner.' },
  { id: 'issue.register', label: 'Build issue register', risk: 1, usesModel: false, lawyerVerb: 'Build', description: 'Build the structured, evidence-linked diligence issue register (exportable).' },
  { id: 'deadlines.track', label: 'Track deadlines & conditions', risk: 2, usesModel: true, lawyerVerb: 'Track', description: 'Extract signing/closing deadlines, regulatory waiting periods and closing conditions from the record and add them to the matter calendar.' },
  { id: 'memo.draft', label: 'Draft diligence memorandum', risk: 1, usesModel: true, lawyerVerb: 'Draft', description: 'Draft the buy-side diligence memorandum (Word) in the firm format from verified issues and lawyer resolutions only. Every cited statement carries a resolvable citation.' },
  { id: 'review_pack.prepare', label: 'Prepare partner review pack', risk: 1, usesModel: false, lawyerVerb: 'Prepare', description: 'Assemble the partner review pack: open decisions, high-severity issues, citation verification statistics, what changed, and approvals waiting.' },
  { id: 'workproduct.approve', label: 'Partner sign-off on work product', risk: 2, usesModel: false, lawyerVerb: 'Route', description: 'Route final work product (e.g. the memo) to the responsible partner for sign-off before it can be treated as final. params: { "kind": "diligence_memo" }' },
  { id: 'email.draft', label: 'Draft correspondence', risk: 1, usesModel: true, lawyerVerb: 'Draft', description: 'Draft an email (internal or to counterparty counsel) grounded in the matter record. params: { "to": "counterparty_counsel"|"client"|"internal", "purpose": string }' },
  { id: 'email.send_external', label: 'Send external email', risk: 3, usesModel: false, lawyerVerb: 'Send', description: 'Send a drafted email outside the firm. Consequential: always stops for attorney approval under default policy. Must depend on an email.draft step.' },
  { id: 'change.report', label: 'Report what changed', risk: 1, usesModel: false, lawyerVerb: 'Report', description: 'After new documents or correspondence arrive: list new and changed issues (with before/after), new deadlines and conditions, and superseded versions. params: { "source_ids": string[] }' },
  { id: 'tabular.review', label: 'Tabular review', risk: 1, usesModel: true, lawyerVerb: 'Tabulate', description: 'Answer the same questions across a set of documents in a grid; every answer is tied to a verified quote. params: { title, columns: [{key, question, type}], source_ids?, fast_screen? }' },
  { id: 'matter.monitor', label: 'Monitor the matter', risk: 0, usesModel: false, lawyerVerb: 'Monitor', description: 'Keep watching the matter: when new documents or emails arrive, re-run review on what changed and report it. Last step.' },
];

export const CAP = Object.fromEntries(CAPABILITIES.map((c) => [c.id, c])) as Record<string, CapabilityMeta>;

export const RISK_LABEL: Record<RiskClass, string> = {
  0: 'Read-only',
  1: 'Internal derivation',
  2: 'Internal system change',
  3: 'External communication',
  4: 'Legally consequential',
};

export const DEFAULT_EXECUTION_POLICY = {
  class_0: 'automatic',
  class_1: 'automatic',
  class_2: 'automatic',
  class_3: 'approval',
  class_4: 'blocked',
} as const;
