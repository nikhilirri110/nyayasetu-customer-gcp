// The lawyer workflow features (docs/v5/LAWYER-WORKFLOW-PLAN.md): each is a
// firm switch in Admin, Model governance, OFF unless an admin turns it on, so
// a firm that has not opted in sees Nyaya Setu exactly as before. The engine
// reads the same keys (engine/src/workflow/flags.ts).
import { terms } from '@/lib/os/country';

export const WORKFLOW_FLAGS = ['email_triage', 'calendar', 'daily_brief', 'hearing_capture', 'closure_workflow', 'knowledge_cards'] as const;
export type WorkflowFlag = (typeof WORKFLOW_FLAGS)[number];

export const WORKFLOW_LABEL: Record<WorkflowFlag, string> = {
  email_triage: 'Email triage',
  calendar: 'Calendar',
  daily_brief: 'Daily brief and reminders',
  hearing_capture: 'Hearing notes',
  get closure_workflow() { return `${terms().Matter} closure`; },
  knowledge_cards: 'Knowledge cards',
};

/** One line each, for the platform owner's firm page. */
export const WORKFLOW_HINT: Record<WorkflowFlag, string> = {
  get email_triage() { return `Lawyers connect their own mailbox; Nyaya Setu sorts new mail into leads, ${terms().matter} mail and quarantine.`; },
  calendar: 'Lawyers connect their own calendar; one calendar with hearings, deadlines, tasks and clashes.',
  daily_brief: 'Morning and end-of-day brief, and reminders before hearings and filing deadlines.',
  hearing_capture: 'Hearing notes become proposed dates, directions and tasks.',
  get closure_workflow() { return `Closing a ${terms().matter} is a checklist with a closure report and lessons learned.`; },
  get knowledge_cards() { return `Closed ${terms().matters} suggest anonymised lessons for the whole firm, after approval.`; },
};

type FirmLike = object | null | undefined;

export function workflowOn(firm: FirmLike, flag: WorkflowFlag): boolean {
  return (firm as any)?.settings?.model_policy?.[flag] === true;
}

/** Decision models (OpenRouter, ZDR) are allowed for this firm: the Calibrated decision checks switch, on unless turned off. */
export function decisionModelsOn(firm: FirmLike): boolean {
  return (firm as any)?.settings?.model_policy?.decision_checks !== false;
}
