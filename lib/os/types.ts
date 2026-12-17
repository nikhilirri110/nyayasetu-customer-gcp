// Nyaya Setu — shared record types (mirror infra/v5/pocketbase/pb_migrations).
// The engine keeps its own copy in engine/src/types.ts; keep them in sync.

import { terms } from '@/lib/os/country';

export type ID = string;

export interface BaseRecord {
  id: ID;
  created: string;
  updated: string;
  collectionId?: string;
  collectionName?: string;
  expand?: Record<string, any>;
}

export type Role = 'partner' | 'associate' | 'paralegal' | 'knowledge' | 'admin';

export interface UserRecord extends BaseRecord {
  email: string;
  name: string;
  avatar?: string;
  firm: ID;
  role: Role;
  title: string;
  initials: string;
  office: string;
  /** IANA zone for briefs, reminders, the calendar and "today" (lib/os/schedule-time.ts). */
  timezone?: string;
  /** India: the lawyer's name as the High Court cause lists print it, one or more spellings. */
  causelist_names?: string[] | null;
  /** India: bar council enrolment number (kept readable; advocate_ids holds it now too). */
  enrolment_no?: string;
  /** India (round 2): identity numbers in any format with a normalised copy (lib/os/identity.ts). */
  advocate_ids?: { kind: 'enrolment' | 'tshc_code' | 'aphc_code' | 'other'; label?: string; value: string; norm: string }[] | null;
  /** India: courts the advocate practises in, primary first. */
  courts?: { code: 'TSHC' | 'APHC' | 'district'; district?: string; name: string; primary: boolean }[] | null;
  /** India: the mobile number court portals send OTPs to. */
  portal_mobile?: string;
  /** Exact printed cause-list names the advocate confirmed are them, and ones they said are not. */
  causelist_confirmed?: string[] | null;
  causelist_rejected?: string[] | null;
  /** When the identity step was done or put off ("Later"). */
  identity_prompted_at?: string;
}

export interface FirmRecord extends BaseRecord {
  name: string;
  slug: string;
  region: 'US' | 'IN';
  settings: FirmSettings;
  intake: Record<string, unknown>;
  /** Phone notifications may carry the matter's short reference (admin switch; off by default). */
  push_show_matter?: boolean;
  /** India: names the firm appears under on cause lists beyond its people's own (senior counsel). */
  causelist_names?: string[] | null;
}

/** A zip of one matter or the whole firm (engine/src/workflow/exit.ts). */
export interface DataExportRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  scope: 'matter' | 'firm';
  purpose: 'export' | 'offboarding';
  requested_by: ID;
  status: 'queued' | 'running' | 'ready' | 'failed' | 'expired';
  progress: number;
  note: string;
  file: string;
  filename: string;
  size: number;
  counts: Record<string, number> | null;
  withheld: string[] | null;
  expires: string;
  error: string;
  downloads: number;
}

/** A phone signed in to the mobile app, for push notices (collection `devices`; written only by /api/os/devices). */
export interface DevicePrefs {
  approval?: boolean;
  lisa_reply?: boolean;
  plan_step?: boolean;
  deadline?: boolean;
  causelist?: boolean;
  lead?: boolean;
  browser?: boolean;
  client_call?: boolean;
  conversation_ready?: boolean;
  muted_matters?: ID[];
}

export interface DeviceRecord extends BaseRecord {
  firm: ID;
  user: ID;
  platform: 'ios' | 'android';
  token: string;
  app_version: string;
  locale: string;
  last_seen: string;
  push_enabled: boolean;
  prefs: DevicePrefs | null;
  /** India: names the firm appears under on cause lists beyond its people's own (senior counsel). */
  causelist_names?: string[] | null;
}

