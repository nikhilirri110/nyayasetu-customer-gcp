import 'package:councilgpt_os/features/matter_tabs/issue_detail.dart';
import 'package:councilgpt_os/features/matter_tabs/issues_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/plan_tab.dart';
import 'package:councilgpt_os/ui/decision_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app_fonts.dart';
import 'matter_tabs_rig.dart';

Map<String, dynamic> _plan(String id, String status, {String objective = 'Find every contract that needs consent', String kind = 'objective', String created = '2026-10-17 09:00:00.000Z'}) => {
  'id': id,
  'collectionName': 'plans',
  'matter': 'm1',
  'status': status,
  'kind': kind,
  'objective': objective,
  'summary': 'Review the data room and build the consent matrix.',
  'assumptions': ['The data room is complete'],
  'questions': ['Is the target a party to any government contracts?'],
  'created': created,
};

Map<String, dynamic> _step(String id, int seq, String title, {String plan = 'p1', String status = 'queued', String capability = 'diligence.review', Map<String, dynamic>? policy, String approval = ''}) => {
  'id': id,
  'collectionName': 'plan_steps',
  'matter': 'm1',
  'plan': plan,
  'key': 'k$seq',
  'seq': seq,
  'title': title,
  'description': 'Read each agreement.',
  'capability': capability,
  'status': status,
  'risk_class': 1,
  'policy_decision': ?policy,
  'approval': approval,
};

Map<String, dynamic> _issue(
  String id,
  String title, {
  String severity = 'medium',
  String status = 'open',
  String change = '',
  String created = '2026-10-17 09:00:00.000Z',
  List<Map<String, dynamic>> readings = const [],
  String topic = 'change_of_control',
  String counterparty = '',
}) => {
  'id': id,
  'collectionName': 'issues',
  'matter': 'm1',
  'source': 's1',
  'title': title,
  'topic': topic,
  'counterparty': counterparty,
  'severity': severity,
  'status': status,
  'section': '§11.2',
  'consent_required': 'yes',
  'description': 'The agreement terminates on a change of control unless the counterparty consents.',
  'recommendation': 'Seek consent before signing.',
  'action_required': 'Decide whether to seek consent.\n\nWhy this needs you: The two readings lead to different closing conditions.',
  'verified': true,
  'change': change.isEmpty ? null : change,
  'readings': readings,
  'created': created,
};

