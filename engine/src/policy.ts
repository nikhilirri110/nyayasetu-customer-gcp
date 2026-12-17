// Policy engine (plan §7.2 / §9.3). Deterministic. Decides, for a step on a
// matter, whether Nyaya Setu may execute it automatically, must stop for approval,
// or is blocked — and records why.
import { claudeRun } from './deployment.js';
import { CAP, DEFAULT_EXECUTION_POLICY, RISK_LABEL, type RiskClass } from './registry.js';
import { COUNTRY } from './country.js';

export type Rule = 'automatic' | 'approval' | 'blocked';

export interface PolicyDecision {
  risk_class: RiskClass;
  rule: Rule;
  reason: string;
  policy_ref: string;
  evaluated_at: string;
}

export interface MatterPolicyInput {
  execution_policy?: Record<string, string> | null;
  client_ai_policy?: { ai_permitted?: string; residency?: string } | null;
  region?: string;
}

export interface FirmPolicyInput {
  settings?: { residency?: { region?: string; single_region?: boolean }; model_policy?: { processing_region?: string } } | null;
}

export function decide(capability: string, matter: MatterPolicyInput, firm?: FirmPolicyInput): PolicyDecision {
  const meta = CAP[capability];
  const now = new Date().toISOString();
  if (!meta) {
    return { risk_class: 4, rule: 'blocked', reason: `Unknown capability "${capability}", not in the approved registry.`, policy_ref: 'registry', evaluated_at: now };
  }
  const risk = meta.risk;

  // Client AI permission (ABA Op. 512 — client consent record).
  const ai = matter.client_ai_policy?.ai_permitted;
  if (meta.usesModel && ai === 'no') {
    return { risk_class: risk, rule: 'blocked', reason: 'Client AI policy does not permit generative AI on this matter.', policy_ref: 'client_ai_policy.ai_permitted', evaluated_at: now };
  }

  // Residency: fail closed if the matter requires single-region processing in
  // a region our approved model endpoint does not process in.
  const single = firm?.settings?.residency?.single_region || /single[- ]region/i.test(matter.client_ai_policy?.residency || '');
  // Where Claude really runs for this deployment, not what the firm record says.
  const processing = claudeRun().region;
  if (meta.usesModel && single && matter.region && matter.region !== processing) {
    return {
      risk_class: risk,
      rule: 'blocked',
      reason: `Matter data must stay in ${matter.region}; no approved model processes in ${matter.region}. Failing closed rather than routing cross-border.`,
      policy_ref: 'residency.single_region',
      evaluated_at: now,
    };
  }

  // Some actions are approvals by definition, whatever their risk class.
  if (capability === 'workproduct.approve') {
    return { risk_class: risk, rule: 'approval', reason: 'Final work product requires sign-off by the responsible partner.', policy_ref: 'professional_supervision', evaluated_at: now };
  }

  const policy = { ...DEFAULT_EXECUTION_POLICY, ...(matter.execution_policy || {}) } as Record<string, string>;
  let rule = (policy[`class_${risk}`] as Rule) || 'approval';
  // Hard floors that matter policy cannot lower.
  if (risk === 4) rule = 'blocked';
  if (risk === 3 && rule === 'automatic') rule = 'approval';

  const reason =
    rule === 'automatic'
      ? `${RISK_LABEL[risk]}: permitted automatically under matter policy.`
      : rule === 'approval'
        ? `${RISK_LABEL[risk]}: requires named ${COUNTRY.lawyer} approval under matter policy.`
        : `${RISK_LABEL[risk]}: not permitted for Nyaya Setu to execute.`;
  return { risk_class: risk, rule, reason, policy_ref: `execution_policy.class_${risk}`, evaluated_at: now };
}