export interface FirmSettings {
  model_policy?: {
    provider: string;               // e.g. "Anthropic (Claude Code subscription)"
    allowed_models: string[];       // exact model ids
    planner_model: string;
    review_model: string;
    drafting_model: string;
    zero_data_retention: boolean;
    fail_closed: boolean;
    training_on_customer_data: false;
    /** Nyaya Setu voice (Gemini Live on Vertex, US). Off unless an admin turns it on. */
    voice_agent?: boolean;
    /** Matter knowledge graph (Graph tab, graph research in Nyaya Setu's answers). On unless an admin turns it off. */
    knowledge_graph?: boolean;
    /** Lawyer workflow features (lib/os/workflow.ts): off unless an admin turns them on. */
    email_triage?: boolean;
    calendar?: boolean;
    daily_brief?: boolean;
    hearing_capture?: boolean;
    closure_workflow?: boolean;
    knowledge_cards?: boolean;
  };
  residency?: { region: 'US' | 'IN'; single_region: boolean; note?: string };
  default_execution_policy?: ExecutionPolicy;
}

export interface ClientAIPolicy {
  ai_permitted: 'yes' | 'no' | 'conditional';
  permitted_uses: string[];
  prohibited_uses: string[];
  vendor_restrictions: string;
  residency: string;
  consent_reference: string;
  responsible_attorney: string;
  effective_date: string;
}

export interface ClientRecord extends BaseRecord {
  firm: ID;
  name: string;
  industry: string;
  ai_policy: ClientAIPolicy;
  notes: string;
  /** India pilot: who Nyaya Setu may call for missing facts (E.164), the language to use, an email. */
  phone?: string;
  language?: ClientLanguage;
  email?: string;
}

/** The language Nyaya Setu uses with a client: Telugu, Hindi, English, or '' (follow the client). */
export type ClientLanguage = 'te' | 'hi' | 'en' | '';

/** Action risk classes (plan §9.3). */
export type RiskClass = 0 | 1 | 2 | 3 | 4;
export const RISK_CLASS_LABEL: Record<RiskClass, string> = {
  0: 'Read-only',
  1: 'Internal derivation',
  2: 'Internal system change',
  3: 'External communication / delivery',
  4: 'Legally consequential',
};

/** Per-class execution rule for a matter. */
export type ExecutionRule = 'automatic' | 'approval' | 'blocked';
export type ExecutionPolicy = Record<`class_${RiskClass}`, ExecutionRule>;

export interface Deal {
  buyer?: string;
  target?: string;
  seller?: string;
  price?: string;
  structure?: string;
  signing_date?: string;
  governing_law?: string;
  counterparty_counsel?: { name: string; firm: string; email: string };
}

export interface MatterHealth {
  high_issues: number;
  open_issues: number;
  judgments: number;
  approvals_pending: number;
  sources_total: number;
  sources_reviewed: number;
  scope_processed_pct: number;
  next_deadline?: { title: string; due: string } | null;
  cost_usd: number;
  lisa_minutes: number;
}

export interface MatterRecord extends BaseRecord {
  firm: ID;
  client: ID;
  name: string;
  number: string;
  practice: string;
  matter_type: string;
  jurisdictions: string[];
  region: 'US' | 'IN';
  classification: 'privileged_confidential' | 'confidential' | 'internal';
  objective: string;
  target_date: string;
  status: 'onboarding' | 'active' | 'on_hold' | 'closed' | 'archived' | 'deleted';
  /** Soft delete (lib/os/data-exit.ts): the status before, when, by whom, and when the engine purges it. */
  deleted_from?: string;
  deleted_at?: string;
  deleted_by?: ID;
  purge_after?: string;
  /** A legal hold blocks deleting and purging. */
  legal_hold?: boolean;
  legal_hold_note?: string;
  legal_hold_by?: ID;
  legal_hold_at?: string;
  /** Status before archiving (restored on unarchive) and when it was archived. */
  archived_from?: string;
  archived_at?: string;
  /** Status before closing (restored on reopen), when and by whom; the closure checklist. */
  closed_from?: string;
  closed_at?: string;
  closed_by?: ID;
  closure?: ClosureState | null;
  /** India: the eCourts case number record (16 characters), if known. */
  cnr?: string;
  /** India: the High Court the matter is in, for cause lists. */
  court_code?: 'TSHC' | 'APHC' | 'other' | '';
  /** India: case numbers, normalised TYPE/NUM/YEAR, e.g. WP/1234/2026 (lib/os/causelist.ts). */
  case_numbers?: string[] | null;
  phase: string;
  team: ID[];
  responsible_partner: ID;
  walled_users: ID[];
  execution_policy: ExecutionPolicy;
  client_ai_policy: ClientAIPolicy;
  deal: Deal;
  playbook: ID;
  health: MatterHealth;
  lisa_state: 'idle' | 'planning' | 'running' | 'waiting' | 'blocked';
  lisa_note: string;
  last_activity: string;
  summary: string;
  created_by: ID;
}

