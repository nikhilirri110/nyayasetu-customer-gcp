import 'package:councilgpt_os/data/approval_display.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

// The cases of the web's __tests__/approval-display.test.ts, so the phone and
// the web describe an approval the same way.

Approval email(Object? to, {String action = 'email.send_external', String status = 'pending', int unresolved = 0}) => Approval.fromRecord(
  RecordModel.fromJson({
    'id': 'a1',
    'action': action,
    'status': status,
    'payload': {'to': to},
    'unresolved_count': unresolved,
  }),
);

void main() {
  group('recipient detection', () {
    for (final s in ['counsel@ashfordkeane.com', 'Jane Doe <jane.doe@bakerbotts.com>', 'j.smith@firm.co.uk', 'legal@examplelaw.com']) {
      test('accepts a plausible address: $s', () {
        expect(isPlausibleEmail(s), isTrue);
        expect(isPlaceholderRecipient(s), isFalse);
      });
    }

    for (final s in [
      '', '   ', '-', '—', 'tbd', 'TBD', 'n/a', '[recipient]', '<email>', '{{to}}', '[Counterparty counsel email]',
      'recipient@firm.com', 'someone@example.com', 'jane@example.org', 'x@acme.test', 'a@b', 'not an email', 'jane@', '@firm.com',
      'Jane <>', 'counsel@firm.invalid',
    ]) {
      test('treats "$s" as a placeholder', () => expect(isPlaceholderRecipient(s), isTrue));
    }

    test('treats null as a placeholder', () => expect(isPlaceholderRecipient(null), isTrue));

    test('classifies lists', () {
      expect(recipientState(null).status, RecipientStatus.missing);
      expect(recipientState([]).status, RecipientStatus.missing);
      expect(recipientState(['', '-', '[recipient]']).status, RecipientStatus.missing);
      expect(recipientState(['a@firm.com', 'b@firm.com']).status, RecipientStatus.ok);
      final mixed = recipientState(['a@firm.com', 'tbd']);
      expect(mixed.status, RecipientStatus.invalid);
      expect(mixed.valid, ['a@firm.com']);
      expect(mixed.invalid, ['tbd']);
    });

    test('splits an editable recipients field', () {
      expect(splitRecipients('a@x.com, b@y.com;\n c@z.com ,'), ['a@x.com', 'b@y.com', 'c@z.com']);
    });
  });

  group('approvalReadiness', () {
    test('marks an external email without a usable recipient as incomplete', () {
      for (final to in [null, <String>[], ['-'], ['<email>'], ['someone@example.com']]) {
        final r = approvalReadiness(email(to));
        expect(r.state, ApprovalState.needsRecipient);
        expect(r.label, 'Needs a recipient');
        expect(r.tone, ReadinessTone.blocked);
      }
    });

    test('asks to fix a list that mixes real and placeholder recipients', () {
      final r = approvalReadiness(email(['a@firm.com', 'tbd']));
      expect(r.state, ApprovalState.needsRecipient);
      expect(r.label, 'Fix recipients');
    });

    test('never describes a pending approval as ready to send', () {
      final r = approvalReadiness(email(['counsel@firm.com']));
      expect(r.state, ApprovalState.awaitingDecision);
      expect(r.label.toLowerCase(), isNot(contains('send')));
    });

    test('mentions unresolved issues', () {
      expect(approvalReadiness(email(['counsel@firm.com'], unresolved: 2)).detail, contains('2 unresolved issues'));
      expect(approvalReadiness(email(['counsel@firm.com'], unresolved: 1)).detail, contains('1 unresolved issue '));
    });

    test('ignores recipients for non-email actions and decided approvals', () {
      expect(approvalReadiness(email(<String>[], action: 'workproduct.approve')).state, ApprovalState.awaitingDecision);
      expect(approvalReadiness(email(<String>[], status: 'approved')).state, ApprovalState.decided);
    });
  });

  group('labels', () {
    test('keeps existing action labels', () {
      expect(actionLabel('email.send_external'), 'Send an email outside the firm');
      expect(actionLabel('workproduct.approve'), 'Sign off final work product');
      expect(actionLabel('unknown.cap'), 'unknown.cap');
      expect(actionLabel('memo.draft'), 'Draft memo');
    });

    test('distinguishes sending from signing off', () {
      expect(approvalKind('email.send_external'), ApprovalKind.externalSend);
      expect(approvalKind('workproduct.approve'), ApprovalKind.signoff);
      expect(approveCopy('email.send_external').button.toLowerCase(), contains('send'));
      expect(approveCopy('workproduct.approve').button.toLowerCase(), isNot(contains('send')));
      expect(approveCopy('workproduct.approve').consequence, contains('Nothing is sent'));
    });

    test('mirrors the server role rule', () {
      expect(canRoleApprove(RequiredRole.partner, Role.associate), isFalse);
      expect(canRoleApprove(RequiredRole.partner, Role.partner), isTrue);
      expect(canRoleApprove(RequiredRole.associate, Role.paralegal), isTrue);
      expect(canRoleApprove(RequiredRole.any, null), isTrue);
    });

    test('names the required reviewer', () {
      expect(requiredRoleLabel(RequiredRole.partner), 'Partner');
      expect(requiredRoleLabel(RequiredRole.associate, lawyer: 'advocate'), 'Advocate');
      expect(requiredRoleLabel(RequiredRole.any), 'Any attorney');
    });

    test('risk badge words match the web', () {
      expect(riskBadgeLabel(RiskClass.readOnly), 'C0 · Read-only');
      expect(riskBadgeLabel(RiskClass.externalCommunication), 'C3 · External');
      expect(riskBadgeLabel(RiskClass.legallyConsequential), 'C4 · Consequential');
      expect(riskBadgeLabel(RiskClass.unknown), 'C-1 · Unknown');
    });
  });
}
