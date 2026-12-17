// POST /api/os/firm — update firm model-governance toggles (admins only).
import { z } from 'zod';
import { adminPb, requireUser, audit, handle, HttpError } from '@/lib/os/server';
import { WORKFLOW_FLAGS } from '@/lib/os/workflow';
import { terms } from '@/lib/os/country';

const Body = z.object({
  decision_checks: z.boolean().optional(),      // Jev calibrated checks (OpenRouter, ZDR)
  independent_council: z.boolean().optional(),  // second model family on material issues
  voice_agent: z.boolean().optional(),          // Nyaya Setu voice (Gemini Live, US)
  knowledge_graph: z.boolean().optional(),      // matter knowledge graph
  web_browser: z.boolean().optional(),          // Nyaya Setu's browser (sites that have one)
  // Lawyer workflow (lib/os/workflow.ts)
  email_triage: z.boolean().optional(),
  calendar: z.boolean().optional(),
  daily_brief: z.boolean().optional(),
  hearing_capture: z.boolean().optional(),
  closure_workflow: z.boolean().optional(),
  knowledge_cards: z.boolean().optional(),
  single_region: z.boolean().optional(),
  push_show_matter: z.boolean().optional(),     // phone notices may carry the matter's short reference
});

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  if (user.role !== 'admin' && user.role !== 'partner') throw new HttpError(403, 'Admins and partners only');
  const b = Body.parse(await req.json());
  // Matter references in phone notices are a privacy decision for the firm's administrators alone.
  if (b.push_show_matter !== undefined && user.role !== 'admin') throw new HttpError(403, 'Only an administrator can change what phone notifications show');
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<any>(user.firm);
  const settings = { ...(firm.settings || {}) };
  settings.model_policy = { ...(settings.model_policy || {}) };
  if (b.decision_checks !== undefined) settings.model_policy.decision_checks = b.decision_checks;
  if (b.independent_council !== undefined) settings.model_policy.independent_council = b.independent_council;
  if (b.voice_agent !== undefined) settings.model_policy.voice_agent = b.voice_agent;
  if (b.knowledge_graph !== undefined) settings.model_policy.knowledge_graph = b.knowledge_graph;
  if (b.web_browser !== undefined) settings.model_policy.web_browser = b.web_browser;
  for (const k of WORKFLOW_FLAGS) if (b[k] !== undefined) settings.model_policy[k] = b[k];
  if (b.single_region !== undefined) settings.residency = { ...(settings.residency || {}), single_region: b.single_region };
  await pb.collection('firms').update(firm.id, { settings, ...(b.push_show_matter !== undefined ? { push_show_matter: b.push_show_matter } : {}) });
  const onlyPush = b.push_show_matter !== undefined && Object.keys(b).length === 1;
  const summary = onlyPush
    ? `Phone notifications ${b.push_show_matter ? 'now show' : 'no longer show'} the ${terms().matter} reference`
    : `Model governance updated: ${JSON.stringify(b)}`;
  await audit({ firm: user.firm, actor: user, type: 'policy.updated', summary, policy: b as any });
  return Response.json({ ok: true, settings });
});
