// New-matter draft state, validation and the policy explanation that mirrors
// the engine's deterministic policy (engine/src/policy.ts).
import type { ClientAIPolicy, ExecutionPolicy, FirmRecord } from '@/lib/os/types';
import { MODEL_CAPABILITIES } from '@/components/os/admin/registry-data';
import { terms, country, lawyerWord } from '@/lib/os/country';
import { normaliseCaseNumber } from '@/lib/os/causelist';
import type { NarrativeResult } from '@/lib/os/types-pilot';

export interface DraftFile { key: string; file: File; path: string; folder: string; origin?: 'intake' }

export interface Draft {
  clientMode: 'existing' | 'new';
  clientId: string;
  clientName: string;
  name: string;
  number: string;
  practice: string;
  matterType: string;
  jurisdictions: string[];
  region: 'US' | 'IN';
  classification: 'privileged_confidential' | 'confidential' | 'internal';
  playbook: string;
  team: string[];
  walled: string[];
  responsiblePartner: string;
  files: DraftFile[];
  ai: ClientAIPolicy;
  exec: ExecutionPolicy;
  objective: string;
  targetDate: string;
  /** India: what Nyaya Setu heard in the account of the case, editable on the review step. */
  courtCode: '' | 'TSHC' | 'APHC' | 'other';
  /** One or more case numbers, separated by commas or new lines. */
  caseNumbers: string;
  cnr: string;
  clientPhone: string;
  clientLanguage: '' | 'te' | 'hi' | 'en';
  deal: { buyer: string; target: string; seller: string; price: string; structure: string; signing_date: string; cc_name: string; cc_firm: string; cc_email: string };
}

/** Today in the browser's own time zone, not UTC. */
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export function emptyDraft(): Draft {
  const c = country();
  return {
    // The India pilot is advocates in court: litigation first there.
    clientMode: 'existing', clientId: '', clientName: '', name: '', number: '', practice: c.code === 'IN' ? 'Litigation' : 'Corporate / M&A', matterType: c.code === 'IN' ? 'Writ petition' : 'Buy-side acquisition',
    jurisdictions: [], region: c.code, classification: 'privileged_confidential', playbook: '',
    team: [], walled: [], responsiblePartner: '', files: [],
    ai: { ai_permitted: 'yes', permitted_uses: ['Document review and extraction', `First drafts for ${lawyerWord()} review`], prohibited_uses: ['Model training on client data', `Sending anything outside the firm without ${lawyerWord()} approval`], vendor_restrictions: 'Approved providers only; zero data retention', residency: c.defaultResidency, consent_reference: 'Firm engagement terms', responsible_attorney: '', effective_date: today() },
    exec: { class_0: 'automatic', class_1: 'automatic', class_2: 'automatic', class_3: 'approval', class_4: 'blocked' },
    objective: '', targetDate: '',
    courtCode: '', caseNumbers: '', cnr: '', clientPhone: '', clientLanguage: '',
    deal: { buyer: '', target: '', seller: '', price: '', structure: '', signing_date: '', cc_name: '', cc_firm: '', cc_email: '' },
  };
}

// Lists follow the deployment's country (lib/os/country.ts). Functions, not
// constants: the browser learns the country when the (os) layout renders.
export const practices = () => country().practices;
export const matterTypes = () => country().matterTypes;
export const jurisdictionSuggestions = () => country().jurisdictions;
export const residencyOptions = () => country().residencyOptions;
export const CLASSIFICATION_LABEL: Record<Draft['classification'], string> = { privileged_confidential: 'Privileged & confidential', confidential: 'Confidential', internal: 'Internal' };
export const permittedUses = () => ['Document review and extraction', `First drafts for ${lawyerWord()} review`, 'Deadline tracking', 'Legal research with verified authority', 'Internal summaries', 'Correspondence drafts'];
export const prohibitedUses = () => ['Model training on client data', `Sending anything outside the firm without ${lawyerWord()} approval`, 'Cross-border processing', 'Use of third-party (non-Claude) models', 'Processing personal data of employees'];

