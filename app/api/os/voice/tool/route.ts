// POST /api/os/voice/tool: matter-data tools for the Nyaya Setu voice layer.
// Runs as the signed-in lawyer through the same tool code as the MCP server
// (matter boundary, ethical walls, audit), plus the voice data policy. The
// response is short plain text because it is spoken by the voice model.
import { z } from 'zod';
import { adminPb, audit, handle, HttpError, requireUser } from '@/lib/os/server';
import { quick } from '@/lib/os/engine';
import { assertVoiceFirm, voiceMatterBlock } from '@/lib/os/voice-server';
import { queueGraphBuild } from '@/lib/os/graph-server';
import type { Caller } from '@/app/api/mcp/_lib/access';
import { callMcpTool, resolveMatter } from '@/lib/os/voice-run';
import type { FirmRecord, MatterRecord } from '@/lib/os/types';
import { serverCountry } from '@/lib/os/country';
import { scheduleCallAt } from '@/lib/os/phone/server';
import { SITE_ZONE, siteTimeToUtc } from '@/lib/os/voice-tools';
import { askFinished, askStarted, wantCall } from '@/lib/os/voice-call-when-ready';
import { matchForVoice } from '@/lib/os/voice-match';
import { runWorkflowVoiceTool, WORKFLOW_VOICE_TOOLS, type WorkflowVoiceTool } from '@/lib/os/workflow-voice';

const Body = z.object({
  name: z.enum(['match_matter', 'list_matters', 'get_matter', 'list_issues', 'ask_lisa', 'build_graph', 'schedule_call', 'call_when_ready', 'my_calendar', 'next_hearing', 'my_tasks', 'get_brief', 'add_hearing_note', 'my_email']),
  args: z.record(z.string(), z.unknown()).default({}),
});

const MAX_CHARS = 4000;
const clip = (s: string) => (s.length > MAX_CHARS ? s.slice(0, MAX_CHARS - 1) + '…' : s);
const say = (message: string, status: 'ok' | 'error' = 'ok', retryable = false) => Response.json({ status, retryable, message: clip(message) });

