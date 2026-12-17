import type { Matter } from '../matter.js';

export interface Step {
  id: string; plan: string; matter: string; key: string; seq: number; title: string; description: string;
  capability: string; params: any; depends_on: string[]; risk_class: number; status: string; progress: number;
  output: any; attempts: number; approval: string; idempotency_key: string; requires_approval: boolean;
}
export interface Plan {
  id: string; matter: string; kind: string; objective: string; status: string; summary: string; cost_usd: number;
  requested_by: string; approved_by: string;
}

export interface StepCtx {
  step: Step;
  plan: Plan;
  matter: Matter;
  firm: any;
  signal: AbortSignal;
  progress(pct: number, note: string): Promise<void>;
  /** Record a model call against the step/plan cost + audit trail. */
  metered(r: { model: string; costUsd: number; tokensIn: number; tokensOut: number; requestHash: string; resultHash: string; ms: number }, purpose: string, resource?: { type: string; id: string }): Promise<void>;
  /** Outputs of completed dependency steps, keyed by step key. */
  deps: Record<string, any>;
}

export interface StepResult {
  output: Record<string, unknown>;
  /** Default 'completed'. 'waiting_judgment' parks the step until judgments resolve. */
  status?: 'completed' | 'waiting_judgment';
  summary?: string;
}

export type Handler = (ctx: StepCtx) => Promise<StepResult>;
