// POST /api/os/matters/:id/followups { kind, action: open | done | drop, deadline?, note? } -> { ok, followups, deadline? }
// The follow-ups after a result (spec section 8): caveat, compliance watch,
// contempt, execution, originals, bail pending appeal, sureties. `open` sets
// one up as a deadline (origin closing, rule "followup:<rule>"): on Nyaya Setu's
// computed date (unconfirmed) or on `deadline` (YYYY-MM-DD, the advocate's own
// date, confirmed). A follow-up keeps its reminders after the matter closes.
// `done` marks its deadline met, `drop` waives it. Matter team.
import { z } from 'zod';
import { audit, handle, HttpError, jsonBody, requireMatter } from '@/lib/os/server';
import { computeFollowups, day, FOLLOWUP_KINDS, LISA_CALC_LABEL, type CopyLike } from '@/lib/os/limitation-rules';
import { addMatterEvent, dueAt, followupRule, followupsFor, outcomeOf, todayIn, type ClosingMatter, type Followup } from '@/lib/os/closing';

const Body = z.object({
  kind: z.enum(FOLLOWUP_KINDS as [string, ...string[]]),
  action: z.enum(['open', 'done', 'drop']),
  deadline: z.string().trim().max(40).optional(),
  note: z.string().trim().max(2000).optional(),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { user, pb, matter } = await requireMatter(req, id);
  const b = Body.parse(await jsonBody(req));
  const m = matter as unknown as ClosingMatter;
  const outcome = outcomeOf(m);
  if (!outcome) throw new HttpError(409, 'Record the result first.');
  const kind = b.kind as Followup['kind'];
  const today = todayIn((user as any).timezone || undefined);
  const list: Followup[] = [...(m.followups || [])];
  const i = list.findIndex((f) => f.kind === kind);
  const cur: Followup | null = i >= 0 ? list[i] : null;
  const now = new Date().toISOString();
  let deadline: any = null;

  if (b.action === 'open') {
    const { rule, offered } = followupRule(kind, computeFollowups(m, outcome, m.certified_copy as CopyLike, { today }));
    const own = b.deadline ? day(b.deadline) : null;
    if (b.deadline && !own) throw new HttpError(400, 'That date is not valid.');
    const due = own || offered?.due || null;
    if (!due) throw new HttpError(400, 'Add the date for this follow-up.');
    const fields = {
      title: rule.title.slice(0, 500), due: dueAt(due), due_text: own ? 'Date set by the advocate' : `${LISA_CALC_LABEL}`, kind: 'other', status: 'open',
      note: `${rule.detail} Source: ${rule.source}.${b.note ? ` ${b.note}` : ''}`.slice(0, 2000), confirmed: !!own, reminders_sent: [],
      ...(own ? { verified_by: user.id, verified_at: now } : {}),
    };
    const existing = cur?.deadline ? await pb.collection('deadlines').getOne<any>(cur.deadline).catch(() => null) : null;
    deadline = existing && existing.matter === matter.id
      ? await pb.collection('deadlines').update(existing.id, fields)
      : await pb.collection('deadlines').create({ matter: matter.id, created_by_lisa: !own, origin: 'closing', rule: `followup:${rule.id}`, all_day: true, ...fields });
    const next: Followup = { kind, status: 'open', rule: rule.id, deadline: deadline.id, due, ...(b.note ? { note: b.note } : {}), by: user.id, at: now };
    if (cur) list[i] = next; else list.push(next);
    await addMatterEvent(pb, {
      firm: matter.firm, matter: matter.id, date: due, kind: 'deadline_set', title: rule.title, detail: own ? `Date set by ${user.name}.` : `${LISA_CALC_LABEL}.`,
      source: own ? 'lawyer' : 'lisa', status: own ? 'confirmed' : 'suggested', actor: user.id, refs: { deadline: deadline.id }, data: { followup: kind, rule: rule.id }, dedupe: `deadline:${deadline.id}`,
    });
  } else {
    if (!cur) throw new HttpError(404, 'That follow-up is not set up.');
    const status: Followup['status'] = b.action === 'done' ? 'done' : 'dropped';
    list[i] = { ...cur, status, ...(b.note ? { note: b.note } : {}), by: user.id, at: now };
    if (cur.deadline) {
      const d = await pb.collection('deadlines').getOne<any>(cur.deadline).catch(() => null);
      if (d && d.matter === matter.id) deadline = await pb.collection('deadlines').update(d.id, { status: b.action === 'done' ? 'met' : 'waived' });
    }
  }
  await pb.collection('matters').update(matter.id, { followups: list });
  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: 'matter.followup', summary: `${user.name} ${b.action === 'open' ? 'set up' : b.action === 'done' ? 'completed' : 'dropped'} the ${kind.replace('_', ' ')} follow-up on ${matter.name}`.slice(0, 500),
    resourceType: 'matter', resourceId: matter.id, detail: { kind, action: b.action, deadline: deadline?.id || '' },
  });
  return Response.json({ ok: true, followups: followupsFor({ ...m, followups: list }, today), ...(deadline ? { deadline } : {}) });
});
