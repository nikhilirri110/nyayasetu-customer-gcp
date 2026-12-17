// The engine re-checks a granted approval before acting on it, with the app's
// rules (app/api/os/approvals/[id]): the approver is in the firm, active, on the
// matter team, not behind an ethical wall, and has the required role. The app is
// not the only writer of `approvals`, so "status = approved" alone is not enough.
import { db } from './pb.js';

type Approval = { status?: string; decided_by?: string; required_role?: string; payload_hash?: string };
type Approver = { id: string; firm: string; role: string; disabled?: boolean } | null;
type MatterTeam = { firm: string; team?: string[]; walled_users?: string[] };

/** Why this approval may not be acted on, or null when it may. */
export function approvalProblem(a: Approval, approver: Approver, matter: MatterTeam, opts: { needsHash?: boolean } = {}): string | null {
  if (a.status !== 'approved') return 'No granted approval.';
  if (!a.decided_by || !approver || approver.id !== a.decided_by) return 'The approval names no approver.';
  if (approver.disabled) return 'The approver account is disabled.';
  if (approver.firm !== matter.firm) return 'The approver is not in this firm.';
  if ((matter.walled_users || []).includes(approver.id)) return 'The approver is screened from this matter by an ethical wall.';
  if (!(matter.team || []).includes(approver.id)) return 'The approver is not on this matter team.';
  if (a.required_role === 'partner' && approver.role !== 'partner') return 'This action needs a partner\'s approval.';
  if (opts.needsHash && !a.payload_hash) return 'The approval has no payload hash, so what was approved cannot be proven.';
  return null;
}

/** Loads the approver and the matter's team, then approvalProblem. Throws when it may not be acted on. */
export async function assertApproval(a: Approval, matterId: string, opts: { needsHash?: boolean } = {}): Promise<void> {
  const pb = await db();
  const [approver, matter] = await Promise.all([
    a.decided_by ? pb.collection('users').getOne<any>(a.decided_by, { fields: 'id,firm,role,disabled' }).catch(() => null) : Promise.resolve(null),
    pb.collection('matters').getOne<any>(matterId, { fields: 'firm,team,walled_users' }),
  ]);
  const problem = approvalProblem(a, approver, matter, opts);
  if (problem) throw new Error(`${problem} Refusing to act.`);
}