export const STEPS = [
  { key: 'identity', get label() { return `${terms().Matter} identity`; }, short: 'Client, number, jurisdictions' },
  { key: 'people', label: 'People & ethical walls', short: 'Team, partner, screened users' },
  { key: 'sources', label: 'Data sources', short: 'Data room upload, connectors' },
  { key: 'execution', label: 'Execution policy', short: 'What Nyaya Setu may do unaided' },
  { key: 'objective', label: 'Objective', short: 'The outcome Nyaya Setu works toward' },
] as const;

/** Every step the lawyer sees in the rail, the review page last. Counts derive from this. */
export const ALL_STEPS = [...STEPS, { key: 'review', label: 'Review & open', short: 'Confirm before anything is created' }] as const;

export type Errors = Record<string, string>;

/** Index of a step by key (steps are rendered and validated by key, not position). */
export const stepIndex = (key: (typeof STEPS)[number]['key']) => STEPS.findIndex((s) => s.key === key);

export function validate(step: number, d: Draft): Errors {
  const e: Errors = {};
  const key = STEPS[step]?.key;
  if (key === 'identity') {
    if (d.clientMode === 'existing' && !d.clientId) e.client = 'Choose a client, or add a new one.';
    if (d.clientMode === 'new' && d.clientName.trim().length < 2) e.client = 'Enter the client’s legal name.';
    if (d.name.trim().length < 2) e.name = `Name the ${terms().matter}.`;
    if (!d.number.trim()) e.number = `A ${terms().matterNumber} is required for billing and the audit trail.`;
    if (!d.jurisdictions.length) e.jurisdictions = 'Add at least one governing jurisdiction.';
  }
  if (key === 'people') {
    if (!d.responsiblePartner) e.partner = 'Name the responsible partner. Partner-level approvals route to them.';
  }
  if (key === 'objective') {
    if (d.deal.cc_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.deal.cc_email)) e.cc_email = 'That email address doesn’t look right.';
  }
  return e;
}

export interface PolicyConsequence { tone: 'ok' | 'judgment' | 'blocked'; title: string; body: string }

/** Mirror of engine/src/policy.ts decide(): what will actually happen on this matter. */
export function explainPolicy(d: Pick<Draft, 'ai' | 'region'>, firm?: FirmRecord | null): PolicyConsequence[] {
  const out: PolicyConsequence[] = [];
  const modelSteps = MODEL_CAPABILITIES.map((c) => c.verb.toLowerCase()).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  const processing = ((firm?.settings?.model_policy as any)?.processing_region as string) || 'US';
  const firmSingle = !!firm?.settings?.residency?.single_region;
  const single = firmSingle || /single[- ]region/i.test(d.ai.residency || '');
  
  if (d.ai.ai_permitted === 'no') {
    out.push({ tone: 'blocked', title: 'Model steps are blocked', body: `The client does not permit generative AI. Nyaya Setu can still index, verify and route work deterministically, but every model step (${modelSteps}) is refused on this ${terms().matter} and recorded in the audit trail.` });
  } else if (d.ai.ai_permitted === 'conditional') {
    out.push({ tone: 'judgment', title: 'Conditional permission', body: 'Nyaya Setu proceeds within the permitted uses below. Anything outside them should be removed from the plan when you review it. Nyaya Setu proposes, the team approves the plan before it runs.' });
  } else {
    out.push({ tone: 'ok', title: 'Generative AI permitted', body: 'Nyaya Setu may use approved models for the permitted uses. Every output is labeled as Nyaya Setu-prepared until a lawyer reviews it.' });
  }

  const name = (r: string) => r === 'IN' ? 'India' : r === 'US' ? 'the United States' : r;
  if (single && d.region !== processing) {
    out.push({ tone: 'blocked', title: `${d.region === 'IN' ? 'India' : d.region} single-region: model steps fail closed`, body: `${terms().Matter} data must stay in ${name(d.region)}. No approved model processes there yet, so Nyaya Setu's model steps will fail closed until an in-region model is approved. Nothing is routed cross-border.` });
  } else if (single) {
    out.push({ tone: 'ok', title: 'Single-region processing', body: `All model processing stays in ${name(processing)}. No global or cross-region routing.` });
  } else if (d.region !== processing) {
    out.push({ tone: 'judgment', title: `Processed in ${name(processing)}`, body: `Approved models for this firm run in ${name(processing)} with zero data retention. If the client contract${d.region === 'IN' ? ' or the DPDP Act' : ''} requires in-country processing, choose “${d.region === 'IN' ? 'India' : 'United States'} single-region” so Nyaya Setu fails closed instead.` });
  } else {
    out.push({ tone: 'ok', title: `Processed in ${name(processing)}`, body: 'Approved models run in-region with zero data retention.' });
  }

  if (d.ai.prohibited_uses.some((p) => /third-party|non-claude/i.test(p))) {
    out.push({ tone: 'judgment', title: 'Third-party models prohibited', body: `Ask your administrator to disable the independent Council reviewer and decision checks for this client, or remove the restriction. The firm-level toggles apply to all ${terms().matters}.` });
  }
  return out;
}


