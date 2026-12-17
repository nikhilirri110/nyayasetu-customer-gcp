import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ApprovalSummary } from '@/components/os/approvals/approval-summary';
import type { ApprovalRecord } from '@/lib/os/types';

const base: ApprovalRecord = {
  id: 'ap1', created: '2026-09-29 10:00:00.000Z', updated: '2026-09-29 10:00:00.000Z', collectionId: '', collectionName: 'approvals',
  matter: 'm1', plan: '', step: '', work_product: '', action: 'email.send_external', risk_class: 3, title: 'Send external email: consents',
  summary: '', reason: '', policy: '', payload: { to: ['counsel@firm.com'] }, basis_count: 4, unresolved_count: 2, status: 'pending',
  required_role: 'partner', decided_by: '', decided_at: '', decision_note: '', payload_hash: '',
} as ApprovalRecord;

const html = (a: Partial<ApprovalRecord>, role = 'associate') =>
  renderToStaticMarkup(<ApprovalSummary approval={{ ...base, ...a } as ApprovalRecord} matterName="Project Falcon" userRole={role} href="/approvals?id=ap1" />);

describe('ApprovalSummary', () => {
  it('is one link labelled Review, never Approve', () => {
    const out = html({});
    expect(out.match(/<a /g)?.length).toBe(1);
    expect(out).toContain('href="/approvals?id=ap1"');
    expect(out).toContain('Review');
    expect(out).not.toMatch(/Approve/);
    expect(out).not.toMatch(/<button/);
  });

  it('shows the facts', () => {
    const out = html({});
    expect(out).toContain('Project Falcon');
    expect(out).toContain('counsel@firm.com');
    expect(out).toContain('4 verified sources');
    expect(out).toContain('2 unresolved issues');
    expect(out).toContain('Reviewer: Partner (not you)');
  });

  it('flags a missing recipient', () => {
    for (const to of [[], ['-'], ['[recipient]']]) {
      const out = html({ payload: { to } });
      expect(out).toContain('Recipient required');
      expect(out).toContain('Needs a recipient');
    }
  });

  it('does not say "not you" to a partner', () => {
    expect(html({}, 'partner')).not.toContain('(not you)');
  });
});
