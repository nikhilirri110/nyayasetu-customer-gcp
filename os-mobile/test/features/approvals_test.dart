import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/approvals/approval_screen.dart';
import 'package:councilgpt_os/features/approvals/approvals_data.dart';
import 'package:councilgpt_os/features/approvals/approvals_screen.dart';
import 'package:councilgpt_os/ui/decision_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';

Map<String, dynamic> _approval(
  String id, {
  String status = 'pending',
  String action = 'email.send_external',
  String requiredRole = 'any',
  String title = 'Send the consent request to Acme',
  Map<String, Object?>? payload,
  int riskClass = 3,
  int basis = 4,
  int unresolved = 0,
  String created = '2026-10-18 11:00:00.000Z',
  String decidedBy = '',
  String decidedAt = '',
  String note = '',
  String policy = 'Class 3 needs a lawyer to approve (execution_policy.class_3)',
}) => {
  'id': id,
  'collectionName': 'approvals',
  'matter': 'm1',
  'title': title,
  'status': status,
  'action': action,
  'required_role': requiredRole,
  'risk_class': riskClass,
  'basis_count': basis,
  'unresolved_count': unresolved,
  'summary': 'Asks Acme to consent to the assignment.',
  'reason': 'The supply agreement needs consent before closing.',
  'policy': policy,
  'payload':
      payload ??
      {
        'to': ['legal@acme-corp.com'],
        'cc': <String>[],
        'subject': 'Consent to assignment',
        'body': 'Dear Acme,\n\nWe write to ask for your consent.',
      },
  'created': created,
  'updated': decidedAt.isEmpty ? created : decidedAt,
  'decided_by': decidedBy,
  'decided_at': decidedAt,
  'decision_note': note,
};

Map<String, dynamic> _matter({List<String> team = const ['u1', 'p1', 'p2'], String rp = 'p1'}) => {
  ...matterJson('m1', 'Project Carnation', number: '22-1020'),
  'team': team,
  'responsible_partner': rp,
  'classification': 'privileged_confidential',
};

List<Map<String, dynamic>> _people() => [
  {'id': 'u1', 'collectionName': 'users', 'name': 'Jordan Smith', 'role': 'partner', 'title': 'Partner'},
  {'id': 'p1', 'collectionName': 'users', 'name': 'Priya Patel', 'role': 'partner', 'title': 'Partner'},
  {'id': 'p2', 'collectionName': 'users', 'name': 'Asha Rao', 'role': 'associate', 'title': 'Associate'},
];

Map<String, dynamic> _proposal(String id, {String change = 'add_deadline', String status = 'pending', Map<String, Object?>? payload, String requiredRole = 'any'}) => {
  'id': id,
  'collectionName': 'proposals',
  'firm': 'f1',
  'matter': 'm1',
  'source_kind': 'email',
  'change': change,
  'title': 'Add the hearing on Nov 14',
  'payload': payload ?? {'title': 'Hearing on the motion', 'due': '2026-11-14', 'all_day': true},
  'rationale': 'The court notice sets the hearing.',
  'evidence': [
    {'quote': 'The motion will be heard on 14 November 2026.'},
  ],
  'required_role': requiredRole,
  'status': status,
  'created': '2026-10-18 10:00:00.000Z',
};

bool _enabled(WidgetTester tester, String label) {
  final button = tester.widget<ButtonStyleButton>(find.ancestor(of: find.text(label), matching: find.bySubtype<ButtonStyleButton>()).first);
  return button.onPressed != null;
}

Future<AppRig> _openApproval(
  WidgetTester tester,
  String id, {
  required List<Map<String, dynamic>> approvals,
  String role = 'partner',
  Future<(int, Object)> Function(dynamic req)? api,
  Stream<RecordModel>? Function(LiveRecordQuery q)? record,
}) async {
  final rig = await pumpApp(
    tester,
    role: role,
    approvals: approvals,
    matters: [_matter()],
    lists: {'users': _people()},
    size: const Size(390, 1400),
    api: api == null ? null : (req) => api(req),
    liveRecordOverride: record,
  );
  rig.router.go('/approvals/$id');
  await tester.pumpAndSettle();
  return rig;
}