export type SourceStatus = 'queued' | 'extracting' | 'indexed' | 'reviewing' | 'reviewed' | 'failed';
export interface SourceRecord extends BaseRecord {
  matter: ID;
  title: string;
  file: string;
  filename: string;
  folder: string;
  kind: string;
  doc_type: string;
  counterparty: string;
  parties: string[];
  summary: string;
  status: SourceStatus;
  version: string;
  version_no: number;
  supersedes: ID;
  content_hash: string;
  mime: string;
  size: number;
  pages: number;
  chars: number;
  segments_count: number;
  origin: 'upload' | 'data_room' | 'email' | 'dms' | 'generated' | 'chat' | 'edited' | 'intake';
  received_at: string;
  trust: 'untrusted' | 'trusted';
  injection_flags: { pattern: string; excerpt: string }[] | null;
  meta: Record<string, unknown> | null;
  error: string;
  uploaded_by: ID;
}

/** A stable, addressable span of a source (plan §8.4). */
export interface Segment {
  id: string;          // e.g. "s42"
  locator: string;     // e.g. "§11.2(a)" or "Recitals" or "p. 3"
  heading: string;
  start: number;       // char offset into source_texts.text
  end: number;
  page?: number;
}

export interface SourceTextRecord extends BaseRecord {
  source: ID;
  matter: ID;
  text: string;
  segments: Segment[];
}

export type PlanStatus = 'compiling' | 'proposed' | 'approved' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
export interface PlanRecord extends BaseRecord {
  matter: ID;
  kind: 'objective' | 'incremental' | 'followup';
  objective: string;
  status: PlanStatus;
  summary: string;
  assumptions: string[];
  questions: string[];
  version: number;
  requested_by: ID;
  approved_by: ID;
  approved_at: string;
  completed_at: string;
  model: string;
  error: string;
  cost_usd: number;
}

export type StepStatus = 'queued' | 'running' | 'waiting_approval' | 'waiting_judgment' | 'completed' | 'failed' | 'skipped' | 'cancelled' | 'blocked';
export interface PolicyDecision {
  risk_class: RiskClass;
  rule: ExecutionRule;
  reason: string;
  policy_ref: string;
  evaluated_at: string;
}
export interface PlanStepRecord extends BaseRecord {
  plan: ID;
  matter: ID;
  key: string;
  seq: number;
  title: string;
  description: string;
  capability: string;
  params: Record<string, unknown>;
  depends_on: string[];
  risk_class: RiskClass;
  policy_decision: PolicyDecision | null;
  requires_approval: boolean;
  status: StepStatus;
  progress: number;
  progress_note: string;
  output: Record<string, unknown> | null;
  started_at: string;
  finished_at: string;
  heartbeat_at: string;
  attempts: number;
  idempotency_key: string;
  error: string;
  cost_usd: number;
  approval: ID;
}

export type Severity = 'high' | 'medium' | 'low';
export type IssueStatus = 'open' | 'needs_judgment' | 'resolved' | 'accepted' | 'dismissed' | 'superseded';
export interface Reading { label: string; reading: string; consequence: string; support?: string }
export interface CouncilReview { verdict: 'confirmed' | 'revised' | 'disputed'; note: string; model: string }
export interface IssueRecord extends BaseRecord {
  matter: ID;
  source: ID;
  plan: ID;
  step: ID;
  key: string;
  topic: string;
  title: string;
  description: string;
  severity: Severity;
  status: IssueStatus;
  consent_required: 'yes' | 'no' | 'ambiguous' | 'n_a';
  counterparty: string;
  section: string;
  playbook_ref: string;
  playbook_position: string;
  deviation: string;
  recommendation: string;
  action_required: string;
  readings: Reading[] | null;
  council: CouncilReview | null;
  change: 'new' | 'changed' | 'unchanged' | '';
  change_note: string;
  verified: boolean;
  resolution: string;
  resolved_by: ID;
  resolved_at: string;
  assignee: ID;
  /** Tiered verification results, e.g. checks.jev = calibrated support check. */
  checks?: {
    jev?: {
      model: string;
      supports?: { choice: string; probabilities?: Record<string, number>; confidence?: number };
      consent?: { choice: string; probabilities?: Record<string, number>; confidence?: number };
      escalate: boolean;
      reason: string;
      cost?: number;
    };
  } | null;
}

