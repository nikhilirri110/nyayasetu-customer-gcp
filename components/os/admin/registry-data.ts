// Static governance facts rendered by the Trust center and the new-matter flow.
// CAPABILITIES is copied verbatim (id, label, risk, usesModel, lawyerVerb) from
// engine/src/registry.ts. The engine is the source of truth; keep in sync.
import type { RiskClass, ExecutionRule } from '@/lib/os/types';
import { country, lawyerWord, terms } from '@/lib/os/country';

export interface CapabilityRow { id: string; label: string; risk: RiskClass; usesModel: boolean; verb: string; description: string }

export const CAPABILITIES: CapabilityRow[] = [
  { id: 'source.ingest', get label() { return `Index ${terms().matter} sources`; }, risk: 0, usesModel: false, verb: 'Index', description: 'Extract text from every authorized source, segment it into addressable sections, hash each version and scan it for untrusted instructions.' },
  { id: 'document.classify', label: 'Classify documents', risk: 1, usesModel: true, verb: 'Classify', description: 'Identify document type, counterparty, parties, governing law, date and a two-sentence summary.' },
  { id: 'diligence.review', label: 'Clause & risk review', risk: 1, usesModel: true, verb: 'Review', description: 'Review each contract against the client playbook; produce evidence-linked issues with severity, consent requirement and playbook deviation.' },
  { id: 'evidence.verify', label: 'Verify every citation', risk: 0, usesModel: false, verb: 'Verify', description: 'Deterministically resolve every quoted passage to its exact span in the source version. Unverifiable conclusions are excluded.' },
  { id: 'council.review', label: 'Second-opinion review', risk: 1, usesModel: true, verb: 'Challenge', description: 'An independent reviewer re-reads the source for every high-severity or ambiguous issue and confirms, revises or disputes it.' },
  { id: 'research.authority', label: 'Find supporting authority', risk: 0, usesModel: true, verb: 'Research', get description() { return `Search ${country().caseLaw.name} for real ${country().code === 'IN' ? 'judgments' : 'opinions'}; attach only authorities that resolve to a verifiable record.`; } },
  { id: 'judgment.collect', label: 'Bring judgment calls to the lawyer', risk: 0, usesModel: false, verb: 'Ask', description: 'Route every issue that needs professional judgment to the responsible lawyer and wait until each is resolved.' },
  { id: 'consent.matrix', label: 'Build consent matrix', risk: 1, usesModel: false, verb: 'Build', description: 'Build the consent & notice matrix from verified issues.' },
  { id: 'issue.register', label: 'Build issue register', risk: 1, usesModel: false, verb: 'Build', description: 'Build the structured, evidence-linked diligence issue register (exportable).' },
  { id: 'deadlines.track', label: 'Track deadlines & conditions', risk: 2, usesModel: true, verb: 'Track', get description() { return `Extract signing/closing deadlines, waiting periods and closing conditions into the ${terms().matter} calendar.`; } },
  { id: 'memo.draft', label: 'Draft diligence memorandum', risk: 1, usesModel: true, verb: 'Draft', description: 'Draft the diligence memorandum (Word) from verified issues and lawyer resolutions only.' },
  { id: 'review_pack.prepare', label: 'Prepare partner review pack', risk: 1, usesModel: false, verb: 'Prepare', description: 'Assemble open decisions, high-severity issues, citation statistics, what changed and approvals waiting.' },
  { id: 'workproduct.approve', label: 'Partner sign-off on work product', risk: 2, usesModel: false, verb: 'Route', description: 'Route final work product to the responsible partner for sign-off before it can be treated as final.' },
  { id: 'email.draft', label: 'Draft correspondence', risk: 1, usesModel: true, verb: 'Draft', get description() { return `Draft an email grounded in the ${terms().matter} record.`; } },
  { id: 'email.send_external', label: 'Send external email', risk: 3, usesModel: false, verb: 'Send', get description() { return `Send a drafted email outside the firm. Always stops for ${lawyerWord()} approval.`; } },
  { id: 'change.report', label: 'Report what changed', risk: 1, usesModel: false, verb: 'Report', description: 'After new documents arrive: new and changed issues, new deadlines, superseded versions.' },
  { id: 'tabular.review', label: 'Tabular review', risk: 1, usesModel: true, verb: 'Tabulate', description: 'Answer the same questions across a set of documents in a grid; every answer tied to a verified quote.' },
  { id: 'matter.monitor', get label() { return `Monitor the ${terms().matter}`; }, risk: 0, usesModel: false, verb: 'Monitor', get description() { return `Keep watching the ${terms().matter}; re-run review on what changed and report it.`; } },
];

export const MODEL_CAPABILITIES = CAPABILITIES.filter((c) => c.usesModel);

