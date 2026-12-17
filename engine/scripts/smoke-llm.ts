import { z } from 'zod';
import { llm } from '../src/llm.js';
const r = await llm({
  purpose: 'smoke', model: 'claude-sonnet-5',
  system: 'You are a precise legal analyst.',
  prompt: 'Clause: "Neither party shall undergo a Change of Control without the prior written consent of the other party." Is consent required on a stock sale of this party? Answer in the schema.',
  schema: z.object({ consent_required: z.enum(['yes','no','ambiguous']), quote: z.string(), why: z.string() }),
});
console.log(JSON.stringify({ data: r.data, cost: r.costUsd, ms: r.ms, tin: r.tokensIn, tout: r.tokensOut }, null, 1));