export const POST = handle(async (req: Request) => {
  const { user } = await requireUser(req);
  const pb = await adminPb();
  const firm = await pb.collection('firms').getOne<FirmRecord>(user.firm);
  assertVoiceFirm(firm);
  const { name, args } = Body.parse(await req.json());
  const caller: Caller = { user, scopes: ['matters:read', 'lisa:ask'], client: 'Nyaya Setu voice', tokenId: 'voice' };

  if (name === 'match_matter') return say(await matchForVoice(user, firm, args, 'navigate'));

  if (name === 'schedule_call') {
    if (args.confirmed !== true) return say('Read back the day, time and what the call is about, and get a clear yes first.', 'error');
    const country = serverCountry().code === 'IN' ? 'IN' : 'US';
    const at = siteTimeToUtc(String(args.when || ''), country);
    if (!at) return say('Give the time as YYYY-MM-DD HH:MM in the lawyer\'s time zone.', 'error');
    const about = String(args.about || '').trim().slice(0, 300);
    if (about.length < 3) return say('What should the call be about? Ask the lawyer.', 'error');
    const r = await scheduleCallAt(user, at, about);
    if (r.status !== 'ok') return say(r.message, 'error');
    const when = new Intl.DateTimeFormat('en-US', { timeZone: SITE_ZONE[country].zone, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
    await audit({ firm: user.firm, actor: user, actorType: 'integration', actorLabel: `${user.name} via Nyaya Setu voice`, type: 'phone.call_booked', summary: `Booked a call from Nyaya Setu for ${when} (${SITE_ZONE[country].label})` });
    return say(`Booked: Nyaya Setu will call their verified number on ${when} ${SITE_ZONE[country].label}, about: ${about}. Tell the lawyer in one sentence.`);
  }

  if (name === 'call_when_ready') {
    const binding = await pb.collection('phone_bindings').getFirstListItem<any>(pb.filter('user = {:u} && enabled = true && verified_at != ""', { u: user.id })).catch(() => null);
    if (!binding) return say("There is no verified phone number on this account, so Nyaya Setu cannot call. It is added in Settings, Phone line. The answer will still appear here and in the matter's Nyaya Setu tab.", 'error');
    if (!wantCall(user.id)) return say('Nyaya Setu has no answer still running for them. If they want a call at a set time, use schedule_call.', 'error');
    await audit({ firm: user.firm, actor: user, actorType: 'integration', actorLabel: `${user.name} via Nyaya Setu voice`, type: 'phone.call_booked', summary: 'Asked Nyaya Setu to call with the answer when it is ready' });
    return say("Done: as soon as Nyaya Setu's answer is ready it will phone their verified number with it, even if they close this panel. Tell them in one sentence.");
  }

  let matter: MatterRecord | null = null;
  const ref = typeof args.matter === 'string' ? args.matter.trim() : '';
  if (ref) {
    try { matter = await resolveMatter(caller, ref); } catch (err: any) {
      return say(err?.message || 'Matter not found', 'error');
    }
    const block = voiceMatterBlock(matter as any, firm);
    if (block) return say(block, 'error');
  } else if (name === 'add_hearing_note') {
    return say('Which matter? Ask the lawyer.', 'error');
  }
  if ((WORKFLOW_VOICE_TOOLS as readonly string[]).includes(name)) {
    const r = await runWorkflowVoiceTool(user, name as WorkflowVoiceTool, args, matter, 'voice');
    return Response.json({ status: 'ok', retryable: false, message: clip(r.text), ...(r.open ? { open: r.open } : {}) });
  }
  if (!matter && name !== 'list_matters' && name !== 'ask_lisa') {
    return say('Which matter? Ask the lawyer.', 'error');
  }

  // General question without a matter: straight to the engine.
  if (name === 'ask_lisa' && !matter) {
    const question = String(args.question || '').slice(0, 4000);
    if (question.length < 3) return say('What is the question?', 'error');
    let r: { answer: string } = { answer: '' };
    askStarted(user.id);
    try {
      r = await quick<{ answer: string }>('ask', user, { question, surface: 'voice' });
    } finally {
      void askFinished(user, question, r.answer || '', !!r.answer).catch(() => {});
    }
    await audit({ firm: user.firm, actor: user, actorType: 'integration', actorLabel: `${user.name} via Nyaya Setu voice`, type: 'voice.ask_lisa', summary: 'Asked Nyaya Setu a general question by voice' });
    return say(r.answer || 'Nyaya Setu had no answer.');
  }

  if (name === 'build_graph') {
    if (args.confirmed !== true) return say('Tell the lawyer it takes several minutes and has a model cost, and get a clear yes first.', 'error');
    try {
      const r = await queueGraphBuild(pb, matter!, user, ' by voice');
      return say(r.status === 'building' ? 'Nyaya Setu is already building the knowledge graph for this matter. Progress shows on the Graph tab.' : 'Nyaya Setu has started building the knowledge graph. It takes several minutes; progress shows on the Graph tab.');
    } catch (err: any) { return say(err?.message || 'Could not start the graph build.', 'error'); }
  }

  // Everything else: the MCP tool code, in process.
  const asking = name === 'ask_lisa';
  if (asking) askStarted(user.id);
  let out: { text: string; isError: boolean } | null = null;
  try {
    // ask_lisa runs Nyaya Setu's full answer path with the accuracy check: up to a few minutes.
    // It keeps running if the lawyer closes the panel; call_when_ready then phones them with it.
    out = await callMcpTool(caller, new URL(req.url).origin, name, matter ? { ...args, matter: matter.id } : args, 330_000);
    return say(out.text || 'Done.', out.isError ? 'error' : 'ok');
  } catch (err: any) {
    // A slow answer keeps running in the engine and lands in the Nyaya Setu tab: asking again would run it twice.
    if (name === 'ask_lisa' && /time(d)? ?out/i.test(String(err?.message || err))) return say("Nyaya Setu is still working on this answer. It will appear in the matter's Nyaya Setu tab when it is ready. Tell the lawyer that, offer to open the Nyaya Setu tab, and do not ask the same question again.", 'error');
    throw err;
  } finally {
    if (asking) void askFinished(user, String(args.question || ''), out?.text || '', !!out && !out.isError).catch(() => {});
  }
});
