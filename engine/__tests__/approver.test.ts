import { describe, it, expect } from 'vitest';
import { approvalProblem } from '../src/approver.js';

const matter = { firm: 'f1', team: ['p1', 'a1', 'w1'], walled_users: ['w1'] };
const partner = { id: 'p1', firm: 'f1', role: 'partner' };
const granted = { status: 'approved', decided_by: 'p1', required_role: 'partner', payload_hash: 'h' };

describe('engine re-checks who approved', () => {
  it('accepts a partner on the team', () => {
    expect(approvalProblem(granted, partner, matter, { needsHash: true })).toBeNull();
  });
  it('refuses an approval that is not granted or names no approver', () => {
    expect(approvalProblem({ ...granted, status: 'pending' }, partner, matter)).toMatch(/No granted/);
    expect(approvalProblem({ ...granted, decided_by: '' }, partner, matter)).toMatch(/no approver/);
    expect(approvalProblem(granted, null, matter)).toMatch(/no approver/);
  });
  it('refuses approvers off the team, walled, disabled, in another firm or without the role', () => {
    expect(approvalProblem({ ...granted, decided_by: 'x1' }, { id: 'x1', firm: 'f1', role: 'partner' }, matter)).toMatch(/not on this matter team/);
    expect(approvalProblem({ ...granted, decided_by: 'w1' }, { id: 'w1', firm: 'f1', role: 'partner' }, matter)).toMatch(/ethical wall/);
    expect(approvalProblem(granted, { ...partner, disabled: true }, matter)).toMatch(/disabled/);
    expect(approvalProblem(granted, { ...partner, firm: 'f2' }, matter)).toMatch(/not in this firm/);
    expect(approvalProblem({ ...granted, decided_by: 'a1' }, { id: 'a1', firm: 'f1', role: 'associate' }, matter)).toMatch(/partner/);
    expect(approvalProblem({ ...granted, decided_by: 'a1', required_role: 'any' }, { id: 'a1', firm: 'f1', role: 'associate' }, matter)).toBeNull();
  });
  it('requires a payload hash for an external email', () => {
    expect(approvalProblem({ ...granted, payload_hash: '' }, partner, matter, { needsHash: true })).toMatch(/payload hash/);
  });
});
