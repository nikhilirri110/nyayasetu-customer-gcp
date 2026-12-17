import { z } from 'zod';

export const Position = z.object({
  topic: z.string().trim().min(1).max(300),
  preferred: z.string().max(5000).default(''),
  fallback: z.string().max(5000).default(''),
  escalate: z.string().max(5000).default(''),
  severity: z.enum(['high', 'medium', 'low']).default('medium'),
});
