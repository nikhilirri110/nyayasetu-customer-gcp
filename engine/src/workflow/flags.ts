// The lawyer workflow switches, as the engine reads them (the app's list is
// lib/os/workflow.ts). Off unless a firm admin turned them on.
import { db } from '../pb.js';

export type WorkflowFlag = 'email_triage' | 'calendar' | 'daily_brief' | 'hearing_capture' | 'closure_workflow' | 'knowledge_cards';

const cache = new Map<string, { at: number; firm: any }>();

export async function firmRecord(id: string): Promise<any | null> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 30_000) return hit.firm;
  const firm = await (await db()).collection('firms').getOne(id).catch(() => null);
  cache.set(id, { at: Date.now(), firm });
  return firm;
}

export const flagOn = (firm: any, flag: WorkflowFlag) => firm?.settings?.model_policy?.[flag] === true;
/** Decision models (OpenRouter, ZDR) may see this firm's text: the Calibrated decision checks switch, on unless turned off. */
export const decisionsAllowed = (firm: any) => firm?.settings?.model_policy?.decision_checks !== false;
/** Suspended or cancelled firms get no background work. */
export const firmLive = (firm: any) => !!firm && firm.status !== 'suspended' && firm.status !== 'cancelled';

export async function firmFlag(firmId: string, flag: WorkflowFlag): Promise<boolean> {
  const firm = await firmRecord(firmId);
  return firmLive(firm) && flagOn(firm, flag);
}
