// GET  /api/os/matters/:id/outcome -> { outcome, certified_copy, client_instruction, followups, filing_numbers, remedies, deadlines, rules_version }
//   each remedy: { rule, remedy, forum, days, from, safe_date, outer_date, ..., deadline (id), confirmed, status, due }
//   (the screens read the remedies here after a reload: the deadline keeps only the safe date as `due`)
// POST /api/os/matters/:id/outcome
//   { disposal, result, decided_on, court?, bench?, our_side?, summary?, judgment_source?, case_type?, court_level? }
//   -> { ok, outcome, remedies, followups, deadlines }
// Records how the case ended (spec section 8). If lost or partly lost, Nyaya Setu
// lists the remedies that fit with their safe and outer dates and creates a
// deadline for each (origin closing, confirmed: false until the advocate
// confirms it). If won or partly won, the follow-ups are offered (each one a
// tap on /followups). Matter team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { CASE_TYPES, COURT_LEVELS, DISPOSAL_LABELS, DISPOSALS, RESULTS, RULES_VERSION, day } from '@/lib/os/limitation-rules';
import { OUR_SIDE_IDS } from '@/lib/os/round2-wire';
import { addMatterEvent, followupsFor, outcomeOf, remediesFor, remediesWithDeadlines, syncRemedyDeadlines, todayIn, type ClosingMatter, type Outcome } from '@/lib/os/closing';
import { terms } from '@/lib/os/country';

const Body = z.object({
  disposal: z.enum(DISPOSALS),
  result: z.enum(RESULTS),
  decided_on: z.string().trim().max(40),
  court: z.string().trim().max(300).optional(),
  bench: z.string().trim().max(500).optional(),
  our_side: z.enum(OUR_SIDE_IDS as [string, ...string[]]).optional(),
  summary: z.string().trim().max(2000).optional(),
  judgment_source: z.string().regex(/^[a-z0-9]{1,30}$/).optional(),
  case_type: z.enum(CASE_TYPES).optional(),
  court_level: z.enum(COURT_LEVELS).optional(),
});

const RESULT_WORDS = { won: 'won', lost: 'lost', partly_won: 'partly won', neither: 'neither won nor lost' } as const;

async function closingDeadlines(pb: any, matter: string) {
  return pb.collection('deadlines').getFullList({ filter: pb.filter('matter = {:m} && origin = "closing"', { m: matter }), sort: 'due' });
}

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const m = matter as unknown as ClosingMatter;
  const deadlines = await closingDeadlines(pb, m.id);
  return Response.json({
    outcome: outcomeOf(m), certified_copy: m.certified_copy || null, client_instruction: m.client_instruction || null,
    followups: followupsFor(m, todayIn((user as any).timezone || undefined)), filing_numbers: m.filing_numbers || [],
    remedies: remediesWithDeadlines(remediesFor(m), deadlines), deadlines, rules_version: RULES_VERSION,
  });
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  if (matter.status === 'archived') throw new HttpError(409, `Restore the ${terms().matter} from the archive first`);
  const b = Body.parse(await jsonBody(req));
  const decided = day(b.decided_on);
  if (!decided) throw new HttpError(400, 'Add the date of the judgment or order.');
  const today = todayIn((user as any).timezone || undefined);
  if (decided > today) throw new HttpError(400, 'The date of the judgment cannot be in the future.');
  if (b.judgment_source) {
    const s = await pb.collection('sources').getOne<any>(b.judgment_source).catch(() => null);
    if (!s || s.matter !== matter.id) throw new HttpError(400, `That judgment is not a document on this ${terms().matter}.`);
  }
  const outcome: Outcome = {
    disposal: b.disposal, result: b.result, decided_on: decided,
    ...(b.court ? { court: b.court } : {}), ...(b.bench ? { bench: b.bench } : {}), ...(b.our_side ? { our_side: b.our_side } : {}),
    ...(b.summary ? { summary: b.summary } : {}), ...(b.judgment_source ? { judgment_source: b.judgment_source } : {}),
    ...(b.case_type ? { case_type: b.case_type } : {}), ...(b.court_level ? { court_level: b.court_level } : {}),
    recorded_by: user.id, recorded_at: new Date().toISOString(),
  };
  await pb.collection('matters').update(matter.id, { outcome });
  const m = { ...(matter as unknown as ClosingMatter), outcome };
  const remedies = remediesFor(m);
  const deadlines = await syncRemedyDeadlines(pb, m, remedies, user.id);
  const followups = followupsFor(m, today);
  const label = DISPOSAL_LABELS[b.disposal];
  await addMatterEvent(pb, {
    firm: matter.firm, matter: matter.id, date: decided, kind: 'judgment', title: `${label}: ${RESULT_WORDS[b.result]}`,
    detail: [b.court, b.bench, b.summary].filter(Boolean).join('. '), source: 'lawyer', status: 'confirmed', actor: user.id,
    refs: b.judgment_source ? { source: b.judgment_source } : {}, data: { disposal: b.disposal, result: b.result, our_side: b.our_side || '', remedies: remedies.map((r) => r.rule) },
    dedupe: `judgment:${decided}`,
  });
  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'matter.outcome', summary: `${user.name} recorded the result of ${matter.name}: ${label}, ${RESULT_WORDS[b.result]}`.slice(0, 500),
    resourceType: 'matter', resourceId: matter.id, detail: { disposal: b.disposal, result: b.result, decided_on: decided, remedies: remedies.map((r) => r.rule) },
  });
  const all = await closingDeadlines(pb, matter.id);
  return Response.json({ ok: true, outcome, remedies: remediesWithDeadlines(remedies, all), followups, deadlines: all });
});