List<(String, String, Object?)> _decisions(AppRig rig) => [for (final r in rig.requests) if (r.$2.startsWith('/api/os/approvals/') || r.$2.startsWith('/api/os/proposals/')) r];

void main() {
  group('detail', () {
    testWidgets('approve_is_single_flight', (tester) async {
      final answer = Completer<(int, Object)>();
      final rig = await _openApproval(
        tester,
        'a1',
        approvals: [_approval('a1', action: 'workproduct.approve', title: 'Sign off the consent memo', payload: {})],
        api: (req) => answer.future,
      );
      expect(find.byType(ApprovalScreen), findsOneWidget);
      expect(find.text('Sign off the consent memo'), findsOneWidget);

      await tester.tap(find.text('Approve sign-off'));
      await tester.pump();
      // A second tap, and a tap on Reject, while the first is in flight.
      await tester.tap(find.text('Approve sign-off'), warnIfMissed: false);
      await tester.tap(find.text('Reject'), warnIfMissed: false);
      await tester.pump();
      expect(_enabled(tester, 'Approve sign-off'), isFalse);
      expect(_enabled(tester, 'Return to Lisa'), isFalse);

      answer.complete((200, {'ok': true, 'status': 'approved'}));
      await tester.pumpAndSettle();
      final sent = _decisions(rig);
      expect(sent, hasLength(1));
      expect(sent.single.$1, 'POST');
      expect(sent.single.$2, '/api/os/approvals/a1');
      expect(jsonDecode(sent.single.$3! as String), {'decision': 'approve', 'note': ''});
      expect(find.text('Approved and recorded'), findsOneWidget);
    });

    testWidgets('stale_approval_shows_server_message_and_reloads', (tester) async {
      var opened = 0;
      final rig = await _openApproval(
        tester,
        'a1',
        approvals: [_approval('a1')],
        api: (req) async => (409, {'error': 'Already approved'}),
        record: (q) {
          if (q.collection != 'approvals') return null;
          opened++;
          // The first read is the stale copy; after the refusal the screen reads again.
          final json = opened == 1
              ? _approval('a1')
              : _approval('a1', status: 'approved', decidedBy: 'p1', decidedAt: '2026-10-18 11:30:00.000Z', note: 'Fine to send');
          return Stream.value(RecordModel.fromJson(json));
        },
      );
      expect(find.text('Approve and send'), findsOneWidget);

      await tester.tap(find.text('Approve and send'));
      await tester.pump();
      await tester.pump();
      expect(tester.takeException(), isA<ApiError>());
      await tester.pump();
      expect(find.text('Already approved'), findsOneWidget, reason: "the server's own words");
      await tester.pumpAndSettle();

      expect(_decisions(rig), hasLength(1));
      expect(opened, greaterThanOrEqualTo(2), reason: 'the approval was read again');
      // The decided state, and nothing left to press.
      expect(find.byType(DecisionBar), findsNothing);
      expect(find.textContaining('by Priya Patel, Partner'), findsOneWidget);
      expect(find.text('“Fine to send”'), findsOneWidget);
    });

    testWidgets('non_partner_cannot_decide_partner_item', (tester) async {
      final rig = await _openApproval(
        tester,
        'a1',
        role: 'associate',
        approvals: [_approval('a1', requiredRole: 'partner')],
        api: (req) async => (200, {'ok': true}),
      );
      expect(find.textContaining('Needs a partner: Jordan Smith, Priya Patel'), findsOneWidget);
      expect(find.text('Partner (not you)'), findsOneWidget);
      expect(_enabled(tester, 'Approve and send'), isFalse);
      await tester.tap(find.text('Approve and send'), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(_decisions(rig), isEmpty);
      // Like the web, they may still send it back to Lisa with a note.
      expect(_enabled(tester, 'Return to Lisa'), isTrue);
    });

    testWidgets('email_edits_sent_with_approval', (tester) async {
      final rig = await _openApproval(tester, 'a1', approvals: [_approval('a1')], api: (req) async => (200, {'ok': true}));
      expect(find.text('legal@acme-corp.com'), findsWidgets);
      expect(find.text('Dear Acme,\n\nWe write to ask for your consent.'), findsOneWidget);

      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'legal@acme-corp.com'), 'legal@acme-corp.com, gc@acme-corp.com');
      await tester.enterText(find.widgetWithText(TextField, 'Consent to assignment'), 'Consent to assignment: supply agreement');
      await tester.pump();
      expect(find.text('Edited by you'), findsOneWidget);
      expect(find.text('Approve and send (edited)'), findsOneWidget);

      await tester.tap(find.text('Approve and send (edited)'));
      await tester.pumpAndSettle();
      final sent = _decisions(rig).single;
      expect(jsonDecode(sent.$3! as String), {
        'decision': 'approve',
        'note': '',
        'edits': {
          'to': ['legal@acme-corp.com', 'gc@acme-corp.com'],
          'cc': <String>[],
          'subject': 'Consent to assignment: supply agreement',
          'body': 'Dear Acme,\n\nWe write to ask for your consent.',
        },
      });
      expect(find.text('Approved. Lisa is sending exactly this email'), findsOneWidget);
    });

    testWidgets('an email with no recipient cannot be approved until one is added', (tester) async {
      final rig = await _openApproval(
        tester,
        'a1',
        approvals: [
          _approval('a1', payload: {'to': ['[recipient]'], 'cc': <String>[], 'subject': 'Consent', 'body': 'Dear counsel,'}),
        ],
        api: (req) async => (200, {'ok': true}),
      );
      expect(find.text('Needs a recipient'), findsOneWidget);
      expect(_enabled(tester, 'Approve and send'), isFalse);
      expect(find.textContaining('Add a valid recipient'), findsOneWidget);

      await tester.tap(find.text('Add recipient'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, '[recipient]'), 'counsel@acme-corp.com');
      await tester.pump();
      expect(_enabled(tester, 'Approve and send (edited)'), isTrue);
      await tester.tap(find.text('Approve and send (edited)'));
      await tester.pumpAndSettle();
      final body = jsonDecode(_decisions(rig).single.$3! as String) as Map;
      expect((body['edits'] as Map)['to'], ['counsel@acme-corp.com']);
    });

    testWidgets('return asks what to change and sends the note; cancel sends nothing', (tester) async {
      final rig = await _openApproval(tester, 'a1', approvals: [_approval('a1')], api: (req) async => (200, {'ok': true}));
      await tester.tap(find.text('Return to Lisa'));
      await tester.pumpAndSettle();
      expect(find.text('What should Lisa change?'), findsOneWidget);
      final confirm = find.widgetWithText(FilledButton, 'Return to Lisa');
      expect(tester.widget<FilledButton>(confirm).onPressed, isNull, reason: 'a return needs a note');

      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(_decisions(rig), isEmpty);
      expect(_enabled(tester, 'Approve and send'), isTrue, reason: 'backing out leaves the bar usable');

      await tester.tap(find.text('Return to Lisa'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, 'Ask for a reply within 5 business days.');
      await tester.pump();
      await tester.tap(find.widgetWithText(FilledButton, 'Return to Lisa'));
      await tester.pumpAndSettle();
      expect(jsonDecode(_decisions(rig).single.$3! as String), {'decision': 'return', 'note': 'Ask for a reply within 5 business days.'});
      expect(find.text('Returned to Lisa with your note'), findsOneWidget);
    });

    testWidgets('the note sheet opens with nothing spinning; backing out is silent', (tester) async {
      final haptics = captureHaptics(tester);
      final rig = await _openApproval(tester, 'a1', approvals: [_approval('a1')], api: (req) async => (200, {'ok': true}));
      await tester.tap(find.text('Reject'));
      await tester.pumpAndSettle();
      expect(find.text('Reason for rejecting (optional)'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsNothing, reason: 'nothing is sent until the note is in');
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(_decisions(rig), isEmpty);
      expect(haptics, isEmpty, reason: 'backing out is not a decision');
      expect(_enabled(tester, 'Reject'), isTrue);
    });

    testWidgets('decided while editing: the decided email is shown, not the draft', (tester) async {
      var opened = 0;
      await _openApproval(
        tester,
        'a1',
        approvals: [_approval('a1')],
        api: (req) async => (409, {'error': 'Already approved'}),
        record: (q) {
          if (q.collection != 'approvals') return null;
          opened++;
          final json = opened == 1
              ? _approval('a1')
              : _approval(
                  'a1',
                  status: 'approved',
                  decidedBy: 'p1',
                  decidedAt: '2026-10-18 11:30:00.000Z',
                  payload: {
                    'to': ['legal@acme-corp.com'],
                    'cc': <String>[],
                    'subject': 'Consent to assignment (final)',
                    'body': 'The text Priya approved.',
                  },
                );
          return Stream.value(RecordModel.fromJson(json));
        },
      );
      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'Consent to assignment'), 'My own subject');
      await tester.pump();
      await tester.tap(find.text('Approve and send (edited)'));
      await tester.pump();
      await tester.pump();
      expect(tester.takeException(), isA<ApiError>());
      await tester.pumpAndSettle();
      expect(find.text('The text Priya approved.'), findsOneWidget);
      expect(find.text('Consent to assignment (final)'), findsOneWidget);
      expect(find.text('My own subject'), findsNothing);
      expect(find.byType(TextField), findsNothing);
    });

    group('Lisa redrafts while the lawyer edits', () {
      late StreamController<RecordModel> live;
      final v1 = _approval('a1');
      final v2 = _approval(
        'a1',
        payload: {
          'to': ['legal@acme-corp.com'],
          'cc': <String>[],
          'subject': 'Consent to assignment',
          'body': 'Lisa redrafted this.',
        },
      );

      Future<AppRig> open(WidgetTester tester) async {
        live = StreamController<RecordModel>.broadcast(onListen: () => live.add(RecordModel.fromJson(v1)));
        addTearDown(live.close);
        final rig = await _openApproval(
          tester,
          'a1',
          approvals: [v1],
          api: (req) async => (200, {'ok': true}),
          record: (q) => q.collection == 'approvals' ? live.stream : null,
        );
        await tester.tap(find.text('Edit'));
        await tester.pumpAndSettle();
        await tester.enterText(find.widgetWithText(TextField, 'Consent to assignment'), 'My subject');
        await tester.pump();
        live.add(RecordModel.fromJson(v2));
        await tester.pumpAndSettle();
        expect(find.text('Lisa changed this email. Review her version.'), findsOneWidget);
        expect(_enabled(tester, 'Approve and send (edited)'), isFalse, reason: 'choose a version first');
        return rig;
      }

      testWidgets("use Lisa's version: her text loads and nothing is sent as edits", (tester) async {
        final rig = await open(tester);
        await tester.tap(find.text("Use Lisa's version"));
        await tester.pumpAndSettle();
        expect(find.widgetWithText(TextField, 'Lisa redrafted this.'), findsOneWidget);
        expect(find.text('Lisa changed this email. Review her version.'), findsNothing);
        await tester.tap(find.text('Approve and send'));
        await tester.pumpAndSettle();
        expect(jsonDecode(_decisions(rig).single.$3! as String), {'decision': 'approve', 'note': ''});
      });

      testWidgets('keep mine: edits are measured against her current version', (tester) async {
        final rig = await open(tester);
        await tester.tap(find.text('Keep mine'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Approve and send (edited)'));
        await tester.pumpAndSettle();
        expect((jsonDecode(_decisions(rig).single.$3! as String) as Map)['edits'], {
          'to': ['legal@acme-corp.com'],
          'cc': <String>[],
          'subject': 'My subject',
          'body': 'Dear Acme,\n\nWe write to ask for your consent.',
        });
      });
    });

    testWidgets('discard edits puts the stored email back', (tester) async {
      final rig = await _openApproval(tester, 'a1', approvals: [_approval('a1')], api: (req) async => (200, {'ok': true}));
      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'Consent to assignment'), 'Changed');
      await tester.pump();
      await tester.tap(find.text('Discard edits'));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsNothing);
      expect(find.text('Consent to assignment'), findsOneWidget);
      await tester.tap(find.text('Approve and send'));
      await tester.pumpAndSettle();
      expect(jsonDecode(_decisions(rig).single.$3! as String), {'decision': 'approve', 'note': ''});
    });

    testWidgets('typing in the email shrinks the bar to Approve alone', (tester) async {
      await _openApproval(tester, 'a1', approvals: [_approval('a1')], api: (req) async => (200, {'ok': true}));
      expect(find.text('Approving sends this email outside the firm.'), findsOneWidget);
      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      await tester.showKeyboard(find.widgetWithText(TextField, 'Consent to assignment'));
      await tester.pumpAndSettle();
      expect(find.text('Return to Lisa'), findsNothing);
      expect(find.text('Reject'), findsNothing);
      expect(find.text('Approving sends this email outside the firm.'), findsNothing);
      expect(find.text('Approve and send'), findsOneWidget);
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
      expect(find.text('Return to Lisa'), findsOneWidget);
    });

    testWidgets('reject takes an optional reason', (tester) async {
      final rig = await _openApproval(tester, 'a1', approvals: [_approval('a1')], api: (req) async => (200, {'ok': true}));
      await tester.tap(find.text('Reject'));
      await tester.pumpAndSettle();
      expect(find.text('Reason for rejecting (optional)'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilledButton, 'Reject'));
      await tester.pumpAndSettle();
      expect(jsonDecode(_decisions(rig).single.$3! as String), {'decision': 'reject', 'note': ''});
    });

    for (final decision in ['approve', 'return', 'reject']) {
      testWidgets('$decision is felt once, when the decision is recorded', (tester) async {
        final haptics = captureHaptics(tester);
        await _openApproval(
          tester,
          'a1',
          approvals: [_approval('a1', action: 'workproduct.approve', title: 'Sign off the consent memo', payload: {})],
          api: (req) async => (200, {'ok': true}),
        );
        switch (decision) {
          case 'approve':
            await tester.tap(find.text('Approve sign-off'));
          case 'return':
            await tester.tap(find.text('Return to Lisa'));
            await tester.pumpAndSettle();
            await tester.enterText(find.byType(TextField).last, 'Shorter, please.');
            await tester.pump();
            await tester.tap(find.widgetWithText(FilledButton, 'Return to Lisa'));
          default:
            await tester.tap(find.text('Reject'));
            await tester.pumpAndSettle();
            await tester.tap(find.widgetWithText(FilledButton, 'Reject'));
        }
        await tester.pumpAndSettle();
        expect(haptics, ['HapticFeedbackType.lightImpact'], reason: decision);
      });
    }

    testWidgets('the consequence card says what, to whom, on what basis and under which rule', (tester) async {
      await _openApproval(tester, 'a1', approvals: [_approval('a1', unresolved: 2)]);
      expect(find.text('Send an email outside the firm · External communication / delivery'), findsOneWidget);
      expect(find.text('4 verified sources'), findsOneWidget);
      expect(find.text("2 still need a lawyer's judgment"), findsOneWidget);
      expect(find.text('Privileged & Confidential'), findsOneWidget);
      expect(find.text('Class 3 needs a lawyer to approve'), findsOneWidget);
      expect(find.text('Matter policy, class 3'), findsOneWidget);
      expect(find.text('Partner on the matter: Jordan Smith, Priya Patel'), findsNothing, reason: 'any lawyer may approve this one');
      expect(find.text('Any attorney on the matter'), findsOneWidget);
      expect(find.text('C3 · External'), findsOneWidget);
    });

    testWidgets('a withdrawn approval says so in place', (tester) async {
      final rig = await _openApproval(
        tester,
        'gone',
        approvals: const [],
        record: (q) => q.collection == 'approvals' ? Stream.error(const ApiError(ApiErrorKind.notFound, ApiError.notFoundMessage, status: 404)) : null,
      );
      expect(rig.location, '/approvals/gone');
      expect(find.text('This was removed'), findsOneWidget);
      expect(find.byType(DecisionBar), findsNothing);
    });
    for (final role in ['partner', 'associate']) {
      testWidgets('at the largest text the item stays readable above the buttons ($role)', (tester) async {
        await pumpApp(
          tester,
          role: role,
          approvals: [_approval('a1', requiredRole: 'partner')],
          matters: [_matter()],
          lists: {'users': _people()},
          textScale: 3.1,
          size: const Size(390, 844),
        ).then((rig) => rig.router.go('/approvals/a1'));
        await tester.pumpAndSettle();
        final bar = tester.getRect(find.byType(DecisionBar));
        expect(bar.height, lessThanOrEqualTo(844 * 0.45), reason: 'the pinned bar leaves most of the screen to the item');
        final title = tester.getRect(find.text('Send the consent request to Acme'));
        expect(title.top, lessThan(bar.top), reason: 'the title is on screen above the bar');
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('a decided email with no usable recipient states it, without the red alarm', (tester) async {
      await _openApproval(
        tester,
        'd1',
        approvals: [_approval('d1', status: 'rejected', decidedBy: 'p1', decidedAt: '2026-10-18 11:30:00.000Z', payload: {'to': <String>[], 'cc': <String>[], 'subject': 'Consent', 'body': 'Dear counsel,'})],
      );
      expect(find.text('Recipient required'), findsNothing);
      expect(find.textContaining('Not a usable address'), findsNothing);
      expect(find.text('No recipient'), findsWidgets);
    });

    testWidgets('decided elsewhere while the note was being written: nothing is sent and the note is kept', (tester) async {
      final records = StreamController<RecordModel>.broadcast();
      addTearDown(records.close);
      final rig = await _openApproval(
        tester,
        'a1',
        approvals: [_approval('a1')],
        api: (req) async => (200, {'ok': true}),
        record: (q) => q.collection == 'approvals' ? (() async* {
          yield RecordModel.fromJson(_approval('a1'));
          yield* records.stream;
        })() : null,
      );
      await tester.tap(find.text('Reject'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, 'The tone is wrong for this client.');
      await tester.pump();

      // Priya rejects it on the web while the sheet is open.
      records.add(RecordModel.fromJson(_approval('a1', status: 'rejected', decidedBy: 'p1', decidedAt: '2026-10-18 11:30:00.000Z')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Reject'));
      await tester.pumpAndSettle();

      expect(_decisions(rig), isEmpty);
      expect(find.text('Already decided'), findsOneWidget);
      expect(find.textContaining('rejected while you were writing'), findsOneWidget);
      expect(find.text('The tone is wrong for this client.'), findsOneWidget, reason: 'the note is shown so it can be copied');
      await tester.tap(find.text('Copy note'));
      await tester.pumpAndSettle();
      expect(find.text('Already decided'), findsNothing);
    });

    for (final dark in [false, true]) {
      testWidgets('detail and queue fit a small phone at text scale 2 (${dark ? 'dark' : 'light'})', (tester) async {
        final rig = await pumpApp(
          tester,
          role: 'associate',
          approvals: [
            _approval('a1', requiredRole: 'partner', unresolved: 3, payload: {'to': ['[recipient]'], 'cc': ['x@acme-corp.com'], 'subject': 'Consent', 'body': 'Dear counsel,'}),
            _approval('d1', status: 'returned', decidedBy: 'u1', decidedAt: '2026-10-18 09:00:00.000Z', note: 'Shorter, please'),
          ],
          proposals: [_proposal('pr1')],
          matters: [_matter()],
          lists: {'users': _people()},
          dark: dark,
          textScale: 2,
          size: const Size(320, 640),
        );
        rig.router.go('/approvals');
        await tester.pumpAndSettle();
        expect(find.byType(ApprovalsScreen), findsOneWidget);
        rig.router.go('/approvals/a1');
        await tester.pumpAndSettle();
        expect(find.byType(DecisionBar), findsOneWidget);
        rig.router.go('/approvals/d1');
        await tester.pumpAndSettle();
        expect(find.byType(DecisionBar), findsNothing);
      });
    }
  });

  group('queue', () {
    testWidgets('pending first, then decided, each row opens the approval', (tester) async {
      final rig = await pumpApp(
        tester,
        approvals: [
          _approval('a1', title: 'Send the consent request to Acme'),
          _approval('a2', payload: {'to': <String>[], 'subject': 'Notice', 'body': 'Hello'}, title: 'Send the notice'),
          _approval('d1', status: 'approved', title: 'Sign off the memo', action: 'workproduct.approve', decidedBy: 'u1', decidedAt: '2026-10-18 09:00:00.000Z'),
        ],
        matters: [_matter()],
        lists: {'users': _people()},
        size: const Size(390, 1400),
      );
      rig.router.go('/approvals');
      await tester.pumpAndSettle();
      expect(find.byType(ApprovalsScreen), findsOneWidget);
      expect(find.text('1 needs a recipient'), findsNothing, reason: 'the row says it; no summary repeats it');
      expect(find.text('Needs a recipient'), findsOneWidget);
      final pendingY = tester.getTopLeft(find.text('Send the consent request to Acme')).dy;
      final decidedY = tester.getTopLeft(find.text('Sign off the memo')).dy;
      expect(pendingY, lessThan(decidedY));
      expect(tester.getTopLeft(find.text('DECIDED')).dy, lessThan(decidedY));
      expect(find.text('Recipient required'), findsNothing, reason: 'the label already says it');

      await tester.tap(find.text('Send the consent request to Acme'));
      await tester.pumpAndSettle();
      expect(tester.widget<ApprovalScreen>(find.byType(ApprovalScreen)).id, 'a1');
    });

    testWidgets('no approvals says Lisa stops here', (tester) async {
      final rig = await pumpApp(tester, approvals: const []);
      rig.router.go('/approvals');
      await tester.pumpAndSettle();
      expect(find.text('No approvals'), findsOneWidget);
      expect(find.text('Lisa stops here before anything leaves the firm.'), findsOneWidget);
    });

    testWidgets('the web link /approvals?id= opens the approval', (tester) async {
      final rig = await pumpApp(tester, approvals: [_approval('a1')], matters: [_matter()]);
      rig.router.go('/approvals?id=a1');
      await tester.pumpAndSettle();
      expect(rig.location, '/approvals/a1');
    });

    testWidgets('proposed updates: ?tab=proposals, corrected date sent with the approval', (tester) async {
      final rig = await pumpApp(
        tester,
        approvals: [_approval('a1')],
        proposals: [_proposal('pr1')],
        matters: [_matter()],
        lists: {'users': _people()},
        api: (req) async => (200, {'ok': true}),
      );
      rig.router.go('/approvals?tab=proposals');
      await tester.pumpAndSettle();
      expect(find.text('Add the hearing on Nov 14'), findsOneWidget);
      expect(find.text('Send the consent request to Acme'), findsNothing, reason: 'only proposed updates in this view');

      await tester.tap(find.text('Add the hearing on Nov 14'));
      await tester.pumpAndSettle();
      expect(find.text('The motion will be heard on 14 November 2026.'), findsOneWidget);
      expect(find.text('Nov 14, 2026'), findsOneWidget);
      await tester.enterText(find.widgetWithText(TextField, 'Hearing on the motion'), 'Hearing on the motion to dismiss');
      await tester.pump();
      await tester.tap(find.text('Approve'));
      await tester.pumpAndSettle();
      final sent = _decisions(rig).single;
      expect(sent.$2, '/api/os/proposals/pr1');
      expect(jsonDecode(sent.$3! as String), {
        'action': 'approve',
        'edits': {'title': 'Hearing on the motion to dismiss'},
      });
      expect(find.text('Approved. Applied and recorded in the audit trail.'), findsOneWidget);
    });

    testWidgets('a partner-only proposal cannot be decided by an associate', (tester) async {
      final rig = await pumpApp(
        tester,
        role: 'associate',
        proposals: [_proposal('pr1', requiredRole: 'partner')],
        matters: [_matter()],
        api: (req) async => (200, {'ok': true}),
      );
      rig.router.go('/approvals?tab=proposals');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add the hearing on Nov 14'));
      await tester.pumpAndSettle();
      expect(find.text('A partner must approve this'), findsOneWidget);
      expect(_enabled(tester, 'Approve'), isFalse);
      expect(_enabled(tester, 'Decline'), isFalse);
    });

    testWidgets('a refused proposal shows the server message in the sheet', (tester) async {
      final rig = await pumpApp(
        tester,
        proposals: [_proposal('pr1')],
        matters: [_matter()],
        api: (req) async => (409, {'error': 'Already approved'}),
      );
      rig.router.go('/approvals?tab=proposals');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add the hearing on Nov 14'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Decline'));
      await tester.pump();
      await tester.pump();
      expect(tester.takeException(), isA<ApiError>());
      await tester.pumpAndSettle();
      expect(find.text('Already approved'), findsOneWidget);
      expect(jsonDecode(_decisions(rig).single.$3! as String), {'action': 'reject'});
    });
  });

  group('data', () {
    test('policy parts read as plain words', () {
      expect(policyParts('Class 3 needs approval (execution_policy.class_3)'), (text: 'Class 3 needs approval', ref: 'Matter policy, class 3'));
      expect(policyParts('client_ai_policy.ai_permitted'), (text: '', ref: 'Client AI policy'));
      expect(policyParts('Firm rule'), (text: 'Firm rule', ref: ''));
      expect(policyRefLabel('some_rule.thing'), 'Some rule thing');
    });

    test('approver wording uses the site word for a lawyer', () {
      const partners = [OsUser(id: 'p1', name: 'Priya Patel', role: Role.partner)];
      expect(needsApproverText(RequiredRole.partner, partners, lawyer: 'attorney'), 'Needs a partner: Priya Patel');
      expect(needsApproverText(RequiredRole.partner, const [], lawyer: 'attorney'), 'Needs a partner on the matter');
      expect(needsApproverText(RequiredRole.associate, const [], lawyer: 'attorney'), 'Needs an attorney on the matter');
      expect(needsApproverText(RequiredRole.associate, const [], lawyer: 'lawyer'), 'Needs a lawyer on the matter');
      expect(reviewerText(RequiredRole.any, const [], lawyer: 'lawyer'), 'Any lawyer on the matter');
      expect(reviewerText(RequiredRole.associate, const [], lawyer: 'attorney'), 'Attorney on the matter');
      expect(someLawyer('attorney'), 'an attorney');
    });

    test('partners on the matter: team partners and the responsible partner', () {
      final people = [
        const OsUser(id: 'p1', name: 'A', role: Role.partner),
        const OsUser(id: 'p2', name: 'B', role: Role.partner),
        const OsUser(id: 'p3', name: 'C', role: Role.partner),
        const OsUser(id: 'a1', name: 'D', role: Role.associate),
      ];
      const matter = Matter(team: ['p1', 'a1'], responsiblePartner: 'p3');
      expect(partnersOn(matter, people).map((u) => u.id), ['p1', 'p3']);
      expect(partnersOn(null, people), isEmpty);
    });

    test('email edits only when something changed', () {
      const original = EmailDraft(to: 'a@acme-corp.com', subject: 'S', body: 'B');
      expect(emailEdits(original, original), isNull);
      expect(emailEdits(original, original.copyWith(cc: 'c@acme-corp.com; d@acme-corp.com')), {
        'to': ['a@acme-corp.com'],
        'cc': ['c@acme-corp.com', 'd@acme-corp.com'],
        'subject': 'S',
        'body': 'B',
      });
    });

    test('proposal edits: only what changed, a day as YYYY-MM-DD, a time as UTC', () {
      final day = Proposal.fromRecord(RecordModel.fromJson(_proposal('p')));
      expect(proposalDue(day)!.dateOnly, isTrue);
      expect(proposalEdits(day, title: 'Hearing on the motion', due: DateTime(2026, 11, 14)), isEmpty);
      expect(proposalEdits(day, due: DateTime(2026, 11, 15)), {'due': '2026-11-15'});

      final timed = Proposal.fromRecord(RecordModel.fromJson(_proposal('p', payload: {'title': 'Call', 'due': '2026-11-14T15:00:00.000Z'})));
      expect(proposalDue(timed)!.dateOnly, isFalse);
      final local = DateTime.utc(2026, 11, 14, 16).toLocal();
      expect(proposalEdits(timed, due: local), {'due': '2026-11-14T16:00:00.000Z'});

      final task = Proposal.fromRecord(RecordModel.fromJson(_proposal('p', change: 'add_task', payload: {'title': 'Draft', 'assignee': ''})));
      expect(proposalEdits(task, assignee: 'p2'), {'assignee': 'p2'});
      final note = Proposal.fromRecord(RecordModel.fromJson(_proposal('p', change: 'add_note', payload: {'title': 'x'})));
      expect(proposalEdits(note, title: 'y'), isEmpty, reason: 'only dates and tasks can be corrected');
    });

    test('decided approvals sort by decision time, newest first', () {
      Approval a(String id, String at) => Approval.fromRecord(RecordModel.fromJson(_approval(id, status: 'approved', decidedAt: at)));
      final q = buildQueue(const [], [a('old', '2026-10-01 10:00:00.000Z'), a('new', '2026-10-18 10:00:00.000Z')]);
      expect(q.decided.map((x) => x.id), ['new', 'old']);
    });
  });
}
