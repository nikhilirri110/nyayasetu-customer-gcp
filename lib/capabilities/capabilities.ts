import { terms } from '@/lib/os/country';

export const CAPABILITIES_GLOBAL_ID = 'capabilities';

export type CapabilityId =
  | 'lisa_os'
  | 'agent'
  | 'vault'
  | 'legal_research'
  | 'editor'
  | 'tabular_review'
  | 'workflows'
  | 'mobile_app'
  | 'voice_access'
  | 'word_addin'
  | 'outlook_addin'
  | 'intake'
  | 'portal'
  | 'monitors'
  | 'lists'
  | 'autonomous_agent'
  | 'enterprise_knowledge'
  // v4 firm tier — tenancy, retrieval and the knowledge layer.
  | 'org_admin'
  | 'ethical_walls'
  | 'matter_billback'
  | 'semantic_search'
  | 'firm_knowledge'
  | 'outcome_prediction'
  | 'counter_argument_generator'
  | 'litigation'
  | 'immigration'
  | 'personal_injury'
  | 'corporate'
  | 'compliance'
  | 'forensics'
  | 'sso_saml'
  | 'data_residency'
  | 'dms_integrations'
  | 'microsoft_365_integration'
  | 'multi_language_translation'
  | 'public_api_webhooks'
  | 'web_search'
  | 'courtlistener'
  | 'indiankanoon'
  | 'indiacode'
  | 'skills'
  | 'call_lead_qualification';

export type CapabilityStatus = 'mandatory' | 'implemented' | 'coming_soon';

export type CapabilitiesConfig = Record<CapabilityId, boolean>;

export type CapabilityDefinition = {
  id: CapabilityId;
  label: string;
  description: string;
  status: CapabilityStatus;
  category: 'Core' | 'Add-ons' | 'Research' | 'Practice Areas' | 'Enterprise' | 'Integrations';
};