/** Risk classes with plan §9.3 examples, defaults and floors. */
export interface RiskClassRow {
  cls: RiskClass;
  label: string;
  short: string;
  examples: string[];
  defaultRule: ExecutionRule;
  allowed: ExecutionRule[];
  lockedNote?: string;
  explain: string;
}

export const RISK_CLASSES: RiskClassRow[] = [
  { cls: 0, label: 'Read-only', short: 'Read', get examples() { return [`Retrieve ${terms().matter} documents`, 'Search authorized research', 'Inspect email metadata']; }, defaultRule: 'automatic', allowed: ['automatic', 'approval'], get explain() { return `Automatic where the user and ${terms().matter} permit access. Nothing leaves or changes.`; } },
  { cls: 1, label: 'Internal derivation', short: 'Derive', examples: ['Extract facts', 'Create issue table', 'Create internal summary', 'Draft research memo'], defaultRule: 'automatic', allowed: ['automatic', 'approval'], explain: 'Automatic; every output is labeled as Nyaya Setu-prepared until a lawyer reviews it.' },
  { cls: 2, label: 'Internal system change', short: 'Change', get examples() { return [`Add a ${terms().matter} task`, 'Add a deadline', 'Write DMS metadata', 'File an internal draft']; }, defaultRule: 'automatic', allowed: ['automatic', 'approval'], explain: 'Configurable. Require approval where client or firm policy says so.' },
  { cls: 3, label: 'External communication', short: 'External', examples: ['Send external email', 'Send client deliverable', 'Update client portal'], defaultRule: 'approval', allowed: ['approval', 'blocked'], lockedNote: 'Cannot be automatic', get explain() { return `Always stops for a named ${lawyerWord()}. The approved payload is hashed; any edit after approval voids it.`; } },
  { cls: 4, label: 'Legally consequential', short: 'Consequential', examples: ['Court filing', 'Execution / signature', 'Settlement transmission', 'Payment', 'Deletion of held material', 'Conflict waiver'], defaultRule: 'blocked', allowed: ['blocked'], lockedNote: 'Locked: never executed by Nyaya Setu', get explain() { return `Nyaya Setu may prepare, but never executes. A hard floor no ${terms().matter} policy can lower.`; } },
];

export const RULE_LABEL: Record<ExecutionRule, string> = { automatic: 'Automatic', get approval() { return `${lawyerWord(true)} approval`; }, blocked: 'Blocked' };

/** Approved model gateway (static facts; live allowlist comes from firms.settings.model_policy). */
export interface ApprovedModel { id: string; family: string; role: string; where: string; retention: string; toggle?: 'decision_checks' | 'independent_council' }
export const APPROVED_MODELS: ApprovedModel[] = [
  { id: 'claude-opus-5-5', family: 'Anthropic Claude', role: 'Planning, drafting, the Council chair', where: "Firm's Claude subscription · local deployment", retention: 'Subscription terms · no training on customer data' },
  { id: 'claude-sonnet-5', family: 'Anthropic Claude', get role() { return `Document review, classification, ${terms().matter} chat`; }, where: "Firm's Claude subscription · local deployment", retention: 'Subscription terms · no training on customer data' },
  { id: 'openai/gpt-6-sol', family: 'OpenAI GPT-6', role: 'Independent Council reviewer (second model family)', where: 'OpenRouter → US Azure endpoint · no fallback', retention: 'Zero data retention enforced · provider data collection denied', toggle: 'independent_council' },
  { id: 'typesafe/jev-1.13', family: 'TypeSafe Jev', role: 'Calibrated decision checks on issue support & consent', where: 'OpenRouter · ZDR routing', retention: 'Zero data retention enforced (routing) · vendor terms under review', toggle: 'decision_checks' },
];

/** Controls this build demonstrably implements, and where to see it. */
export const EVIDENCE_IN_PRODUCT: Record<string, string> = {
  'MOD-01': 'Model gateway allowlists exact model ids (ALLOWED_MODELS); see Model governance.',
  'BR-05': 'Requests no approved model can serve are refused, never re-routed (Project Kaveri shows it).',
  get 'MOD-04'() { return `No cross-region routing: single-region ${terms().matters} fail closed in the policy engine.`; },
  get 'MOD-05'() { return `Routing matched to ${terms().matter} region + client residency; decisions recorded per plan step.`; },
  get 'LAW-02'() { return `Client AI policy with consent / engagement-letter reference captured at ${terms().matter} opening.`; },
  get 'LAW-04'() { return `Every ${terms().matter} carries a data classification set at onboarding.`; },
  get 'SEC-02'() { return `${terms().Matter}-level authorization and ethical walls enforced on every read (PocketBase rules).`; },
  'SEC-04': 'Uploaded sources are marked untrusted and scanned for embedded instructions before use.',
  get 'TST-02'() { return `Partial: hash-chained audit trail exportable per ${terms().matter} (JSON / CSV) with integrity verification.`; },
};
