import { describe, expect, it } from 'vitest';
import {
  actionLabel, approvalKind, approvalReadiness, approveCopy, canRoleApprove, isPlaceholderRecipient,
  isPlausibleEmail, recipientState, requiredRoleLabel, splitRecipients,
} from '@/lib/os/approval-display';

const email = (to: unknown, extra: Record<string, unknown> = {}) => ({
  action: 'email.send_external', status: 'pending' as const, payload: { to: to as string[] }, unresolved_count: 0, ...extra,
});

describe('recipient detection', () => {
  it.each([
    'counsel@ashfordkeane.com', 'Jane Doe <jane.doe@bakerbotts.com>', 'j.smith@firm.co.uk', 'legal@examplelaw.com',
  ])('accepts a plausible address: %s', (s) => {
    expect(isPlausibleEmail(s)).toBe(true);
    expect(isPlaceholderRecipient(s)).toBe(false);
  });

  it.each([
    '', '   ', '-', '\u2014', 'tbd', 'TBD', 'n/a', '[recipient]', '<email>', '{{to}}', '[Counterparty counsel email]',
    'recipient@firm.com', 'someone@example.com', 'jane@example.org', 'x@acme.test', 'a@b', 'not an email', 'jane@', '@firm.com',
    'Jane <>', 'counsel@firm.invalid',
  ])('treats %j as a placeholder', (s) => {
    expect(isPlaceholderRecipient(s)).toBe(true);
  });

  it('treats non-strings as placeholders', () => {
    expect(isPlaceholderRecipient(undefined)).toBe(true);
    expect(isPlaceholderRecipient(null)).toBe(true);
  });

  it('classifies lists', () => {
    expect(recipientState(undefined).status).toBe('missing');
    expect(recipientState([]).status).toBe('missing');
    expect(recipientState(['', '-', '[recipient]']).status).toBe('missing');
    expect(recipientState(['a@firm.com', 'b@firm.com']).status).toBe('ok');
    const mixed = recipientState(['a@firm.com', 'tbd']);
    expect(mixed.status).toBe('invalid');
    expect(mixed.valid).toEqual(['a@firm.com']);
    expect(mixed.invalid).toEqual(['tbd']);
  });

  it('splits an editable recipients field', () => {
    expect(splitRecipients('a@x.com, b@y.com;\n c@z.com ,')).toEqual(['a@x.com', 'b@y.com', 'c@z.com']);
  });
});

describe('approvalReadiness', () => {
  it('marks an external email without a usable recipient as incomplete', () => {
    for (const to of [undefined, [], ['-'], ['<email>'], ['someone@example.com']]) {
      const r = approvalReadiness(email(to));
      expect(r.state).toBe('needs_recipient');
      expect(r.label).toBe('Needs a recipient');
    }
  });

  it('asks to fix a list that mixes real and placeholder recipients', () => {
    const r = approvalReadiness(email(['a@firm.com', 'tbd']));
    expect(r.state).toBe('needs_recipient');
    expect(r.label).toBe('Fix recipients');
  });

  it('never describes a pending approval as ready to send', () => {
    const r = approvalReadiness(email(['counsel@firm.com']));
    expect(r.state).toBe('awaiting_decision');
    expect(r.label.toLowerCase()).not.toContain('send');
  });

  it('mentions unresolved issues', () => {
    expect(approvalReadiness(email(['counsel@firm.com'], { unresolved_count: 2 })).detail).toMatch(/2 unresolved issues/);
    expect(approvalReadiness(email(['counsel@firm.com'], { unresolved_count: 1 })).detail).toMatch(/1 unresolved issue /);
  });

  it('ignores recipients for non-email actions and decided approvals', () => {
    expect(approvalReadiness({ action: 'workproduct.approve', status: 'pending', payload: {}, unresolved_count: 0 }).state).toBe('awaiting_decision');
    expect(approvalReadiness({ ...email([]), status: 'approved' }).state).toBe('decided');
  });
});

describe('labels', () => {
  it('keeps existing action labels', () => {
    expect(actionLabel('email.send_external')).toBe('Send an email outside the firm');
    expect(actionLabel('workproduct.approve')).toBe('Sign off final work product');
    expect(actionLabel('unknown.cap')).toBe('unknown.cap');
  });

  it('distinguishes sending from signing off', () => {
    expect(approvalKind('email.send_external')).toBe('external_send');
    expect(approvalKind('workproduct.approve')).toBe('signoff');
    expect(approveCopy('email.send_external').button).toMatch(/send/i);
    expect(approveCopy('workproduct.approve').button).not.toMatch(/send/i);
    expect(approveCopy('workproduct.approve').consequence).toMatch(/Nothing is sent/);
  });

  it('mirrors the server role rule', () => {
    expect(canRoleApprove('partner', 'associate')).toBe(false);
    expect(canRoleApprove('partner', 'partner')).toBe(true);
    expect(canRoleApprove('associate', 'paralegal')).toBe(true);
    expect(canRoleApprove('any', undefined)).toBe(true);
  });

  it('names the required reviewer', () => {
    expect(requiredRoleLabel('partner')).toBe('Partner');
    expect(requiredRoleLabel('associate', 'advocate')).toBe('Advocate');
    expect(requiredRoleLabel('any')).toBe('Any attorney');
  });
});