final _sources = [
  {'id': 's1', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Supply Agreement', 'status': 'reviewed', 'kind': 'contract'},
];

void main() {
  setUpAll(loadAppFonts);

  group('Plan', () {
    TabRig proposed({String role = 'partner'}) => TabRig(
      role: role,
      lists: {
        'plans': [_plan('p1', 'proposed')],
        'plan_steps': [
          _step('s1', 0, 'Index the data room', capability: 'source.ingest'),
          _step('s2', 1, 'Review each contract'),
          _step('s3', 2, 'Send the client email', capability: 'email.send_external', policy: {'rule': 'approval', 'reason': 'External email (execution_policy.class_3)', 'risk_class': 3}),
        ],
        'sources': _sources,
      },
    );

    testWidgets('plan_approve_with_skips_sends_ids', (tester) async {
      final rig = proposed();
      await pumpTab(tester, rig, const PlanTab(matterId: 'm1'));

      expect(find.text('Awaiting your review'), findsOneWidget);
      expect(find.text('Find every contract that needs consent'), findsOneWidget);
      expect(find.textContaining('Requires attorney approval: External email (matter policy, class 3)'), findsOneWidget);

      // Take the second step out, then approve: its id goes with the approval.
      await reveal(tester, find.byKey(const ValueKey('toggle-s2')));
      expect(find.text('Restore step'), findsOneWidget);
      expect(find.textContaining('2 steps (1 removed)'), findsOneWidget);
      expect(rig.writes, isEmpty, reason: 'removing a step is local until the plan is approved');

      await tester.tap(find.text('Approve and start'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.path, '/api/os/plans/p1');
      expect(rig.writes.single.body, {
        'action': 'approve',
        'skip': ['s2'],
      });
      expect(find.text('Plan approved. Lisa is starting.'), findsOneWidget);
    });

    testWidgets('restoring a removed step approves with nothing skipped; removing every step is refused', (tester) async {
      final rig = proposed();
      await pumpTab(tester, rig, const PlanTab(matterId: 'm1'));
      for (final id in ['s1', 's2', 's3']) {
        await reveal(tester, find.byKey(ValueKey('toggle-$id')));
      }
      await tester.tap(find.text('Approve and start'));
      await tester.pumpAndSettle();
      expect(rig.writes, isEmpty);
      expect(find.text('Keep at least one step to approve the plan.'), findsOneWidget);
      tester.state<ScaffoldMessengerState>(find.byType(ScaffoldMessenger)).hideCurrentSnackBar();
      await tester.pumpAndSettle();

      await reveal(tester, find.byKey(const ValueKey('toggle-s1')));
      await tester.tap(find.text('Approve and start'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {
        'action': 'approve',
        'skip': ['s2', 's3'],
      });
    });

    testWidgets('revise sends the lawyer’s change with the objective; cancel asks first', (tester) async {
      final rig = proposed();
      await pumpTab(tester, rig, const PlanTab(matterId: 'm1'));
      await tester.tap(find.text('Revise'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Add a regulatory approvals check.');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send to Lisa'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {
        'action': 'revise',
        'objective': 'Find every contract that needs consent\n\nRevision from the lawyer: Add a regulatory approvals check.',
      });

      await tester.tap(find.text('Cancel plan'));
      await tester.pumpAndSettle();
      expect(find.text('Cancel this plan?'), findsOneWidget);
      expect(rig.writes, hasLength(1), reason: 'nothing is cancelled before the confirmation');
      await tester.tap(find.widgetWithText(FilledButton, 'Cancel plan'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'cancel'});
    });

    testWidgets('a paralegal reads the plan but is not offered the review', (tester) async {
      final rig = proposed(role: 'paralegal');
      await pumpTab(tester, rig, const PlanTab(matterId: 'm1'));
      expect(find.text('Approve and start'), findsNothing);
      expect(find.text('Remove step'), findsNothing);
      expect(find.text('A partner, associate or admin on the matter approves the plan.'), findsOneWidget);
    });

    testWidgets('a running plan shows progress and can be paused; a waiting step links to its approval', (tester) async {
      final rig = TabRig(
        lists: {
          'plans': [_plan('p1', 'running'), _plan('p0', 'completed', objective: 'Earlier objective', created: '2026-10-01 09:00:00.000Z')],
          'plan_steps': [
            _step('s1', 0, 'Index the data room', status: 'completed'),
            {..._step('s2', 1, 'Review each contract', status: 'running'), 'progress': 40, 'progress_note': 'Reading 4 of 10 documents', 'started_at': '2026-10-18 08:58:00.000Z'},
            _step('s3', 2, 'Send the client email', status: 'waiting_approval', approval: 'a1'),
          ],
        },
      );
      await pumpTab(tester, rig, const PlanTab(matterId: 'm1'));
      expect(find.text('Running'), findsWidgets);
      expect(find.textContaining('1 of 3 done'), findsOneWidget);
      expect(find.textContaining('Reading 4 of 10 documents'), findsOneWidget);
      await tester.scrollUntilVisible(find.textContaining('Waiting for your approval'), 200, scrollable: find.byType(Scrollable).first);
      await tester.scrollUntilVisible(find.textContaining(RegExp('earlier plans', caseSensitive: false)), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Earlier objective'), findsOneWidget);

      await tester.scrollUntilVisible(find.text('Pause Lisa'), -200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Pause Lisa'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {'action': 'pause'});
    });

    testWidgets('no plan offers the objective', (tester) async {
      await pumpTab(tester, TabRig(), const PlanTab(matterId: 'm1'));
      expect(find.text('Give Lisa the objective'), findsOneWidget);
      expect(find.textContaining('No plan yet'), findsOneWidget);
    });
  });

  group('Issues', () {
    final issues = [
      _issue('i1', 'Change of control in the supply agreement', severity: 'high', status: 'needs_judgment', change: 'new'),
      _issue('i2', 'Assignment needs consent', severity: 'high', created: '2026-10-17 10:00:00.000Z'),
      _issue('i3', 'Notice period is short', severity: 'low', status: 'resolved', created: '2026-10-17 11:00:00.000Z'),
      _issue('i4', 'Old finding', status: 'superseded', created: '2026-10-16 11:00:00.000Z'),
    ];

    testWidgets('grouped by severity, what needs a lawyer first; superseded ones are hidden', (tester) async {
      await pumpTab(tester, TabRig(lists: {'issues': issues, 'sources': _sources}), const IssuesTab(matterId: 'm1'));
      expect(find.text('HIGH'), findsOneWidget);
      expect(find.text('LOW'), findsOneWidget);
      expect(find.text('Old finding'), findsNothing);
      expect(find.text('3 issues · quotes checked against source'), findsOneWidget);
      // References count the superseded one too, so they never move.
      expect(find.text('R-02'), findsOneWidget);
      final top = tester.getTopLeft(find.text('Change of control in the supply agreement')).dy;
      expect(top, lessThan(tester.getTopLeft(find.text('Assignment needs consent')).dy), reason: 'needs judgment before open');
      expect(find.text('Supply Agreement'), findsWidgets);
    });

    testWidgets('view=changed shows only what moved since the last version, and Clear shows everything', (tester) async {
      await pumpTab(tester, TabRig(lists: {'issues': issues, 'sources': _sources}), const IssuesTab(matterId: 'm1', view: 'changed'));
      expect(find.text('Change of control in the supply agreement'), findsOneWidget);
      expect(find.text('Assignment needs consent'), findsNothing);
      expect(find.text('1 of 3 issues · quotes checked against source'), findsOneWidget);
      await tester.tap(find.text('Clear'));
      await tester.pumpAndSettle();
      expect(find.text('Assignment needs consent'), findsOneWidget);
    });

    testWidgets('a link with ?issue= opens that issue over the register', (tester) async {
      await pumpTab(tester, TabRig(lists: {'issues': issues, 'sources': _sources}), const IssuesTab(matterId: 'm1', issue: 'i2'));
      expect(find.byType(IssueDetail), findsOneWidget);
      expect(find.text('Issue R-03'), findsOneWidget, reason: 'numbered by when found, the superseded one first');
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byType(IssueDetail), findsNothing);
    });

    testWidgets('no issues reads plainly', (tester) async {
      await pumpTab(tester, TabRig(), const IssuesTab(matterId: 'm1'));
      expect(find.text('No issues yet'), findsOneWidget);
    });

    testWidgets('issue_resolve_requires_resolution_text', (tester) async {
      final rig = TabRig(lists: {'issues': issues, 'sources': _sources});
      await pumpTab(tester, rig, const IssueDetail(matterId: 'm1', issueId: 'i2'));
      expect(find.text('Assignment needs consent'), findsOneWidget);
      expect(find.text('Why this needs you'.toUpperCase()), findsOneWidget);

      // Nothing written: nothing is sent, and the field says why.
      await tester.tap(find.text('Resolve'));
      await tester.pumpAndSettle();
      expect(rig.writes, isEmpty);
      expect(find.text('Write down the decision, or adopt one of the readings, before resolving.'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'Seek consent before signing.');
      await tester.tap(find.text('Resolve'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.path, '/api/os/issues/i2');
      expect(rig.writes.single.body, {'action': 'resolve', 'resolution': 'Seek consent before signing.'});
      expect(find.text('Decision recorded. Lisa will carry it forward.'), findsOneWidget);
    });

    testWidgets('the resolve note error is scrolled into view above the pinned bar', (tester) async {
      final rig = TabRig(lists: {'issues': issues, 'sources': _sources});
      await pumpTab(tester, rig, const IssueDetail(matterId: 'm1', issueId: 'i2'), size: const Size(390, 640));
      await tester.tap(find.text('Resolve'));
      await tester.pumpAndSettle();
      final error = tester.getRect(find.text('Write down the decision, or adopt one of the readings, before resolving.'));
      final bar = tester.getRect(find.byType(DecisionBar));
      expect(error.bottom, lessThanOrEqualTo(bar.top), reason: 'the whole message shows above the bar');
      expect(error.top, greaterThanOrEqualTo(0));
    });

    testWidgets('an issue with no topic starts its meta line with the next part, not a separator', (tester) async {
      final rig = TabRig(lists: {'issues': [_issue('i9', 'Exclusivity', topic: '', counterparty: 'Mars, Incorporated')], 'sources': _sources});
      await pumpTab(tester, rig, const IssueDetail(matterId: 'm1', issueId: 'i9'));
      expect(find.text('Mars, Incorporated · Supply Agreement'), findsOneWidget);
      expect(find.textContaining(RegExp(r'^ ?·')), findsNothing);
    });

    testWidgets('adopting a reading is enough to resolve, and goes with the decision', (tester) async {
      final rig = TabRig(
        lists: {
          'issues': [
            _issue(
              'i1',
              'Change of control',
              status: 'needs_judgment',
              readings: [
                {'label': 'A - Consent needed', 'reading': 'A merger is an assignment.', 'consequence': 'Seek consent.'},
                {'label': 'B - No consent', 'reading': 'A merger is not an assignment.', 'consequence': 'Proceed.'},
              ],
            ),
          ],
          'sources': _sources,
        },
      );
      await pumpTab(tester, rig, const IssueDetail(matterId: 'm1', issueId: 'i1'));
      await tester.scrollUntilVisible(find.text('Adopt this reading').first, 200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Adopt this reading').first);
      await tester.pumpAndSettle();
      expect(find.text('Adopted reading: A - Consent needed'), findsOneWidget);
      await tester.tap(find.text('Resolve'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {'action': 'resolve', 'resolution': '', 'reading': 'A - Consent needed'});
    });

    testWidgets('accept, dismiss and assign send their action; a refusal shows the server’s words', (tester) async {
      var refuse = false;
      final rig = TabRig(
        lists: {'issues': issues, 'sources': _sources},
        api: (req) async => refuse ? jsonResponse({'error': 'Judgment calls are made by lawyers on the matter'}, 403) : jsonResponse({'ok': true}),
      );
      await pumpTab(tester, rig, const IssueDetail(matterId: 'm1', issueId: 'i2'));
      await tester.tap(find.text('Accept risk'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'accept', 'resolution': ''});
      tester.state<ScaffoldMessengerState>(find.byType(ScaffoldMessenger)).hideCurrentSnackBar();
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(find.text('Assign'), 200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Assign'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Asha Rao'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'assign', 'resolution': '', 'assignee': 'u2'});
      tester.state<ScaffoldMessengerState>(find.byType(ScaffoldMessenger)).hideCurrentSnackBar();
      await tester.pumpAndSettle();

      refuse = true;
      await tester.scrollUntilVisible(find.text('Dismiss as not an issue'), 200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Dismiss as not an issue'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'dismiss', 'resolution': ''});
      expect(find.text('Judgment calls are made by lawyers on the matter'), findsWidgets);
    });

    testWidgets('a decided issue shows who decided and offers Reopen', (tester) async {
      final rig = TabRig(
        lists: {
          'issues': [
            {..._issue('i3', 'Notice period is short', status: 'resolved'), 'resolution': 'Fine as drafted.', 'resolved_by': 'u2', 'resolved_at': '2026-10-17 12:00:00.000Z'},
          ],
        },
      );
      await pumpTab(tester, rig, const IssueDetail(matterId: 'm1', issueId: 'i3'));
      await tester.scrollUntilVisible(find.textContaining('Decided by Asha Rao'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Fine as drafted.'), findsOneWidget);
      expect(find.text('Resolve'), findsNothing);
      await tester.tap(find.text('Reopen'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.body, {'action': 'reopen', 'resolution': ''});
    });

    testWidgets('a paralegal is not offered the judgment', (tester) async {
      await pumpTab(tester, TabRig(role: 'paralegal', lists: {'issues': issues}), const IssueDetail(matterId: 'm1', issueId: 'i2'));
      expect(find.text('Resolve'), findsNothing);
      expect(find.text('Accept risk'), findsNothing);
      await tester.scrollUntilVisible(find.text('Judgment calls are made by the lawyers on the matter.'), 200, scrollable: find.byType(Scrollable).first);
    });

    testWidgets('an issue that is gone says so', (tester) async {
      await pumpTab(tester, TabRig(), const IssueDetail(matterId: 'm1', issueId: 'nope'));
      expect(find.textContaining('Issue not found'), findsOneWidget);
    });
  });
}