export type AuthorityType = 'client_document' | 'firm_precedent' | 'primary_authority' | 'persuasive_authority' | 'secondary_source' | 'model_inference';
export const AUTHORITY_LABEL: Record<AuthorityType, string> = {
  get client_document() { return `${terms().Matter} evidence`; },
  firm_precedent: 'Firm precedent',
  primary_authority: 'Primary authority',
  persuasive_authority: 'Persuasive authority',
  secondary_source: 'Secondary source',
  model_inference: 'Nyaya Setu inference',
};
export interface EvidenceRecord extends BaseRecord {
  matter: ID;
  issue: ID;
  work_product: ID;
  source: ID;
  source_hash: string;
  version: string;
  locator: string;
  page: number;
  quote: string;
  start: number;
  end: number;
  match: 'exact' | 'normalized' | 'fuzzy' | 'unverified';
  authority_type: AuthorityType;
  citation: string;
  url: string;
  court: string;
  note: string;
  verified: boolean;
  human_reviewed: boolean;
  reviewed_by: ID;
  reviewed_at: string;
}

export type WorkProductKind = 'diligence_memo' | 'consent_matrix' | 'issue_register' | 'review_pack' | 'email_draft' | 'closing_checklist' | 'research_note' | 'change_report' | 'tabular_review' | 'closure_report' | 'lessons_learned' | 'hearing_bundle' | 'other';
export interface WorkProductRecord extends BaseRecord {
  matter: ID;
  kind: WorkProductKind;
  title: string;
  status: 'draft' | 'in_review' | 'approved' | 'delivered' | 'superseded';
  version: number;
  content: string;            // markdown; citations as [[E:<evidenceId>]]
  data: any;
  file: string;               // .docx
  content_hash: string;
  plan: ID;
  step: ID;
  citations_total: number;
  citations_verified: number;
  author: 'lisa' | 'user';
  approved_by: ID;
  approved_at: string;
}

export interface ApprovalRecord extends BaseRecord {
  matter: ID;
  plan: ID;
  step: ID;
  work_product: ID;
  action: string;
  risk_class: RiskClass;
  title: string;
  summary: string;
  reason: string;
  policy: string;
  payload: { to?: string[]; cc?: string[]; subject?: string; body?: string; [k: string]: unknown };
  basis_count: number;
  unresolved_count: number;
  status: 'pending' | 'approved' | 'rejected' | 'returned' | 'expired';
  required_role: 'partner' | 'associate' | 'any';
  decided_by: ID;
  decided_at: string;
  decision_note: string;
  payload_hash: string;
}

export interface DeadlineRecord extends BaseRecord {
  matter: ID;
  title: string;
  due: string;
  due_text: string;
  kind: 'signing' | 'closing' | 'internal' | 'regulatory' | 'contractual' | 'condition' | 'hearing' | 'filing' | 'other';
  status: 'open' | 'met' | 'missed' | 'waived';
  source: ID;
  note: string;
  created_by_lisa: boolean;
  /** Where the date came from; anything but manual is unconfirmed until verified_by is set. */
  origin?: 'manual' | 'extracted' | 'email' | 'hearing_note' | 'calendar' | 'causelist' | 'hearing_update' | 'closing' | '';
  verified_by?: ID;
  verified_at?: string;
  court?: string;
  assignee?: ID;
  all_day?: boolean;
  reminders_sent?: string[] | null;
  /** From a High Court cause list (origin causelist): hall, item (serial) number and bench. */
  court_hall?: string;
  item_no?: string;
  bench?: string[] | null;
  /** Outcomes recorded for a hearing (lib/os/journey.ts HEARING_OUTCOMES ids). */
  outcome?: string[] | null;
  updated_by?: ID;
  /** Computed deadlines (closing): false until the advocate confirms the date. */
  confirmed?: boolean;
  /** The rules-table id that produced it. */
  rule?: string;
}

