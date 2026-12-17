// POST /api/os/approvals/:id — the professional-control decision.
// { decision: 'approve' | 'reject' | 'return', note?, edits?: { subject?, body?, to?, cc? } }
// Named approver, role check, payload hash bound at decision time.
import { z } from 'zod';
import { adminPb, requireMatter, audit, handle, HttpError, sha256 } from '@/lib/os/server';
import { terms } from '@/lib/os/country';

const Body = z.object({
  decision: z.enum(['approve', 'reject', 'return']),
  note: z.string().max(4000).default(''),
  edits: z.object({ subject: z.string().optional(), body: z.string().optional(), to: z.array(z.string()).optional(), cc: z.array(z.string()).optional() }).optional(),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const pb0 = await adminPb();
  const a = await pb0.collection('approvals').getOne<any>(id).catch(() => { throw new HttpError(404, 'Approval not found'); });
  const { user, pb, matter } = await requireMatter(req, a.matter);
  if (a.status !== 'pending') throw new HttpError(409, `Already ${a.status}`);
  const b = Body.parse(await req.json());
  if (b.decision === 'approve' && a.required_role === 'partner' && user.role !== 'partner') {
    throw new HttpError(403, `This action requires approval by a partner on the ${terms().matter}.`);
  }
  if (b.decision !== 'approve' && !b.note.trim() && b.decision === 'return') throw new HttpError(400, 'Tell Nyaya Setu what to change');
  let payload = a.payload || {};
  let payload_hash = a.payload_hash;
  if (b.edits && a.action === 'email.send_external') {
    payload = { ...payload, ...Object.fromEntries(Object.entries(b.edits).filter(([, v]) => v !== undefined)) };
    payload_hash = sha256(JSON.stringify({ to: payload.to, cc: payload.cc, subject: payload.subject, body: payload.body }));
  }
  const status = b.decision === 'approve' ? 'approved' : b.decision === 'reject' ? 'rejected' : 'returned';
  await pb.collection('approvals').update(a.id, { status, decided_by: user.id, decided_at: new Date().toISOString(), decision_note: b.note, payload, payload_hash });
  await audit({
    firm: user.firm, matter: matter.id, actor: user, type: `approval.${status}`,
    summary: `${user.name} ${status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'returned to Nyaya Setu'}: ${a.title}${b.note ? `: “${b.note.slice(0, 200)}”` : ''}${b.edits ? ' (edited before approval)' : ''}`,
    resourceType: 'approval', resourceId: a.id, detail: { payload_hash, risk_class: a.risk_class, action: a.action },
    policy: { rule: 'approval', policy: a.policy, approver_role: user.role },
  });
  return Response.json({ ok: true, status });
});
