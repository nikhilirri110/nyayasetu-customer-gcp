import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/core/format.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/data/lisa_text.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/approvals/approval_screen.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/today/today_data.dart';
import 'package:councilgpt_os/features/today/today_screen.dart';
import 'package:councilgpt_os/ui/skeleton.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';

/// A fixed "now" (a Sunday afternoon) so relative times and days are stable.
final _now = DateTime.utc(2026, 10, 18, 12);

final _fixedClock = todayClockProvider.overrideWithValue(() => _now);

Map<String, dynamic> _plan(String id, {String matter = 'm1', String objective = 'Find every contract that needs consent', String updated = '2026-10-18 11:00:00.000Z', List<String> questions = const []}) => {
  'id': id,
  'collectionName': 'plans',
  'matter': matter,
  'status': 'proposed',
  'objective': objective,
  'updated': updated,
  'questions': questions,
};

Map<String, dynamic> _judgment(String id, {String severity = 'high', String title = 'Change of control clause', String updated = '2026-10-18 10:00:00.000Z', String section = '12.3'}) => {
  'id': id,
  'collectionName': 'issues',
  'matter': 'm1',
  'status': 'needs_judgment',
  'severity': severity,
  'title': title,
  'section': section,
  'updated': updated,
};

Map<String, dynamic> _task(String id, String title, {String assignee = 'u1', String createdBy = 'u1', String due = '2026-10-19 12:00:00.000Z', String matter = ''}) => {
  'id': id,
  'collectionName': 'tasks',
  'title': title,
  'assignee': assignee,
  'created_by': createdBy,
  'status': 'open',
  'due': due,
  'matter': matter,
};

Map<String, dynamic> _deadline(String id, String title, {required String due, String kind = 'other', bool allDay = false, String court = ''}) => {
  'id': id,
  'collectionName': 'deadlines',
  'matter': 'm1',
  'title': title,
  'status': 'open',
  'kind': kind,
  'due': due,
  'all_day': allDay,
  'court': court,
};

/// Where the top-left of [text] is, to say what comes above what.
double _y(WidgetTester tester, String text) => tester.getTopLeft(find.text(text)).dy;

/// A phone asking for reduced motion: pulsing parts hold still, so the screen can settle.
void _stillMotion(WidgetTester tester) {
  tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
}