export interface Citation { evidence?: ID; source?: ID; locator?: string; quote?: string; label?: string; verified?: boolean }
export interface MessageRecord extends BaseRecord {
  matter: ID;
  role: 'user' | 'lisa';
  content: string;            // markdown with [[E:id]] / [[S:sourceId|§x]] citation tokens
  citations: Citation[] | null;
  actions: { label: string; href?: string; kind?: string }[] | null;
  status: 'pending' | 'running' | 'complete' | 'failed';
  user: ID;
  error: string;
  cost_usd: number;
  attachments?: MessageAttachment[] | null;
}

export interface MessageAttachment { source: ID; name: string; size: number; mime?: string }

export interface MemoryRecord extends BaseRecord {
  firm: ID;
  scope: 'firm' | 'matter';
  matter: ID;
  text: string;
  kind: 'preference' | 'standard' | 'fact' | 'knowledge_card' | '';
  origin: 'manual' | 'lisa' | '';
  status: 'active' | 'suggested' | '';
  source_message: string;
  created_by: ID;
  /** Knowledge cards: the full card, the closed matter it came from, and what the redaction pass removed. */
  body?: string;
  source_matter?: ID;
  card?: KnowledgeCard | null;
  approved_by?: ID;
}

export interface OutboxRecord extends BaseRecord {
  matter: ID;
  approval: ID;
  channel: 'email';
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  status: 'queued' | 'sent' | 'failed';
  sent_at: string;
  approved_by: ID;
  note: string;
}

export interface EventRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  actor_type: 'user' | 'lisa' | 'system' | 'integration';
  actor: ID;
  actor_label: string;
  type: string;
  summary: string;
  detail: Record<string, unknown> | null;
  resource_type: string;
  resource_id: string;
  policy: Record<string, unknown> | null;
  model: string;
  cost_usd: number;
  tokens_in: number;
  tokens_out: number;
  request_hash: string;
  result_hash: string;
  prev_hash: string;
  hash: string;
  region: string;
}

export interface ComplianceControlRecord extends BaseRecord {
  firm: ID;
  control_id: string;
  domain: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  requirement: string;
  target: string;
  verification: string;
  owner: string;
  status: 'Not Started' | 'In Progress' | 'Implemented' | 'Verified' | 'Not Applicable';
  evidence: string;
  source_url: string;
  check: { automated: boolean; passed?: boolean; detail?: string; checked_at?: string } | null;
}

export interface PlaybookRecord extends BaseRecord {
  firm: ID;
  name: string;
  practice: string;
  description: string;
  content: string;
  positions: { topic: string; preferred: string; fallback: string; escalate: string; severity: Severity }[];
  owner: string;
  effective_date: string;
}

export interface EvaluationRecord extends BaseRecord {
  firm: ID;
  name: string;
  dataset: string;
  model: string;
  metrics: Record<string, number | string>;
  results: unknown;
  run_at: string;
  notes: string;
}

// ── Lawyer workflow (docs/v5/LAWYER-WORKFLOW-PLAN.md) ──────────────────────

export interface KnowledgeCard { title?: string; jurisdiction?: string; court?: string; decided?: string; practice?: string; limitations?: string; redactions?: string[] }

export interface ClosureState {
  status: 'checklist' | 'drafting' | 'review' | 'closed' | 'reopened';
  checks: Record<string, boolean>;
  note?: string;
  started_by?: ID;
  started_at?: string;
  job?: ID;
  work_products?: { report?: ID; lessons?: ID };
  card?: ID;
  error?: string;
  reopened_at?: string;
  reopened_by?: ID;
}

