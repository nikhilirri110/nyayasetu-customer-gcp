// Shapes the platform owner edits: firm profile, subscription and features.
import { z } from 'zod';
export const PLANS = ['Pilot', 'Standard', 'Enterprise'] as const;

export const FirmProfile = z.object({
  name: z.string().trim().min(2).max(200),
  offices: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  practices: z.array(z.string().trim().min(1).max(120)).max(40).default([]),
  jurisdictions: z.array(z.string().trim().min(1).max(120)).max(40).default([]),
  website: z.string().trim().max(300).default(''),
  contact_name: z.string().trim().max(300).default(''),
  contact_phone: z.string().trim().max(40).default(''),
});

export const Subscription = z.object({
  plan: z.enum(PLANS).default('Pilot'),
  status: z.enum(['trial', 'active', 'suspended', 'cancelled']).default('trial'),
  seats: z.number().int().min(1).max(500),
  trial_ends: z.string().max(40).default(''),
  renews_on: z.string().max(40).default(''),
  price_monthly: z.number().min(0).max(100_000_000).default(0),
  currency: z.enum(['INR', 'USD']).default('INR'),
  ai_budget_usd: z.number().min(0).max(1_000_000).default(0),
  billing_email: z.string().trim().max(300).default(''),
});

export const Features = z.object({
  voice_agent: z.boolean().default(true),
  independent_council: z.boolean().default(true),
  decision_checks: z.boolean().default(true),
  knowledge_graph: z.boolean().default(true),
  web_browser: z.boolean().default(false),
  // Lawyer workflow (lib/os/workflow.ts): off unless turned on.
  email_triage: z.boolean().default(false),
  calendar: z.boolean().default(false),
  daily_brief: z.boolean().default(false),
  hearing_capture: z.boolean().default(false),
  closure_workflow: z.boolean().default(false),
  knowledge_cards: z.boolean().default(false),
});

export const dateOrEmpty = (d: string) => (d ? `${d.slice(0, 10)} 12:00:00.000Z` : '');