// ─── India: court, case numbers and how to reach the client ─────────────────

export const splitCaseNumbers = (s: string): string[] => s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);

/**
 * What Nyaya Setu heard that the form has no step for. Only fills a field the lawyer
 * has not typed; the review step shows each one for editing.
 */
export function heardPatch(d: Draft, r: Pick<NarrativeResult, 'court_code' | 'case_numbers' | 'cnr' | 'client_phone' | 'client_language'>): Partial<Draft> {
  const patch: Partial<Draft> = {};
  if (!d.courtCode && r.court_code) patch.courtCode = r.court_code;
  if (!d.caseNumbers.trim() && r.case_numbers?.length) patch.caseNumbers = r.case_numbers.join(', ');
  if (!d.cnr && r.cnr) patch.cnr = r.cnr;
  if (!d.clientPhone && r.client_phone) patch.clientPhone = r.client_phone;
  if (!d.clientLanguage && r.client_language) patch.clientLanguage = r.client_language;
  return patch;
}

/** Problems with the India fields, by field; shown on the review step and block opening the matter. */
export function heardErrors(d: Draft): Errors {
  const e: Errors = {};
  const bad = splitCaseNumbers(d.caseNumbers).filter((n) => !normaliseCaseNumber(n));
  if (bad.length) e.caseNumbers = `"${bad[0].slice(0, 40)}" is not a case number. Write it like W.P. No. 1234 of 2026.`;
  if (splitCaseNumbers(d.caseNumbers).length > 20) e.caseNumbers = 'At most 20 case numbers.';
  const digits = d.clientPhone.replace(/\D/g, '');
  if (d.clientPhone.trim() && (digits.length < 8 || digits.length > 15 || /[^\d\s()+-]/.test(d.clientPhone))) e.clientPhone = 'Give the phone number with the country code, e.g. +91 98765 43210.';
  return e;
}

/** The India fields of POST /api/os/matters; empty ones are left out. */
export function heardBody(d: Draft) {
  const caseNumbers = splitCaseNumbers(d.caseNumbers);
  return {
    ...(d.courtCode ? { court_code: d.courtCode } : {}),
    ...(caseNumbers.length ? { case_numbers: caseNumbers } : {}),
    ...(d.cnr.trim() ? { cnr: d.cnr.trim() } : {}),
    ...(d.clientPhone.trim() ? { client_phone: d.clientPhone.trim() } : {}),
    ...(d.clientLanguage ? { client_language: d.clientLanguage } : {}),
  };
}

/** Whether the review step shows the India block: on the India site, or when something was heard. */
export const hasHeard = (d: Draft) => !!(d.courtCode || d.caseNumbers.trim() || d.cnr || d.clientPhone || d.clientLanguage);