export type ProposalChange = 'add_deadline' | 'update_deadline' | 'add_task' | 'attach_source' | 'link_event' | 'link_email' | 'update_status' | 'add_note' | 'publish_knowledge';
export interface ProposalRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  user: ID;
  source_kind: 'email' | 'hearing_note' | 'closure' | 'calendar' | 'voice' | 'system';
  source_id: string;
  change: ProposalChange;
  title: string;
  payload: Record<string, any>;
  payload_hash: string;
  rationale: string;
  evidence: { quote: string; source?: string; locator?: string }[] | null;
  confidence: number;
  required_role: 'any' | 'associate' | 'partner' | '';
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'failed';
  decided_by: ID;
  decided_at: string;
  result: Record<string, any> | null;
  error: string;
}

export interface ConnectorRecord extends BaseRecord {
  firm: ID;
  user: ID;
  vendor: 'google' | 'microsoft';
  account_email: string;
  features: ('mail' | 'calendar' | 'calendar_write' | 'drive')[];
  scope: string;
  status: 'active' | 'needs_reconnect' | 'error' | 'disconnected';
  last_error: string;
  mail_since: string;
  last_mail_sync: string;
  next_mail_sync: string;
  last_cal_sync: string;
  next_cal_sync: string;
  settings: { backfill_days?: number } | null;
  connected_at: string;
}

export type InboxCategory = 'new_lead' | 'existing_matter' | 'court_or_registry' | 'opposing_counsel' | 'internal' | 'spam_or_phishing' | 'newsletter' | 'other' | 'unclassified';
export interface InboxCandidate { matter: ID; name?: string; score: number; reasons: string[] }
export interface InboxAttachment { id: string; name: string; size: number; mime: string; risky?: string }
export interface InboxRead { summary?: string[]; requests?: string[]; deadlines?: { title: string; due_text: string; due?: string }[]; reply?: string; injection_warning?: string; at?: string; draft_id?: string; draft_url?: string }
export interface InboxItemRecord extends BaseRecord {
  firm: ID;
  user: ID;
  connector: ID;
  vendor: 'google' | 'microsoft';
  message_id: string;
  internet_id: string;
  thread_id: string;
  from_email: string;
  from_name: string;
  to: string[] | null;
  cc: string[] | null;
  subject: string;
  snippet: string;
  received_at: string;
  attachments: InboxAttachment[] | null;
  web_link: string;
  signals: { rule: string; detail?: string }[] | null;
  category: InboxCategory | '';
  urgency: number;
  needs_reply: boolean;
  decision: { model?: string; probabilities?: Record<string, Record<string, number>>; cost?: number; skipped?: string } | null;
  candidates: InboxCandidate[] | null;
  matter: ID;
  queue: 'leads' | 'matters' | 'quarantine' | 'other' | '';
  status: 'new' | 'reviewed' | 'imported' | 'rejected' | 'archived';
  triaged_by: 'pending' | 'rules' | 'model' | 'lawyer' | '';
  quarantine_reason: string;
  read: InboxRead | null;
  decided_by: ID;
}

export interface LeadRecord extends BaseRecord {
  firm: ID;
  user: ID;
  inbox_item: ID;
  name: string;
  email: string;
  phone: string;
  summary: string;
  status: 'new' | 'info_requested' | 'converted' | 'rejected';
  converted_matter: ID;
  note: string;
}

export interface ContactRecord extends BaseRecord {
  firm: ID;
  email: string;
  name: string;
  role: 'client' | 'opposing_counsel' | 'co_counsel' | 'court' | 'colleague' | 'other' | '';
  matters: ID[];
  verified: boolean;
  muted_by: ID[];
}

export interface CalendarEventRecord extends BaseRecord {
  firm: ID;
  user: ID;
  connector: ID;
  provider_id: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  location: string;
  meeting_url: string;
  web_link: string;
  attendees: number;
  status: 'confirmed' | 'tentative' | 'cancelled' | '';
  busy: boolean;
  private: boolean;
  matter: ID;
  suggested_matter: ID;
  match: { reasons?: string[]; score?: number } | null;
}

export interface TaskRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  title: string;
  detail: string;
  assignee: ID;
  created_by: ID;
  due: string;
  status: 'open' | 'done' | 'cancelled';
  priority: 'high' | 'normal' | 'low' | '';
  origin: 'manual' | 'hearing_note' | 'email' | 'closure' | 'voice' | 'calendar' | '';
  origin_id: string;
  approved_by: ID;
  done_at: string;
}