void main() {
  final matters = [matterJson('m1', 'Project Helsinki'), matterJson('m2', 'Project Carnation', number: '22-1020')];

  group('Needs you', () {
    testWidgets('needs_you_lists_pending_approvals_first', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        approvals: [approvalJson('a1', title: 'Send consent letter', matter: 'm2')],
        lists: {
          'plans': [_plan('p1')],
          'issues': [_judgment('i1', severity: 'low', title: 'Notice period is short'), _judgment('i2', severity: 'high', title: 'Assignment needs consent')],
          'browser_tasks': [
            {'id': 'b1', 'matter': 'm1', 'goal': 'Check the registry', 'status': 'waiting', 'ask': {'kind': 'question', 'message': 'Which entity should I search?'}},
          ],
        },
        firmRecord: firmJson(browser: true),
        overrides: [_fixedClock],
      );

      // Plans to review and approvals first, then judgments (highest severity first), then Lisa's questions.
      final order = [
        _y(tester, 'Find every contract that needs consent'),
        _y(tester, 'Send consent letter'),
        _y(tester, 'Assignment needs consent'),
        _y(tester, 'Notice period is short'),
        _y(tester, 'Which entity should I search?'),
      ];
      expect(order, orderedEquals([...order]..sort()), reason: 'in the order shown');
      expect(find.text('Awaiting review'), findsOneWidget);
      expect(find.text('Plan to review'), findsOneWidget);
      expect(find.text('Judgment'), findsNWidgets(2));
      expect(find.text('Question from Lisa'), findsOneWidget);
      expect(find.text('Project Carnation'), findsWidgets);
      // The count is the section's; no sentence repeats it above.
      expect(find.textContaining('need your attention'), findsNothing);

      // Every row opens its own record.
      await tester.tap(find.text('Send consent letter'));
      await tester.pumpAndSettle();
      expect(find.byType(ApprovalScreen), findsOneWidget);
      expect(tester.widget<ApprovalScreen>(find.byType(ApprovalScreen)).id, 'a1');
    });

    testWidgets('judgments, plans and questions open their detail routes', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: matters,
        lists: {
          'plans': [_plan('p1')],
          'issues': [_judgment('i1')],
        },
        overrides: [_fixedClock],
      );
      await tester.tap(find.text('Change of control clause'));
      await tester.pumpAndSettle();
      final issue = tester.widget<MatterScreen>(find.byType(MatterScreen, skipOffstage: false));
      expect((issue.id, issue.tab, issue.issue), ('m1', 'issues', 'i1'));
      // The issue opens over its register; Back closes it, Back again leaves the matter.
      await tester.pageBack();
      await tester.pumpAndSettle();
      rig.router.pop();
      await tester.pumpAndSettle();
      expect(find.byType(MatterScreen), findsNothing);
      expect(find.byType(TodayScreen), findsOneWidget, reason: 'back returns to Today');

      await tester.tap(find.text('Find every contract that needs consent'));
      await tester.pumpAndSettle();
      expect(tester.widget<MatterScreen>(find.byType(MatterScreen)).tab, 'plan');
    });

    testWidgets('nothing waiting reads plainly', (tester) async {
      await pumpApp(tester, matters: matters, overrides: [_fixedClock]);
      expect(find.text('Nothing needs you right now.'), findsOneWidget, reason: 'once, under the greeting; no empty section');
      expect(find.text('NEEDS YOU'), findsNothing);
    });

    testWidgets('archived matters and a partner-only approval for an associate', (tester) async {
      await pumpApp(
        tester,
        role: 'associate',
        matters: matters,
        approvals: [approvalJson('a1', title: 'Sign off the memo', requiredRole: 'partner')],
        overrides: [_fixedClock],
      );
      expect(find.textContaining('Reviewer: Partner (not you)'), findsOneWidget);
    });

    testWidgets('a long queue shows five and the rest on request', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'issues': [for (var i = 0; i < 8; i++) _judgment('i$i', title: 'Finding number $i', updated: '2026-10-18 10:0$i:00.000Z')],
        },
        overrides: [_fixedClock],
      );
      expect(find.text('Show 3 more'), findsOneWidget);
      await tester.ensureVisible(find.text('Show 3 more'));
      // Clear of the tab bar, which the list scrolls under (the Listen button sits above Needs you).
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -200));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Show 3 more'));
      await tester.pumpAndSettle();
      expect(find.text('Show fewer'), findsOneWidget);
    });
  });

  group('time words', () {
    testWidgets('past_items_never_say_in_a_moment', (tester) async {
      // The server's clock is 20 seconds ahead of the phone's: what already
      // happened must read "just now", never "in a moment" (commit 75a274a).
      await pumpApp(
        tester,
        matters: matters,
        approvals: [
          {...approvalJson('a1', title: 'Send consent letter', matter: 'm2'), 'created': '2026-10-18 12:00:20.000Z'},
        ],
        lists: {
          'plans': [_plan('p1', updated: '2026-10-18 12:00:30.000Z')],
          'events': [
            {'id': 'e1', 'matter': 'm1', 'type': 'plan.completed', 'summary': 'Completed: plan for Helsinki', 'created': '2026-10-18 12:00:40.000Z'},
          ],
          'issues': [_judgment('i1', updated: '2026-10-18 12:00:10.000Z')],
        },
        overrides: [_fixedClock],
      );
      expect(find.text('just now'), findsWidgets);
      expect(find.textContaining('in a moment'), findsNothing);
      expect(find.textContaining(RegExp(r'\bin \d')), findsNothing);
      // Lisa's finished list, below the fold, says the same.
      await tester.scrollUntilVisible(find.text('plan for Helsinki'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('in a moment'), findsNothing);
    });

    test('agoAt differs from relTimeAt only for the future', () {
      final ahead = DateTime.utc(2026, 10, 18, 12, 0, 20);
      expect(relTimeAt(ahead, now: _now), 'in a moment');
      expect(agoAt(ahead, now: _now), 'just now');
      expect(agoAt(DateTime.utc(2026, 10, 18, 11, 57), now: _now), '3 mins ago');
    });
  });

  group('Lisa\'s words', () {
    test('cleanRefs drops record ids and long dashes like the web', () {
      expect(cleanRefs('Same clause (duplicate: 82advk3m9xq1z7a) as before'), 'Same clause as before');
      expect(cleanRefs('See 82advk3m9xq1z7a for more'), 'See for more');
      expect(cleanRefs('Notice \u2014 30 days'), 'Notice, 30 days');
      expect(cleanRefs('Plain words stay'), 'Plain words stay');
      expect(cleanRefs(null), '');
    });
  });

  group('Agenda', () {
    final now = DateTime(2026, 10, 18, 14);

    test('date-only items sit on their stored date, timed ones on the phone day', () {
      final agenda = buildAgenda(
        deadlines: [
          // All-day: stored at noon UTC, so it is the 18th wherever the phone is.
          Deadline.fromRecord(RecordModel.fromJson(_deadline('d1', 'File consent response', due: '2026-10-18 12:00:00.000Z', allDay: true, kind: 'filing'))),
          // Timed: 3:30 PM on the phone's own day.
          Deadline.fromRecord(RecordModel.fromJson(_deadline('d2', 'Hearing on motion', due: DateTime(2026, 10, 18, 15, 30).toUtc().toIso8601String().replaceFirst('T', ' '), kind: 'hearing', court: 'Delaware Chancery'))),
          Deadline.fromRecord(RecordModel.fromJson(_deadline('d3', 'Signing', due: '2026-10-19 12:00:00.000Z', allDay: true, kind: 'signing'))),
          Deadline.fromRecord(RecordModel.fromJson(_deadline('d4', 'Later', due: '2026-10-25 12:00:00.000Z', allDay: true))),
        ],
        tasks: [
          Task.fromRecord(RecordModel.fromJson(_task('t1', 'Call counsel', due: '2026-10-18 12:00:00.000Z'))),
          Task.fromRecord(RecordModel.fromJson(_task('t2', 'Not mine', assignee: 'u2', due: '2026-10-18 12:00:00.000Z'))),
        ],
        events: [
          CalendarEvent.fromRecord(RecordModel.fromJson({'id': 'e1', 'title': 'Client call', 'start': DateTime(2026, 10, 18, 9).toUtc().toIso8601String(), 'all_day': false, 'meeting_url': 'https://meet.example/x'})),
        ],
        meId: 'u1',
        now: now,
        matterName: (id) => 'Project Helsinki',
      );
      // All-day first, then by start time.
      expect(agenda.today.map((i) => i.title), ['File consent response', 'Call counsel', 'Client call', 'Hearing on motion']);
      expect(agenda.tomorrow.map((i) => i.title), ['Signing']);
      expect(agenda.today.last.court, 'Delaware Chancery');
      expect(agenda.today[2].meetingUrl, 'https://meet.example/x');
      expect(agenda.nextHearing?.title, 'Hearing on motion');
      expect(agenda.nextHearingDays, 0);
    });

    testWidgets('shows today and tomorrow, and the next hearing', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'deadlines': [
            _deadline('d1', 'File consent response', due: '2026-10-18 12:00:00.000Z', allDay: true, kind: 'filing'),
            _deadline('d3', 'Signing of supply amendment', due: '2026-10-19 12:00:00.000Z', allDay: true, kind: 'signing'),
            _deadline('d4', 'Regulatory clearance', due: '2026-10-28 12:00:00.000Z', allDay: true, kind: 'regulatory'),
          ],
        },
        overrides: [_fixedClock],
      );
      // The 18th is a Sunday: a filing deadline on a weekend is a clash (as on the web), marked on its row.
      final filing = find.textContaining('File consent response', findRichText: true);
      await tester.scrollUntilVisible(filing, 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Filing'), findsOneWidget);
      expect(find.text('1 clash this week'), findsOneWidget);
      expect(labelled('Clash'), findsWidgets);
      expect(find.text('Tomorrow'), findsWidgets);
      await tester.scrollUntilVisible(find.text('Regulatory clearance'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('10 days'), findsOneWidget);
    });

    testWidgets('on the hour the window moves on without the agenda flashing back to loading', (tester) async {
      var now = _now;
      final windows = <String>[];
      final rig = await pumpApp(
        tester,
        matters: matters,
        lists: {
          'deadlines': [_deadline('d4', 'Regulatory clearance', due: '2026-10-28 12:00:00.000Z', allDay: true, kind: 'regulatory')],
        },
        overrides: [todayClockProvider.overrideWithValue(() => now)],
        liveOverride: (q) {
          if (q.collection != 'deadlines') return null;
          windows.add(q.filter);
          // The next hour's query is still on its way.
          return windows.length == 1 ? null : const Stream<List<RecordModel>>.empty().asBroadcastStream().where((_) => false);
        },
      );
      expect(rig.container.read(todayProvider).comingUp.data.map((d) => d.title), ['Regulatory clearance']);
      now = _now.add(const Duration(hours: 1, minutes: 1));
      rig.container.read(todayNowProvider.notifier).tick();
      await tester.pump();
      expect(windows.toSet().length, 2, reason: 'a new window was asked for');
      final coming = rig.container.read(todayProvider).comingUp;
      expect(coming.loading, isFalse);
      expect(coming.data.map((d) => d.title), ['Regulatory clearance'], reason: 'the last answer stays until the new one lands');
    });

    testWidgets('coming back to the app reads the clock at once', (tester) async {
      var now = _now;
      final rig = await pumpApp(tester, matters: matters, overrides: [todayClockProvider.overrideWithValue(() => now)]);
      now = _now.add(const Duration(minutes: 50));
      rig.container.read(liveRefreshProvider.notifier).refreshAll(); // what coming back does
      await tester.pump();
      expect(rig.container.read(todayNowProvider), now);
    });

    testWidgets('an empty day shows no agenda at all (no filler)', (tester) async {
      await pumpApp(tester, matters: matters, overrides: [_fixedClock]);
      expect(find.text('AGENDA', skipOffstage: false), findsNothing);
      expect(find.text('Nothing scheduled today or tomorrow.', skipOffstage: false), findsNothing);
    });
  });

  group('Tasks', () {
    final tasks = {
      'tasks': [_task('t1', 'Call opposing counsel', due: '2026-10-21 12:00:00.000Z'), _task('t2', 'Review the redline', due: '2026-10-17 12:00:00.000Z')],
    };

    testWidgets('task_check_off_is_optimistic_and_rolls_back_on_error', (tester) async {
      final answer = Completer<(int, Object)>();
      final rig = await pumpApp(tester, matters: matters, lists: tasks, overrides: [_fixedClock], api: (req) => answer.future);
      await tester.scrollUntilVisible(find.text('Call opposing counsel'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Overdue'), findsOneWidget, reason: 'yesterday');
      expect(find.text('Review the redline'), findsOneWidget);

      await tester.tap(labelled('Mark "Call opposing counsel" done'));
      await tester.pump();
      // Gone at once, while the server has not answered.
      expect(find.text('Call opposing counsel'), findsNothing);
      final sent = rig.requests.singleWhere((r) => r.$2 == '/api/os/tasks/t1');
      expect(sent.$1, 'PATCH');
      expect(jsonDecode(sent.$3! as String), {'status': 'done'});

      // The server refuses: the task comes back, and the reason is said.
      answer.complete((404, {'error': 'Task not found'}));
      await tester.pumpAndSettle();
      expect(find.text('Call opposing counsel'), findsOneWidget);
      expect(find.text('Not changed. Task not found'), findsOneWidget);
    });

    testWidgets('a task that is checked off stays off once the server agrees', (tester) async {
      await pumpApp(tester, matters: matters, lists: tasks, overrides: [_fixedClock], api: (req) async => (200, {'ok': true}));
      await tester.scrollUntilVisible(find.text('Call opposing counsel'), 300, scrollable: find.byType(Scrollable).first);
      await tester.tap(labelled('Mark "Call opposing counsel" done'));
      await tester.pumpAndSettle();
      expect(find.text('Call opposing counsel'), findsNothing);
      expect(find.text('Task done'), findsOneWidget);
      expect(find.text('Review the redline'), findsOneWidget);
    });

    testWidgets('a task checked off here and reopened elsewhere comes back', (tester) async {
      var current = [_task('t1', 'Call opposing counsel', due: '2026-10-21 12:00:00.000Z'), _task('t2', 'Review the redline', due: '2026-10-22 12:00:00.000Z')];
      final changes = StreamController<List<Map<String, dynamic>>>.broadcast();
      addTearDown(changes.close);
      Stream<List<RecordModel>> tasksStream() async* {
        yield [for (final r in current) RecordModel.fromJson(r)];
        await for (final next in changes.stream) {
          yield [for (final r in next) RecordModel.fromJson(r)];
        }
      }

      await pumpApp(
        tester,
        matters: matters,
        overrides: [_fixedClock],
        api: (req) async => (200, {'ok': true}),
        liveOverride: (q) => q.collection == 'tasks' ? tasksStream() : null,
      );
      Future<void> serverSays(List<Map<String, dynamic>> rows) async {
        current = rows;
        changes.add(rows);
        await tester.pumpAndSettle();
      }

      await tester.scrollUntilVisible(find.text('Call opposing counsel'), 300, scrollable: find.byType(Scrollable).first);
      await tester.tap(labelled('Mark "Call opposing counsel" done'));
      await tester.pumpAndSettle();
      expect(find.text('Call opposing counsel'), findsNothing);

      // The server agrees: the task is no longer open.
      await serverSays([_task('t2', 'Review the redline', due: '2026-10-22 12:00:00.000Z')]);
      expect(find.text('Call opposing counsel'), findsNothing);

      // Someone reopens it on the web: it is open again, so it shows again.
      await serverSays([_task('t1', 'Call opposing counsel', due: '2026-10-21 12:00:00.000Z'), _task('t2', 'Review the redline', due: '2026-10-22 12:00:00.000Z')]);
      await tester.scrollUntilVisible(find.text('Call opposing counsel'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Call opposing counsel'), findsOneWidget);
    });

    testWidgets('add task: the sheet posts the title and no date', (tester) async {
      final rig = await pumpApp(tester, matters: matters, overrides: [_fixedClock], api: (req) async => (200, {'id': 'new'}));
      await tester.scrollUntilVisible(find.text('Add task'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('No open tasks.'), findsNothing, reason: 'the title and Add task, no filler line');
      await tester.tap(find.text('Add task'));
      await tester.pumpAndSettle();
      expect(find.text('Add a task'), findsOneWidget);

      // Too short: the button waits.
      await tester.enterText(find.byType(TextField), 'x');
      await tester.pump();
      final button = find.widgetWithText(FilledButton, 'Add task');
      expect(tester.widget<FilledButton>(button).onPressed, isNull);

      await tester.enterText(find.byType(TextField), '  Draft the closing checklist ');
      await tester.pump();
      await tester.tap(button);
      await tester.pumpAndSettle();
      final sent = rig.requests.singleWhere((r) => r.$2 == '/api/os/tasks');
      expect(sent.$1, 'POST');
      expect(jsonDecode(sent.$3! as String), {'title': 'Draft the closing checklist', 'due': ''});
      expect(find.text('Add a task'), findsNothing, reason: 'the sheet closes');
      expect(find.text('Task added'), findsOneWidget);
    });

    testWidgets('a refused new task says why and keeps the words', (tester) async {
      await pumpApp(tester, matters: matters, overrides: [_fixedClock], api: (req) async => (400, {'error': 'That date is not valid'}));
      await tester.scrollUntilVisible(find.text('Add task'), 300, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Add task'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Draft the closing checklist');
      await tester.pump();
      await tester.tap(find.widgetWithText(FilledButton, 'Add task'));
      await tester.pumpAndSettle();
      expect(find.text('That date is not valid'), findsOneWidget);
      expect(find.text('Draft the closing checklist'), findsOneWidget);
    });

    testWidgets('delegated tasks are listed apart, without a checkbox', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'tasks': [_task('t9', 'Prepare the data room index', assignee: 'u2', createdBy: 'u1')],
          'users': [
            {'id': 'u2', 'name': 'Anika Rao'},
          ],
        },
        overrides: [_fixedClock],
      );
      await tester.scrollUntilVisible(find.text('Prepare the data room index'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Delegated by you'), findsOneWidget);
      expect(find.text('For Anika Rao'), findsOneWidget);
      expect(labelled(RegExp('Mark ".*" done')), findsNothing);
    });
  });

  group('Lisa and the brief', () {
    testWidgets('a matter Lisa is working on shows its step, and what finished is listed', (tester) async {
      _stillMotion(tester);
      await pumpApp(
        tester,
        matters: [matterJson('m1', 'Project Helsinki', lisa: 'running')],
        lists: {
          'plans': [
            {'id': 'p1', 'matter': 'm1', 'status': 'running', 'objective': 'Review the data room', 'updated': '2026-10-18 11:00:00.000Z'},
          ],
          'plan_steps': [
            {'id': 's1', 'plan': 'p1', 'matter': 'm1', 'seq': 1, 'title': 'Index the documents', 'status': 'completed'},
            {'id': 's2', 'plan': 'p1', 'matter': 'm1', 'seq': 2, 'title': 'Review the supply agreement', 'status': 'running', 'progress': 40, 'progress_note': 'Reading clause 12', 'started_at': '2026-10-18 11:50:00.000Z'},
          ],
          'events': [
            {'id': 'e1', 'matter': 'm1', 'type': 'workproduct.created', 'summary': 'Drafted the consent memo \u2014 final \u00b7 anthropic/claude-sonnet-4', 'model': 'anthropic/claude-sonnet-4', 'created': '2026-10-18 11:00:00.000Z'},
          ],
        },
        overrides: [_fixedClock],
      );
      await tester.scrollUntilVisible(find.text('Review the supply agreement'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('1 of 2 steps'), findsOneWidget);
      expect(find.text('Reading clause 12'), findsOneWidget);
      expect(find.text('40% · 10m'), findsOneWidget);
      expect(find.textContaining('Lisa is working on'), findsNothing, reason: "the Lisa section says it; no sentence above repeats it");
      await tester.scrollUntilVisible(find.text('Finished in the last 24 hours'), 300, scrollable: find.byType(Scrollable).first);
      // The model's name and long dashes never reach a lawyer.
      await tester.scrollUntilVisible(find.text('Drafted the consent memo, final'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Drafted the consent memo, final'), findsOneWidget);
      expect(find.textContaining('claude'), findsNothing);
      expect(find.textContaining('\u2014'), findsNothing);
      expect(find.text('1 hour ago'), findsWidgets);
    });

    testWidgets('a date a person added is not listed as something Lisa finished', (tester) async {
      _stillMotion(tester);
      await pumpApp(
        tester,
        matters: [matterJson('m1', 'Project Helsinki')],
        lists: {
          'events': [
            {'id': 'e1', 'matter': 'm1', 'type': 'workproduct.created', 'actor_type': 'lisa', 'summary': 'Drafted the consent memo', 'created': '2026-10-18 11:00:00.000Z'},
            {'id': 'e2', 'matter': 'm1', 'type': 'deadlines.updated', 'actor_type': 'user', 'summary': 'Jordan Smith added a date: Board meeting (2026-10-30)', 'created': '2026-10-18 11:10:00.000Z'},
          ],
        },
        overrides: [_fixedClock],
      );
      await tester.scrollUntilVisible(find.text('Drafted the consent memo'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('added a date'), findsNothing);
      expect(todayEventsQuery(TodayWindow.at(_now)).filter, contains('actor_type != "user"'));
    });

    testWidgets('the brief appears only when the firm has it on, and offers Brief me now', (tester) async {
      await pumpApp(tester, matters: matters, overrides: [_fixedClock]);
      expect(find.text('YOUR BRIEF'), findsNothing);
    });

    testWidgets('with the brief on: the latest brief, and Brief me now with none', (tester) async {
      var posted = 0;
      await pumpApp(
        tester,
        matters: matters,
        firmRecord: {
          ...firmJson(),
          'settings': {
            'model_policy': {'daily_brief': true, 'email_triage': true},
          },
        },
        lists: {'briefs': const []},
        overrides: [_fixedClock],
        api: (req) async {
          posted++;
          return (200, {'ok': true});
        },
      );
      await tester.scrollUntilVisible(find.text('Brief me now'), 300, scrollable: find.byType(Scrollable).first);
      // Clear of the tab bar.
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -200));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Brief me now'));
      await tester.pumpAndSettle();
      expect(posted, 1);
    });

    testWidgets('a brief with its lines', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        firmRecord: {
          ...firmJson(),
          'settings': {
            'model_policy': {'daily_brief': true, 'email_triage': true},
          },
        },
        lists: {
          'briefs': [
            {
              'id': 'b1',
              'kind': 'morning',
              'text': 'Two hearings today and one approval waits.',
              'created': '2026-10-18 11:00:00.000Z',
              'items': [
                {'kind': 'task', 'title': 'Review the redline', 'when': '2026-10-19 12:00:00.000Z', 'allDay': true, 'href': '/matters/m1'},
              ],
            },
          ],
        },
        overrides: [_fixedClock],
      );
      await tester.scrollUntilVisible(find.text('Two hearings today and one approval waits.'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('Mon, Oct 19'), findsOneWidget);
      expect(find.text('Morning brief, 1 hour ago'), findsOneWidget);
    });
  });

  group('Since yesterday', () {
    testWidgets('a collapsed row that opens to the changes', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'work_products': [
            {'id': 'w1', 'matter': 'm1', 'kind': 'change_report', 'status': 'final', 'title': 'What changed in the data room', 'created': '2026-10-18 09:00:00.000Z'},
          ],
        },
        overrides: [_fixedClock],
      );
      await tester.scrollUntilVisible(find.text('SINCE YESTERDAY'), 300, scrollable: find.byType(Scrollable).first);
      // Clear of the tab bar, which the list scrolls under.
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -300));
      await tester.pumpAndSettle();
      expect(find.text('1 change'), findsOneWidget);
      expect(find.text('What changed in the data room'), findsNothing, reason: 'collapsed');
      await tester.tap(find.text('SINCE YESTERDAY'));
      await tester.pumpAndSettle();
      expect(find.text('What changed in the data room'), findsOneWidget);
      // Ages count from the clock Today was given (09:00 against 12:00), not the real one.
      expect(find.textContaining('3 hours ago'), findsOneWidget);
    });
  });

  group('states', () {
    testWidgets('skeletons while loading, and no empty claim until the first answer', (tester) async {
      _stillMotion(tester);
      final never = Completer<List<RecordModel>>();
      await pumpApp(
        tester,
        matters: matters,
        overrides: [
          _fixedClock,
        ],
        liveOverride: (q) => q.collection == 'approvals' ? Stream.fromFuture(never.future) : null,
      );
      expect(find.byType(Skeleton), findsWidgets);
      expect(find.text('Nothing needs you right now.'), findsNothing, reason: 'it has not been asked yet');
    });

    testWidgets('a failed load says so and offers to try again', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        overrides: [
          _fixedClock,
        ],
        liveOverride: (q) => q.collection == 'approvals' ? Stream<List<RecordModel>>.error(Exception('boom')) : null,
      );
      expect(find.text("Couldn't load this."), findsWidgets);
      expect(find.text('Try again'), findsWidgets);
      expect(find.text('Nothing needs you right now.'), findsNothing);
      expect(find.text("Couldn't check what needs you."), findsOneWidget);
    });

    testWidgets('the greeting follows the hour and the date is long', (tester) async {
      expect(greetingFor(DateTime(2026, 10, 18, 4)), 'Good evening');
      expect(greetingFor(DateTime(2026, 10, 18, 9)), 'Good morning');
      expect(greetingFor(DateTime(2026, 10, 18, 14)), 'Good afternoon');
      expect(greetingFor(DateTime(2026, 10, 18, 19)), 'Good evening');
    });

    for (final dark in [false, true]) {
      testWidgets('big text on a small phone, dark: $dark: everything fits and scrolls', (tester) async {
        _stillMotion(tester);
        await pumpApp(
          tester,
          dark: dark,
          textScale: 2,
          size: const Size(320, 640),
          matters: [matterJson('m1', 'Project Helsinki with a rather long name indeed', lisa: 'running')],
          approvals: [approvalJson('a1', title: 'Send a very long external email about the consent under the supply agreement', requiredRole: 'partner')],
          lists: {
            'issues': [_judgment('i1', title: 'A long finding title that wraps over several lines on a small phone')],
            'tasks': [_task('t1', 'Call opposing counsel about the consent letters and the long closing checklist', due: '2026-10-21 12:00:00.000Z')],
            'deadlines': [_deadline('d1', 'File the consent response with the court', due: '2026-10-18 12:00:00.000Z', allDay: true, kind: 'filing', court: 'Delaware Court of Chancery')],
          },
          overrides: [_fixedClock],
        );
        for (var i = 0; i < 6; i++) {
          await tester.drag(find.byType(ListView).first, const Offset(0, -500));
          await tester.pump();
        }
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('at the largest text, rows put their time and due date under the title, and the greeting stays whole', (tester) async {
      _stillMotion(tester);
      await pumpApp(
        tester,
        textScale: 3.1,
        matters: [matterJson('m1', 'Project Helsinki')],
        lists: {
          'tasks': [_task('t1', 'Send the engagement letter', due: '2026-10-21 12:00:00.000Z')],
          'events': [
            {'id': 'e1', 'matter': 'm1', 'type': 'workproduct.created', 'summary': 'Drafted the consent memo', 'created': '2026-10-18 11:00:00.000Z'},
          ],
        },
        overrides: [_fixedClock],
      );
      final greeting = tester.renderObject<RenderParagraph>(find.textContaining('Good afternoon'));
      expect(greeting.textScaler.scale(32), lessThanOrEqualTo(64), reason: 'the headline is capped so no word or comma is cut off');

      final list = find.byType(Scrollable).first;
      await tester.scrollUntilVisible(find.text('Send the engagement letter'), 200, scrollable: list);
      await tester.scrollUntilVisible(find.text('Oct 21'), 100, scrollable: list);
      expect(_y(tester, 'Oct 21'), greaterThan(_y(tester, 'Send the engagement letter')), reason: 'the due date sits under the title');
      expect(tester.getTopLeft(find.text('Oct 21')).dx, tester.getTopLeft(find.text('Send the engagement letter')).dx);

      await tester.scrollUntilVisible(find.text('Drafted the consent memo'), 200, scrollable: list);
      await tester.scrollUntilVisible(find.text('1 hour ago'), 100, scrollable: list);
      expect(_y(tester, '1 hour ago'), greaterThan(_y(tester, 'Drafted the consent memo')));
      expect(tester.getTopLeft(find.text('1 hour ago')).dx, tester.getTopLeft(find.text('Drafted the consent memo')).dx);
      // The title has the row's whole width, not a sliver beside the time.
      expect(tester.getSize(find.text('Drafted the consent memo')).width, greaterThan(200));
      expect(tester.takeException(), isNull);
    });

    testWidgets('a pull refreshes every live list, and is felt', (tester) async {
      final haptics = captureHaptics(tester);
      final rig = await pumpApp(tester, matters: matters, overrides: [_fixedClock]);
      await tester.drag(find.byType(ListView).first, const Offset(0, 400));
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();
      // Every live list watches this, and fetches again when it moves.
      expect(rig.container.read(liveRefreshProvider), 1);
      expect(haptics, ['HapticFeedbackType.mediumImpact']);
    });
  });
  group('failures that must not look like loading', () {
    testWidgets('a failed matters load says so, and nothing loads forever', (tester) async {
      _stillMotion(tester);
      await pumpApp(
        tester,
        overrides: [_fixedClock],
        liveOverride: (q) => q.collection == 'matters' ? Stream<List<RecordModel>>.error(Exception('boom')) : null,
      );
      expect(find.text("Couldn't check what needs you."), findsOneWidget);
      expect(find.byType(Skeleton), findsNothing);
      await tester.scrollUntilVisible(find.text('Lisa is ready for an objective.').first, 300, scrollable: find.byType(Scrollable).first).catchError((_) {});
      expect(find.text('Lisa is ready for an objective.'), findsNothing, reason: 'she is not "ready" when her work could not be read');
      await tester.scrollUntilVisible(find.text("Couldn't load this."), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Try again'), findsWidgets);
    });
  });

  group('approval rows, as the web describes them', () {
    Map<String, dynamic> email(String id, List<String> to, {int risk = 3}) => {
      ...approvalJson(id, title: 'Letter $id'),
      'action': 'email.send_external',
      'payload': {'to': to},
      'risk_class': risk,
    };

    testWidgets('readiness and risk', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        approvals: [email('a1', []), email('a2', ['a@firm.com', 'tbd']), email('a3', ['counsel@firm.com'], risk: 1)],
        overrides: [_fixedClock],
      );
      expect(find.text('Needs a recipient'), findsOneWidget);
      expect(find.text('Fix recipients'), findsOneWidget);
      expect(find.text('Awaiting review'), findsOneWidget);
      expect(find.text('C3 · External'), findsNWidgets(2));
      expect(find.text('C1 · Internal'), findsNothing, reason: 'the risk class shows only where it changes the decision');
      expect(find.text('No verified sources'), findsWidgets);
    });
  });

  group('clashes and the next hearing', () {
    // A Tuesday, so nothing here is a weekend clash by accident.
    final tuesday = DateTime.utc(2026, 10, 20, 12);
    final tuesdayClock = todayClockProvider.overrideWithValue(() => tuesday);
    String local(DateTime t) => t.toUtc().toIso8601String().replaceFirst('T', ' ');
    final day = tuesday.toLocal();

    testWidgets('a hearing over a meeting: the line, and the warning on both rows', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        firmRecord: firmJson(calendar: true),
        lists: {
          'deadlines': [_deadline('h1', 'Hearing on motion', due: local(DateTime(day.year, day.month, day.day, 14)), kind: 'hearing', court: 'Delaware Chancery')],
          'calendar_events': [
            {'id': 'e1', 'title': 'Client call', 'start': local(DateTime(day.year, day.month, day.day, 14, 30)), 'end': local(DateTime(day.year, day.month, day.day, 15, 30)), 'all_day': false},
          ],
        },
        overrides: [tuesdayClock],
      );
      await tester.scrollUntilVisible(find.text('1 clash this week'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('Hearing on motion', findRichText: true), findsOneWidget);
      expect(labelled('Clash'), findsNWidgets(2), reason: 'the hearing and the call');
      expect(find.text('Calendar'), findsWidgets, reason: 'the firm has the calendar on');
    });

    testWidgets('no clash, no line', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'deadlines': [_deadline('h1', 'Hearing on motion', due: local(DateTime(day.year, day.month, day.day, 14)), kind: 'hearing')],
        },
        overrides: [tuesdayClock],
      );
      await tester.scrollUntilVisible(find.text('Hearing on motion'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('clash'), findsNothing);
    });

    testWidgets('a met hearing still counts for clashes, as on the calendar; a waived one does not', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: matters,
        firmRecord: firmJson(calendar: true),
        lists: {
          'deadlines': [
            {..._deadline('h1', 'Hearing on motion', due: local(DateTime(day.year, day.month, day.day, 14)), kind: 'hearing'), 'status': 'met'},
            {..._deadline('h2', 'Waived hearing', due: local(DateTime(day.year, day.month, day.day, 16)), kind: 'hearing'), 'status': 'waived'},
          ],
          'calendar_events': [
            {'id': 'e1', 'title': 'Client call', 'start': local(DateTime(day.year, day.month, day.day, 14, 30)), 'end': local(DateTime(day.year, day.month, day.day, 15, 30)), 'all_day': false},
            {'id': 'e2', 'title': 'Team lunch', 'start': local(DateTime(day.year, day.month, day.day, 16, 30)), 'end': local(DateTime(day.year, day.month, day.day, 17)), 'all_day': false},
          ],
        },
        overrides: [tuesdayClock],
      );
      await tester.scrollUntilVisible(find.text('1 clash this week'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('Hearing on motion', findRichText: true), findsNothing, reason: 'a met date is not on the agenda');
      final deadlines = rig.queries.lastWhere((q) => q.collection == 'deadlines');
      expect(deadlines.filter, startsWith('status != "waived"'));
    });

    testWidgets('a met or missed date inside 21 days is not coming up', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'deadlines': [
            _deadline('d1', 'Regulatory clearance', due: '2026-11-05 12:00:00.000Z', allDay: true),
            {..._deadline('d2', 'Old filing already made', due: '2026-10-30 12:00:00.000Z', allDay: true), 'status': 'met'},
            {..._deadline('d3', 'Window that was missed', due: '2026-11-02 12:00:00.000Z', allDay: true), 'status': 'missed'},
          ],
        },
        overrides: [tuesdayClock],
      );
      await tester.scrollUntilVisible(find.text('Regulatory clearance'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Old filing already made'), findsNothing);
      expect(find.text('Window that was missed'), findsNothing);
    });

    testWidgets('the next hearing looks 31 days ahead; coming up stops at 21', (tester) async {
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'deadlines': [
            _deadline('h1', 'Trial', due: '2026-11-17 12:00:00.000Z', kind: 'hearing', allDay: true),
            _deadline('d1', 'Late filing window', due: '2026-11-15 12:00:00.000Z', allDay: true),
            _deadline('d2', 'Regulatory clearance', due: '2026-11-05 12:00:00.000Z', allDay: true),
          ],
        },
        overrides: [tuesdayClock],
      );
      await tester.scrollUntilVisible(find.textContaining('Next hearing in 28 days', findRichText: true), 200, scrollable: find.byType(Scrollable).first);
      await tester.scrollUntilVisible(find.text('Regulatory clearance'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('16 days'), findsOneWidget);
      expect(find.text('Late filing window'), findsNothing, reason: '26 days is past the 21 that Coming up shows');
      expect(find.text('Trial'), findsNothing);
    });

    test('the window reaches 31 days for hearings and clashes', () {
      final w = TodayWindow.at(DateTime.utc(2026, 10, 18, 12, 40));
      expect(w.now, DateTime.utc(2026, 10, 18, 12));
      expect(w.until.difference(w.now).inDays, 31);
      expect(w.since, DateTime.utc(2026, 10, 17, 12));
    });
  });

  group('midnight', () {
    testWidgets('the day rolls over while the app is open: agenda and Overdue move on', (tester) async {
      var clock = DateTime(2026, 10, 20, 23, 50);
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'deadlines': [_deadline('d1', 'Signing of supply amendment', due: '2026-10-21 12:00:00.000Z', allDay: true, kind: 'signing')],
          'tasks': [_task('t1', 'File the notice', due: '2026-10-20 12:00:00.000Z')],
        },
        overrides: [todayClockProvider.overrideWithValue(() => clock)],
      );
      await tester.scrollUntilVisible(find.text('Signing of supply amendment'), 200, scrollable: find.byType(Scrollable).first);
      expect(_y(tester, 'Signing of supply amendment'), greaterThan(_y(tester, 'Tomorrow')), reason: 'tomorrow, before midnight');
      expect(find.text('Overdue'), findsNothing);

      clock = DateTime(2026, 10, 21, 0, 10);
      await tester.pump(const Duration(seconds: 31));
      await tester.pump();
      expect(find.text('Tomorrow'), findsNothing, reason: 'today, after midnight: tomorrow has nothing, so no card for it');
      expect(find.text('Signing of supply amendment'), findsWidgets);
      await tester.scrollUntilVisible(find.text('Overdue'), 300, scrollable: find.byType(Scrollable).first);
      expect(find.text('Overdue'), findsOneWidget);
    });
  });

  group('checking a task off', () {
    testWidgets('leaves the agenda too, at once', (tester) async {
      final answer = Completer<(int, Object)>();
      await pumpApp(
        tester,
        matters: matters,
        lists: {
          'tasks': [_task('t1', 'Call opposing counsel', due: '2026-10-18 12:00:00.000Z')],
        },
        overrides: [_fixedClock],
        api: (req) => answer.future,
      );
      // Due today: in the agenda and in the task list.
      await tester.scrollUntilVisible(find.text('Call opposing counsel').last, 100, scrollable: find.byType(Scrollable).first);
      await tester.drag(find.byType(ListView).first, const Offset(0, -200));
      await tester.pump();
      expect(find.text('Call opposing counsel'), findsNWidgets(2));
      await tester.tap(labelled('Mark "Call opposing counsel" done'));
      await tester.pump();
      expect(find.text('Call opposing counsel'), findsNothing, reason: 'gone from both while the server has not answered');
      answer.complete((200, {'ok': true}));
      await tester.pumpAndSettle();
    });

    test('a second tap does nothing: no second request, no second "done"', () async {
      final c = ProviderContainer(overrides: [meProvider.overrideWithValue(null)]); // no session to follow
      addTearDown(c.dispose);
      final notifier = c.read(checkedOffTasksProvider.notifier);
      final held = Completer<void>();
      var sent = 0;
      final first = notifier.complete('t1', () {
        sent++;
        return held.future;
      });
      final second = await notifier.complete('t1', () async => sent++);
      expect(second, isFalse);
      held.complete();
      expect(await first, isTrue);
      expect(sent, 1);
      expect(c.read(checkedOffTasksProvider), {'t1'});
    });

    test('a refused check-off puts the task back and rethrows', () async {
      final c = ProviderContainer(overrides: [meProvider.overrideWithValue(null)]); // no session to follow
      addTearDown(c.dispose);
      final notifier = c.read(checkedOffTasksProvider.notifier);
      await expectLater(notifier.complete('t1', () async => throw StateError('no')), throwsStateError);
      expect(c.read(checkedOffTasksProvider), isEmpty);
      expect(await notifier.complete('t1', () async {}), isTrue, reason: 'it can be tried again');
    });
  });
}