export const CAPABILITY_DEFINITIONS: CapabilityDefinition[] = [
  { id: 'lisa_os', label: 'LISA aOS', description: 'Core LISA operating system shell.', status: 'mandatory', category: 'Core' },
  { id: 'agent', label: 'Agent', description: 'Main LISA assistant experience.', status: 'mandatory', category: 'Core' },
  { id: 'vault', label: 'Vault', description: 'Case files, uploads, document search, and file drawer.', status: 'mandatory', category: 'Core' },
  { id: 'portal', label: 'Portal', description: 'Main web portal access.', status: 'mandatory', category: 'Core' },
  { id: 'editor', label: 'Editor', description: 'Document editor and AI revise actions.', status: 'implemented', category: 'Add-ons' },
  { id: 'tabular_review', label: 'Tabular Review', description: 'Table review workspace and extraction runs.', status: 'implemented', category: 'Add-ons' },
  { id: 'workflows', label: 'Workflows', description: 'Workflow studio and playbook automation surface.', status: 'implemented', category: 'Add-ons' },
  { id: 'intake', label: 'Intake', description: 'Intake session capture and processing agent.', status: 'implemented', category: 'Add-ons' },
  { id: 'word_addin', label: 'Word Add-in', description: 'Ask, draft, redline, review and pull firm clauses without leaving Microsoft Word. Redlines arrive as native tracked changes.', status: 'implemented', category: 'Add-ons' },
  { id: 'mobile_app', label: 'Mobile app', description: 'Mobile API access for LISA clients.', status: 'implemented', category: 'Add-ons' },
  { id: 'multi_language_translation', label: 'Multi-language / translation', description: 'Translation features, including Word translation.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'skills', label: 'Skills', description: 'Specialized LISA agent behavior for domain document workflows.', status: 'implemented', category: 'Add-ons' },
  { id: 'legal_research', label: 'Legal Research', description: 'Legal research behavior and research-agent routing.', status: 'implemented', category: 'Research' },
  { id: 'web_search', label: 'Web search', description: 'Public web search/fetch tools for current facts.', status: 'implemented', category: 'Research' },
  { id: 'courtlistener', label: 'CourtListener', description: 'CourtListener case-law tools and case-law researcher.', status: 'implemented', category: 'Research' },
  { id: 'indiankanoon', label: 'Indian Kanoon', description: 'Indian Kanoon case-law tools and Indian case-law researcher.', status: 'implemented', category: 'Research' },
  { id: 'indiacode', label: 'India Code Verification', description: 'Cross-checks Indian statute sections against India Code (the official Ministry of Law and Justice repository) before the agent cites them.', status: 'implemented', category: 'Research' },
  { id: 'voice_access', label: 'Call / Voice access', description: 'Live voice input and transcription in the assistant composer.', status: 'implemented', category: 'Add-ons' },
  { id: 'call_lead_qualification', label: 'Call lead qualification', description: 'After a call assistant call ends, use AI to flag whether the caller is a genuine potential client based on the conversation.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'outlook_addin', label: 'Outlook Add-in', description: 'Outlook add-in access.', status: 'coming_soon', category: 'Integrations' },
  { id: 'monitors', label: 'Monitors', description: 'Automated monitoring workflows.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'lists', label: 'Lists', description: 'Shared lists and tracked work queues.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'autonomous_agent', label: 'Autonomous Agent', description: 'Long-running autonomous legal workflows.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'enterprise_knowledge', label: 'Enterprise Knowledge (RAG)', description: 'Organization knowledge retrieval.', status: 'coming_soon', category: 'Enterprise' },
  { id: 'org_admin', label: 'Firm administration', description: 'Seats, roles, practice groups, firm-wide capability and budget controls.', status: 'implemented', category: 'Enterprise' },
  { id: 'ethical_walls', label: 'Ethical walls', get description() { return `Screen named users out of a ${terms().matter} for conflicts, enforced as a deny rule after every allow path.`; }, status: 'implemented', category: 'Enterprise' },
  { id: 'matter_billback', get label() { return `${terms().Matter} cost attribution`; }, get description() { return `Per-${terms().matter}, per-client and per-practice-group AI cost, exportable for client billback.`; }, status: 'implemented', category: 'Enterprise' },
  { id: 'semantic_search', label: 'Deep vault retrieval', description: 'Passage-level semantic + keyword search across a case vault, with page-anchored citations back to the source document.', status: 'implemented', category: 'Core' },
  { id: 'firm_knowledge', label: 'Firm knowledge library', get description() { return `The firm's own precedents, clause bank and house style, retrieved across ${terms().matters} when drafting.`; }, status: 'implemented', category: 'Enterprise' },
  { id: 'outcome_prediction', label: 'Outcome prediction', description: 'Predictive case outcome models.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'counter_argument_generator', label: 'Counter-argument generator', description: 'Generate opposing argument analysis.', status: 'coming_soon', category: 'Add-ons' },
  { id: 'litigation', label: 'Litigation', description: 'Litigation-specific workflows and skills.', status: 'coming_soon', category: 'Practice Areas' },
  { id: 'immigration', label: 'Immigration', description: 'Immigration-specific workflows and skills.', status: 'coming_soon', category: 'Practice Areas' },
  { id: 'personal_injury', label: 'Personal Injury', description: 'Personal injury workflows and skills.', status: 'coming_soon', category: 'Practice Areas' },
  { id: 'corporate', label: 'Corporate', description: 'Corporate legal workflows and skills.', status: 'coming_soon', category: 'Practice Areas' },
  { id: 'compliance', label: 'Compliance', description: 'Compliance workflows and skills.', status: 'coming_soon', category: 'Practice Areas' },
  { id: 'forensics', label: 'Forensics', description: 'Forensics workflows and evidence analysis.', status: 'coming_soon', category: 'Practice Areas' },
  { id: 'sso_saml', label: 'SSO / SAML', description: 'Enterprise single sign-on.', status: 'coming_soon', category: 'Enterprise' },
  { id: 'data_residency', label: 'Data residency', description: 'Regional data residency controls.', status: 'coming_soon', category: 'Enterprise' },
  { id: 'dms_integrations', label: 'DMS integrations', description: 'Document management system integrations.', status: 'coming_soon', category: 'Integrations' },
  { id: 'microsoft_365_integration', label: 'Microsoft 365 integration', description: 'Microsoft 365 account and app integration.', status: 'coming_soon', category: 'Integrations' },
  { id: 'public_api_webhooks', label: 'Public API / webhooks', description: 'External API and webhook access.', status: 'coming_soon', category: 'Integrations' },
];

const DEFAULT_CAPABILITIES = CAPABILITY_DEFINITIONS.reduce((acc, capability) => {
  acc[capability.id] = capability.status !== 'coming_soon';
  return acc;
}, {} as CapabilitiesConfig);

export function defaultCapabilities(): CapabilitiesConfig {
  return { ...DEFAULT_CAPABILITIES, lisa_os: true, agent: true, vault: true, portal: true };
}

export function sanitizeCapabilities(raw: unknown): CapabilitiesConfig {
  const next = defaultCapabilities();
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  for (const def of CAPABILITY_DEFINITIONS) {
    if (def.status === 'mandatory') {
      next[def.id] = true;
    } else if (def.status === 'coming_soon') {
      next[def.id] = false;
    } else if (typeof source[def.id] === 'boolean') {
      next[def.id] = source[def.id] as boolean;
    }
  }
  return next;
}

export function capabilityLabel(id: CapabilityId): string {
  return CAPABILITY_DEFINITIONS.find((capability) => capability.id === id)?.label ?? id;
}

export function disabledCapabilityMessage(id: CapabilityId): string {
  return `${capabilityLabel(id)} is disabled. Contact an admin to enable this capability.`;
}