export interface HearingNoteRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  user: ID;
  hearing: ID;
  held_on: string;
  text: string;
  origin: 'typed' | 'dictated' | 'voice' | 'phone' | '';
  status: 'saved' | 'extracting' | 'extracted' | 'failed';
  extracted: { outcome?: string; next_date?: string; proposals?: number } | null;
  error: string;
}

export interface BriefItem { kind: 'hearing' | 'deadline' | 'task' | 'approval' | 'proposal' | 'email' | 'event' | 'change' | 'stalled'; title: string; when?: string; allDay?: boolean; matter?: ID; href: string; note?: string }
export interface BriefRecord extends BaseRecord {
  firm: ID;
  user: ID;
  kind: 'morning' | 'evening' | 'on_demand';
  for_date: string;
  items: BriefItem[] | null;
  text: string;
  model: string;
  cost_usd: number;
  delivered: string[] | null;
}

export interface ScheduleRecord extends BaseRecord {
  firm: ID;
  user: ID;
  kind: 'brief_morning' | 'brief_evening' | 'deadline_reminders';
  enabled: boolean;
  at: string;
  tz: string;
  weekdays: number[] | null;
  channels: ('app' | 'email')[] | null;
  last_run: string;
  next_run: string;
}

export interface LisaJobRecord extends BaseRecord {
  firm: ID;
  user: ID;
  matter: ID;
  kind: 'hearing_extract' | 'closure_draft' | 'hearing_prep' | 'email_read' | 'brief' | 'conversation_process' | 'journey_backfill';
  ref: string;
  input: Record<string, any> | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  output: Record<string, any> | null;
  error: string;
  cost_usd: number;
  finished_at: string;
}

// ── Conversations: listening mode and conversational intake (India pilot) ──

export type SpeakerRole = 'advocate' | 'client' | 'other';

/** One diarized piece of speech. `start`/`end` are seconds from the start of the conversation. */
export interface ConversationSegment { i: number; speaker: string; role: SpeakerRole | ''; start: number; end: number; text: string; lang: string }
/**
 * A voice in the conversation. `role` is absent until Nyaya Setu (or the lawyer) sets
 * it (a voice renamed during recording). `name` is shown only when
 * `name_confidence >= NAME_SHOWN_CONFIDENCE` (0.8) or the lawyer set it
 * (`edited`). `edited`: the lawyer changed the role or name; Nyaya Setu keeps both as
 * set (it fills a missing role).
 */
export interface ConversationSpeaker { label: string; role?: SpeakerRole; name?: string; name_confidence?: number; confidence: number; edited?: boolean }
export interface ConversationMatch { matter: ID; score: number; reasons: string[]; name?: string; number?: string }
/** A near match offered when `match` is null (weak or ambiguous): top 3 with score >= 0.5, in `extraction.candidates`. */
export interface ConversationCandidate { matter: ID; score: number; reasons: string[]; name: string; number: string }
export interface ConversationGap {
  id: string; field: string; question: string; question_client: string; why: string;
  answered: boolean; answer: string; quote: string; source: string;
}
export interface ConversationAudio { source?: ID; file: string; seconds: number; seq?: number; error?: string }

/** `discarded`: the lawyer chose not to file it (the data is kept); restorable for 24 hours (RESTORE_WINDOW_MS). */
export type ConversationStatus = 'recording' | 'processing' | 'ready' | 'filed' | 'failed' | 'discarded';

/** `sending` is shown by the phone and web from their own upload queue; the server writes the rest. */
export type ConversationStage = 'sending' | 'transcribing' | 'understanding' | 'matching' | 'gaps' | 'done' | 'failed';
export interface ConversationProgress { stage: ConversationStage; pct: number; eta_seconds: number | null; updated: string }

export type SuggestionState = 'open' | 'asked' | 'dismissed';
/** "What did I miss?": a question the advocate has not asked yet, with why it matters. */
export interface ConversationSuggestion { id: string; question: string; why: string; state: SuggestionState }

export interface ConversationRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  started_by: ID;
  mode: 'listening' | 'interactive';
  status: ConversationStatus;
  languages: string[] | null;
  segments: ConversationSegment[] | null;
  speakers: ConversationSpeaker[] | null;
  summary: string;
  /** The intake result (fields, parties, facts, dates, questions) plus court, case_type, case_numbers[], client_phone, client_language, candidates[]. */
  extraction: Record<string, any> | null;
  match: ConversationMatch | null;
  gaps: ConversationGap[] | null;
  audio: ConversationAudio[] | null;
  files: string[];
  /** The transcript source on the matter once filed. */
  source: ID;
  error: string;
  /** Set on Discard (cleared on Restore). */
  discarded_at?: string;
  discarded_by?: ID;
  /** The status before Discard (recording, ready or failed): Restore goes back to it. */
  prev_status?: string;
  progress?: ConversationProgress | null;
  suggestions?: ConversationSuggestion[] | null;
  /** When the last suggestion model call started (one per 20 s). */
  suggestions_at?: string;
}

// ── Client calls: Nyaya Setu calls a client for missing facts (India pilot) ──

/** `cancelled` by the advocate; older rows closed as `failed` with a summary starting "Cancelled". */
export type ClientCallStatus = 'queued' | 'calling' | 'completed' | 'no_answer' | 'rescheduled' | 'failed' | 'cancelled';
/** A question the advocate approved for the call (from conversations.gaps or the request). */
export interface ClientCallGap { id: string; field: string; question: string; why: string; conversation: string }
/** `unknown`: the client did not know, so the gap stays open. */
export interface ClientCallAnswer { gap_id: string; answer: string; quote: string; unknown?: boolean; at: string }

export interface ClientCallRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  client: ID;
  contact: ID;
  phone: string;
  language: ClientLanguage;
  requested_by: ID;
  gaps: ClientCallGap[] | null;
  status: ClientCallStatus;
  scheduled_for: string;
  /** Tries in the current round (reset on retry and on reschedule). */
  attempts: number;
  next_attempt_at?: string;
  transcript: { speaker: 'lisa' | 'client'; text: string }[] | null;
  answers: ClientCallAnswer[] | null;
  summary: string;
  /** One recording per attempt. */
  audio: string[];
  plivo_call: string;
  cost_usd: number;
  notify_advocate: 'push' | 'call' | '';
}

// ── India pilot round 2: the case journey and rich notes ───────────────────

export type MatterEventKind = 'opened' | 'intake' | 'conversation' | 'client_call' | 'filing' | 'hearing_listed' | 'hearing_outcome' | 'next_date' | 'adjourned_suggested' | 'order' | 'judgment' | 'deadline_set' | 'closed' | 'reopened' | 'note' | 'portal' | 'other';
export interface MatterEventRefs { conversation?: ID; client_call?: ID; deadline?: ID; causelist_item?: ID; note?: ID; source?: ID; hearing_note?: ID; browser_task?: ID; ack?: ID }
export interface MatterEventRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  date: string;
  kind: MatterEventKind;
  title: string;
  detail: string;
  source: 'lawyer' | 'causelist' | 'court_site' | 'lisa' | 'system';
  status: 'confirmed' | 'suggested' | 'dismissed';
  actor: ID;
  refs: MatterEventRefs | null;
  /** Kind-specific: outcomes[], next_date, court_hall, item_no, bench. */
  data: Record<string, unknown> | null;
  history: { at: string; by: ID; before: { date: string; title: string; detail: string; data: Record<string, unknown> | null; status: string } }[] | null;
  dedupe: string;
}

export interface MatterNoteRecord extends BaseRecord {
  firm: ID;
  matter: ID;
  author: ID;
  updated_by: ID;
  kind: 'note' | 'hearing' | 'idea';
  title: string;
  /** Markdown; attachments referenced as attachment:<stored filename>. */
  body: string;
  files: string[];
  pinned: boolean;
  hearing: ID;
  held_on: string;
  outcomes: string[] | null;
  next_date: string;
  deleted_at: string;
  deleted_by: ID;
  /** The hearing_notes row Nyaya Setu read for proposals (hide it from the notes list: this note is it). */
  hearing_note: ID;
}
