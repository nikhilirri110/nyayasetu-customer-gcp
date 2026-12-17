import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/features/approvals/approval_screen.dart';
import 'package:councilgpt_os/features/matter_tabs/browser_tab.dart';
import 'package:councilgpt_os/features/documents/documents_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/issue_detail.dart';
import 'package:councilgpt_os/features/matter_tabs/issues_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/overview_brief.dart';
import 'package:councilgpt_os/features/matter_tabs/overview_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/plan_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/review_tab.dart';
import 'package:councilgpt_os/features/matters/matter_header.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/matters/case_row.dart';
import 'package:councilgpt_os/features/matters/matters_screen.dart';
import 'package:councilgpt_os/features/today/today_data.dart';
import 'package:councilgpt_os/features/today/today_screen.dart';
import 'package:councilgpt_os/ui/lisa_markdown.dart';
import 'package:councilgpt_os/ui/segmented_tabs.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';

/// A Sunday afternoon, so "in 6 days" and the like are stable.
final _now = DateTime.utc(2026, 10, 18, 12);
final _fixedClock = todayClockProvider.overrideWithValue(() => _now);

/// A phone asking for reduced motion: pulsing parts hold still, so the screen can settle.
void _stillMotion(WidgetTester tester) {
  tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
}

Map<String, dynamic> _matter(
  String id,
  String name, {
  String number = '23-0412',
  String client = 'c1',
  String practice = 'Corporate',
  String status = 'active',
  String lisa = 'idle',
  String note = '',
  String objective = '',
  List<String> team = const ['u1'],
  String partner = '',
  Map<String, dynamic>? health,
  String targetDate = '',
}) => {
  ...matterJson(id, name, status: status, lisa: lisa, number: number),
  'client': client,
  'practice': practice,
  'lisa_note': note,
  'objective': objective,
  'team': team,
  'responsible_partner': partner,
  'target_date': targetDate,
  'health': health ?? <String, dynamic>{},
};

Map<String, dynamic> _health({int high = 0, int open = 0, int judgments = 0, int approvals = 0, int total = 0, int reviewed = 0, Map<String, dynamic>? next}) => {
  'high_issues': high,
  'open_issues': open,
  'judgments': judgments,
  'approvals_pending': approvals,
  'sources_total': total,
  'sources_reviewed': reviewed,
  'next_deadline': ?next,
};

final _overviewScroll = find.descendant(of: find.byType(OverviewTab), matching: find.byType(Scrollable)).first;

Map<String, dynamic> _client(String id, String name) => {'id': id, 'collectionName': 'clients', 'name': name};

Map<String, dynamic> _plan(String id, String status, {String matter = 'm1', String objective = 'Close the deal', String summary = ''}) => {
  'id': id,
  'collectionName': 'plans',
  'matter': matter,
  'status': status,
  'objective': objective,
  'summary': summary,
  'created': '2026-10-18 10:00:00.000Z',
};

Map<String, dynamic> _issue(String id, String title, {String status = 'open', String severity = 'medium', String counterparty = '', String section = '', String action = ''}) => {
  'id': id,
  'collectionName': 'issues',
  'matter': 'm1',
  'title': title,
  'status': status,
  'severity': severity,
  'counterparty': counterparty,
  'section': section,
  'action_required': action,
  'created': '2026-10-17 10:00:00.000Z',
};

Map<String, dynamic> _source(String id, String status, {String kind = 'contract', String supersedes = ''}) => {
  'id': id,
  'collectionName': 'sources',
  'matter': 'm1',
  'status': status,
  'kind': kind,
  'supersedes': supersedes,
};

Map<String, dynamic> _wp(String id, String title, {String kind = 'other', String status = 'approved', String content = '', Map<String, dynamic>? data}) => {
  'id': id,
  'collectionName': 'work_products',
  'matter': 'm1',
  'kind': kind,
  'title': title,
  'status': status,
  'content': content,
  'data': data ?? <String, dynamic>{},
  'created': '2026-10-18 09:00:00.000Z',
};

Map<String, dynamic> _brief(String id, String title, {int documents = 3, String status = 'draft'}) => _wp(
  id,
  title,
  status: status,
  content:
      '## Where things stand\n\nThe merger agreement needs the buyer\u2019s consent before any assignment [[E:ev1]]. '
      '${List.filled(6, 'Lisa read the data room and found the points a partner needs first.').join(' ')}\n\n'
      '## Key dates\n\n- Signing on October 24\n- Regulatory filing by November 12\n\n## Open items\n\n'
      '${List.filled(5, 'Several open items remain on the register and need a decision before signing.').join(' ')}\n\nFinal paragraph of the brief.',
  data: {'brief': true, 'documents': documents},
);

Map<String, dynamic> _evidence(String id) => {
  'id': id,
  'collectionName': 'evidence',
  'matter': 'm1',
  'source': 's1',
  'locator': '\u00A711.2(a)',
  'quote': 'The Seller may not assign this Agreement without the Buyer\u2019s prior written consent.',
  'start': 10,
  'end': 60,
  'match': 'exact',
  'verified': true,
  'authority_type': 'client_document',
};

Map<String, dynamic> _deadline(String id, String title, String due, {bool allDay = true, String kind = 'filing'}) => {
  'id': id,
  'collectionName': 'deadlines',
  'matter': 'm1',
  'title': title,
  'status': 'open',
  'due': due,
  'all_day': allDay,
  'kind': kind,
};

void main() {
  final helsinki = _matter(
    'm1',
    'Project Helsinki',
    practice: 'M&A',
    note: 'Reading the data room',
    objective: 'Close the acquisition of Nordvik by the signing date',
    targetDate: '2026-11-03 12:00:00.000Z',
    health: _health(high: 2, open: 5, judgments: 1, approvals: 1, total: 9, reviewed: 4, next: {'title': 'Signing', 'due': '2026-10-24 12:00:00.000Z', 'all_day': true}),
  );
  final clients = [_client('c1', 'Meridian Holdings')];
  // The lists behind Helsinki's numbers: 5 open issues (2 high, 1 for judgment), 9 documents (4 reviewed), signing on Oct 24.
  final helsinkiLists = <String, List<Map<String, dynamic>>>{
    'clients': clients,
    'issues': [
      _issue('i0', 'Assignment needs consent', status: 'needs_judgment', severity: 'high'),
      _issue('i1', 'Change of control', severity: 'high'),
      _issue('i2', 'Notice period', severity: 'low'),
      _issue('i3', 'Governing law'),
      _issue('i4', 'Indemnity cap'),
    ],
    'sources': [for (var i = 0; i < 9; i++) _source('s$i', i < 4 ? 'reviewed' : 'indexed')],
    'deadlines': [_deadline('d1', 'Signing', '2026-10-24 12:00:00.000Z')],
  };
  // A large phone, so all four tabs fit beside More.
  const wide = Size(430, 900);

  group('the matter screen', () {
    testWidgets('tab_query_param_selects_tab', (tester) async {
      final rig = await pumpApp(tester, matters: [helsinki], lists: {'clients': clients}, overrides: [_fixedClock], size: wide);

      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.byType(OverviewTab), findsOneWidget, reason: 'no tab means Overview');

      rig.router.go('/matters/m1?tab=issues');
      await tester.pumpAndSettle();
      expect(find.byType(IssuesTab), findsOneWidget);
      expect(find.byType(OverviewTab), findsNothing);

      // A tab behind "More".
      rig.router.go('/matters/m1?tab=plan');
      await tester.pumpAndSettle();
      expect(find.byType(PlanTab), findsOneWidget);

      // The issue and document a link names reach the tab.
      rig.router.go('/matters/m1?tab=issues&issue=i7');
      await tester.pumpAndSettle();
      // The issue opens over the register, which keeps the link's issue.
      expect(tester.widget<IssuesTab>(find.byType(IssuesTab, skipOffstage: false)).issue, 'i7');
      await tester.pageBack();
      await tester.pumpAndSettle();
      rig.router.go('/matters/m1?tab=documents&doc=d3');
      await tester.pumpAndSettle();
      // The document's page opens over the tab, which keeps the link's document.
      expect(tester.widget<DocumentsTab>(find.byType(DocumentsTab, skipOffstage: false)).doc, 'd3');
      await tester.pageBack();
      await tester.pumpAndSettle();

      // Anything that is not a tab opens Overview.
      rig.router.go('/matters/m1?tab=nonsense');
      await tester.pumpAndSettle();
      expect(find.byType(OverviewTab), findsOneWidget);

      // Choosing a tab changes the body and the address; the matter stays.
      await tester.tap(find.descendant(of: find.byType(SegmentedTabs), matching: find.text('Issues')));
      await tester.pumpAndSettle();
      expect(find.byType(IssuesTab), findsOneWidget);
      expect(rig.router.state.uri.toString(), '/matters/m1?tab=issues');
      await tester.tap(find.descendant(of: find.byType(SegmentedTabs), matching: find.text('Overview')));
      await tester.pumpAndSettle();
      expect(find.byType(OverviewTab), findsOneWidget);
      expect(rig.router.state.uri.toString(), '/matters/m1', reason: 'Overview is the default and needs no query');

      // The rest are under More.
      await tester.tap(find.text('More'));
      await tester.pumpAndSettle();
      for (final label in ['Plan', 'Work', 'Review', 'Graph', 'Activity']) {
        expect(find.text(label), findsWidgets, reason: label);
      }
      await tester.tap(find.text('Review'));
      await tester.pumpAndSettle();
      expect(find.byType(ReviewTab), findsOneWidget);
      expect(rig.router.state.uri.toString(), '/matters/m1?tab=review');
    });

    testWidgets('the tab bar offers Overview, Lisa, Documents and Issues, and hides what the firm has off', (tester) async {
      final rig = await pumpApp(
        tester,
        firmRecord: firmJson(emailTriage: false),
        matters: [helsinki],
        lists: helsinkiLists,
        overrides: [_fixedClock],
        size: wide,
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      final bar = find.byType(SegmentedTabs);
      for (final label in ['Overview', 'Lisa', 'Documents', 'Issues']) {
        expect(find.descendant(of: bar, matching: find.text(label)), findsOneWidget, reason: label);
      }
      // Counts follow the lists: 9 documents, 5 open issues.
      expect(find.descendant(of: bar, matching: find.text('9')), findsOneWidget);
      expect(find.descendant(of: bar, matching: find.text('5')), findsOneWidget);

      // Browser is off for this firm, as are Court and Closure; the graph is on.
      await tester.tap(find.text('More'));
      await tester.pumpAndSettle();
      expect(find.text('Browser'), findsNothing);
      expect(find.text('Court'), findsNothing);
      expect(find.text('Closure'), findsNothing);
      expect(find.text('Graph'), findsOneWidget);
      expect(find.text('Activity'), findsOneWidget);
    });

    testWidgets('a firm with the browser on gets Browser in More', (tester) async {
      final rig = await pumpApp(tester, matters: [helsinki], lists: {'clients': clients}, firmRecord: firmJson(browser: true, calendar: true), overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.tap(find.text('More'));
      await tester.pumpAndSettle();
      expect(find.text('Browser'), findsOneWidget);
      expect(find.text('Court'), findsOneWidget);
      await tester.tap(find.text('Browser'));
      await tester.pumpAndSettle();
      expect(find.byType(BrowserTab), findsOneWidget);
    });

    testWidgets('a link to a tab the firm has off says so', (tester) async {
      final rig = await pumpApp(tester, matters: [helsinki], lists: {'clients': clients}, overrides: [_fixedClock]);
      rig.router.go('/matters/m1?tab=browser');
      await tester.pumpAndSettle();
      expect(find.byType(BrowserTab), findsNothing);
      expect(find.text("Lisa's browser is turned off for your firm."), findsOneWidget);
      // The bar still says where the lawyer is: More is the selected segment.
      expect(tester.getSemantics(find.text('More')), isSemantics(isSelected: true));
      expect(tester.getSemantics(find.text('Overview')), isNot(isSemantics(isSelected: true)));
    });

    testWidgets('the header: one quiet facts line, the name in the serif, one status only when something waits', (tester) async {
      final rig = await pumpApp(tester, matters: [helsinki], approvals: [approvalJson('a1', title: 'Send consent letter')], lists: helsinkiLists, overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();

      final name = find.descendant(of: find.byType(MatterHeader), matching: find.text('Project Helsinki'));
      expect(name, findsOneWidget);
      expect(tester.widget<Text>(name).style?.fontFamily, 'Newsreader');
      expect(find.descendant(of: find.byType(MatterHeader), matching: find.text('#23-0412  ·  Meridian Holdings  ·  Next Oct 24')), findsOneWidget);
      // The one thing waiting on the lawyer, and nothing that only says all is quiet.
      expect(find.descendant(of: find.byType(MatterHeader), matching: find.text('1 to review')), findsOneWidget);
      for (final quiet in ['Lisa · Idle', 'Reading the data room', '5 open · 2 high', '4 of 9 reviewed', 'No open issues']) {
        expect(find.descendant(of: find.byType(MatterHeader), matching: find.text(quiet)), findsNothing, reason: quiet);
      }
      // It opens the tab where it waits.
      await tester.tap(find.text('1 to review'));
      await tester.pumpAndSettle();
      expect(rig.router.state.uri.toString(), startsWith('/matters/m1?tab=issues'));
    });

    testWidgets("the Lisa tab follows Lisa live", (tester) async {
      _stillMotion(tester);
      final live = StreamController<RecordModel>();
      addTearDown(live.close);
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {'clients': clients},
        overrides: [_fixedClock],
        liveRecordOverride: (q) => q.collection == 'matters' ? live.stream : null,
      );
      rig.router.go('/matters/m1?tab=lisa');
      live.add(RecordModel.fromJson(_matter('m1', 'Project Helsinki', lisa: 'idle', note: 'Reading the data room')));
      await tester.pumpAndSettle();
      expect(find.text('Lisa · Idle'), findsWidgets);
      expect(find.text('Reading the data room'), findsWidgets);

      // Lisa starts a plan: the dot, the word and the note change with no reload.
      live.add(RecordModel.fromJson(_matter('m1', 'Project Helsinki', lisa: 'running', note: 'Reviewing the share purchase agreement', health: _health(open: 7, high: 3))));
      await tester.pumpAndSettle();
      expect(find.text('Lisa · Running'), findsWidgets);
      expect(find.text('Reviewing the share purchase agreement'), findsWidgets);
      expect(find.text('Lisa · Idle'), findsNothing);
    });

    testWidgets('switching tabs leaves the header alone', (tester) async {
      final rig = await pumpApp(tester, matters: [helsinki], lists: {'clients': clients}, overrides: [_fixedClock], size: wide);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      final element = tester.element(find.byType(MatterHeader));
      var builds = 0;
      MatterHeader.debugOnBuild = () => builds++;
      addTearDown(() => MatterHeader.debugOnBuild = null);

      await tester.tap(find.descendant(of: find.byType(SegmentedTabs), matching: find.text('Documents')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(SegmentedTabs), matching: find.text('Issues')));
      await tester.pumpAndSettle();
      rig.router.go('/matters/m1?tab=lisa');
      await tester.pumpAndSettle();

      expect(tester.element(find.byType(MatterHeader)), same(element), reason: 'the same header, not a new one');
      expect(builds, 0, reason: 'not even built again');
    });

    testWidgets('on scroll the header collapses to the name and status', (tester) async {
      final issues = [for (var i = 0; i < 12; i++) _issue('i$i', 'Finding number $i', status: 'needs_judgment', severity: 'high')];
      final rig = await pumpApp(tester, matters: [helsinki], lists: {'clients': clients, 'issues': issues}, overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();

      double opacity() => tester.widget<AnimatedOpacity>(find.descendant(of: find.byType(CompactMatterTitle), matching: find.byType(AnimatedOpacity))).opacity;
      expect(opacity(), 0, reason: 'at rest the big header shows the name');
      final tabsTop = tester.getRect(find.byType(SegmentedTabs)).top;
      expect(tabsTop, greaterThan(150), reason: 'the whole header sits above the tabs');

      await tester.drag(find.byType(OverviewTab), const Offset(0, -400));
      await tester.pumpAndSettle();
      expect(opacity(), 1, reason: 'scrolled away: the pinned bar names the matter');
      // The header went up under the pinned bar; the bar and the tabs stay on screen.
      expect(tester.getRect(find.byType(SegmentedTabs)).top, lessThan(tabsTop - 100));
      expect(tester.getRect(find.byType(SegmentedTabs)).top, lessThan(120));
      expect(find.descendant(of: find.byType(CompactMatterTitle), matching: find.text('Project Helsinki')), findsOneWidget);

      await tester.drag(find.byType(OverviewTab), const Offset(0, 1500));
      await tester.pumpAndSettle();
      expect(opacity(), 0);
    });

    testWidgets('header, tab badges and Overview tiles agree, from the live lists', (tester) async {
      // The stored health is stale (it says nothing is open); the lists are the truth.
      final stale = _matter('m1', 'Project Helsinki', health: _health(total: 0));
      final rig = await pumpApp(
        tester,
        matters: [stale],
        approvals: [approvalJson('a1', title: 'Send consent letter'), approvalJson('a2', title: 'Send reminder')],
        lists: {
          'clients': clients,
          'issues': [
            _issue('i1', 'One', status: 'needs_judgment', severity: 'high'),
            _issue('i2', 'Two', severity: 'high'),
            _issue('i3', 'Three'),
            _issue('i4', 'Four', severity: 'low'),
            _issue('i5', 'Five', status: 'needs_judgment'),
            _issue('i6', 'Old', status: 'resolved', severity: 'high'),
            _issue('i7', 'Gone', status: 'superseded', severity: 'high'),
          ],
          'sources': [
            _source('s1', 'reviewed'),
            _source('s2', 'reviewed'),
            _source('s3', 'indexed'),
            _source('s4', 'indexed', supersedes: 's3'),
            _source('s5', 'reviewed', kind: 'playbook'),
          ],
          'deadlines': [_deadline('d0', 'Old filing', '2026-10-10 12:00:00.000Z'), _deadline('d1', 'Signing', '2026-10-24 12:00:00.000Z')],
        },
        overrides: [_fixedClock],
        size: wide,
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      final header = find.byType(MatterHeader);
      final bar = find.byType(SegmentedTabs);

      // 5 open (one resolved, one superseded left out); the header's one status is the 2 judgments.
      expect(find.descendant(of: bar, matching: find.text('5')), findsOneWidget, reason: 'the Issues badge');
      expect(find.descendant(of: header, matching: find.text('2 to review')), findsOneWidget);
      // Documents: s3 is replaced by s4, so four are current.
      expect(find.descendant(of: bar, matching: find.text('4')), findsOneWidget, reason: 'the Documents badge');
      // The next date from today on, not the one already past.
      expect(find.descendant(of: header, matching: find.textContaining('Next Oct 24')), findsOneWidget);

      // Overview says the same.
      expect(find.descendant(of: find.byType(OverviewTab), matching: find.text('67%')), findsOneWidget);
      expect(find.descendant(of: find.byType(OverviewTab), matching: find.text('2 of 3')), findsOneWidget);
      expect(find.descendant(of: find.byType(OverviewTab), matching: find.text('5 open')), findsOneWidget);
      expect(find.descendant(of: find.byType(OverviewTab), matching: find.text('Signing · in 6 days')), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('2 high priority, 5 open')), findsOneWidget);
    });

    testWidgets('switching tab keeps Back: Today, a matter, another tab, Back is Today', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [matterJson('m1', 'Project Helsinki')],
        lists: {
          'issues': [
            {'id': 'i1', 'collectionName': 'issues', 'matter': 'm1', 'status': 'needs_judgment', 'severity': 'high', 'title': 'Change of control clause', 'updated': '2026-10-18 10:00:00.000Z'},
          ],
        },
        overrides: [_fixedClock],
        size: wide,
      );
      await tester.tap(find.text('Change of control clause'));
      await tester.pumpAndSettle();
      // The issue opens over its register; Back returns to the register.
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byType(IssuesTab), findsOneWidget);
      final header = tester.element(find.byType(MatterHeader));

      await tester.tap(find.descendant(of: find.byType(SegmentedTabs), matching: find.text('Documents')));
      await tester.pumpAndSettle();
      expect(find.byType(DocumentsTab), findsOneWidget);
      expect(rig.router.state.uri.toString(), '/matters/m1?tab=documents', reason: 'the address follows');
      expect(tester.element(find.byType(MatterHeader)), same(header), reason: 'the page was kept, not rebuilt');

      await tester.tap(find.descendant(of: find.byType(SegmentedTabs), matching: find.text('Overview')));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(MatterScreen), findsNothing);
      expect(find.byType(TodayScreen), findsOneWidget, reason: 'Back goes to where the matter was opened from');
    });

    testWidgets('walled_user_sees_no_access_state', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        liveRecordOverride: (q) => q.collection == 'matters' ? Stream<RecordModel>.error(const ApiError(ApiErrorKind.notFound, 'x', status: 404)) : null,
        api: (req) async {
          if (req.url.path == '/api/os/matters/m1/closure') {
            return (403, <String, Object>{'error': 'You are screened from this matter by an ethical wall'});
          }
          return (404, <String, Object>{'error': 'no script'});
        },
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();

      expect(find.text("You don't have access to this"), findsOneWidget);
      expect(find.textContaining('An ethical wall separates you from this matter'), findsOneWidget);
      // Nothing about the matter is shown, and the person is still signed in, on the same page.
      expect(find.text('Project Helsinki'), findsNothing);
      expect(find.byType(MatterHeader), findsNothing);
      expect(rig.location, '/matters/m1');
      expect(rig.store.token, isNotEmpty);
      expect(rig.requests.where((r) => r.$2 == '/api/os/matters/m1/closure'), hasLength(1));
    });

    testWidgets('a matter the person is not on the team of, and one that was removed', (tester) async {
      final rig = await pumpApp(
        tester,
        liveRecordOverride: (q) => q.collection == 'matters' ? Stream<RecordModel>.error(const ApiError(ApiErrorKind.forbidden, 'x', status: 403)) : null,
        api: (req) async => req.url.path == '/api/os/matters/m1/closure'
            ? (403, <String, Object>{'error': 'You are not on this matter team'})
            : (404, <String, Object>{'error': 'Matter not found'}),
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text("You don't have access to this"), findsOneWidget);
      expect(find.textContaining('Matters are visible only to their team'), findsOneWidget);

      rig.router.go('/matters/gone');
      await tester.pumpAndSettle();
      expect(find.text('This was removed'), findsOneWidget);
      expect(rig.store.token, isNotEmpty, reason: 'never a sign-out');
    });

    testWidgets('a matter that cannot be reached right now offers to try again', (tester) async {
      final rig = await pumpApp(
        tester,
        liveRecordOverride: (q) => q.collection == 'matters' ? Stream<RecordModel>.error(ApiError.network()) : null,
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text("You're offline"), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });
  });

  group('Overview', () {
    testWidgets('objective, target, Lisa, numbers, next deadline', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        approvals: [approvalJson('a1', title: 'Send consent letter', requiredRole: 'partner', matter: 'm1')],
        lists: {
          'clients': clients,
          'issues': [
            _issue('i1', 'Assignment needs consent', status: 'needs_judgment', severity: 'high', counterparty: 'Nordvik AB', section: '12.3', action: 'Decide.\n\nWhy this needs you: the clause conflicts with our playbook.'),
            _issue('i2', 'Notice period is short', status: 'open', severity: 'low'),
            _issue('i3', 'Old finding', status: 'resolved', severity: 'high'),
          ],
          'deadlines': [_deadline('d1', 'Signing', '2026-10-24 12:00:00.000Z'), _deadline('d2', 'Regulatory filing', '2026-11-12 12:00:00.000Z')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();

      expect(find.text('Close the acquisition of Nordvik by the signing date'), findsOneWidget);
      expect(find.textContaining('Target Nov 3, 2026'), findsOneWidget);
      expect(find.textContaining('16 days to go'), findsOneWidget);
      expect(find.text('Reading the data room'), findsWidgets, reason: 'Lisa note on the card');

      // Tiles: 1 high (resolved ones do not count), 1 judgment, 1 approval, 44%, next deadline.
      expect(find.text('44%'), findsOneWidget);
      expect(find.text('4 of 9'), findsOneWidget);
      expect(find.text('Oct 24'), findsOneWidget);
      expect(find.text('Signing · in 6 days'), findsOneWidget);

      // What needs a lawyer: the issue, why, and the approval.
      await tester.scrollUntilVisible(find.text('Assignment needs consent'), 200, scrollable: _overviewScroll);
      expect(find.text('Assignment needs consent'), findsOneWidget);
      expect(find.text('the clause conflicts with our playbook.'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('Send consent letter'), 200, scrollable: _overviewScroll);
      expect(find.text('Partner approval'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('Regulatory filing'), 200, scrollable: _overviewScroll);
      expect(find.text('Regulatory filing'), findsOneWidget);
    });

    testWidgets('a judgment opens its issue in Issues', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {
          'clients': clients,
          'issues': [_issue('i1', 'Assignment needs consent', status: 'needs_judgment', severity: 'high')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Assignment needs consent'), 200, scrollable: _overviewScroll);
      await tester.drag(_overviewScroll, const Offset(0, -150));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Assignment needs consent'));
      await tester.pumpAndSettle();
      expect(tester.widget<IssuesTab>(find.byType(IssuesTab, skipOffstage: false)).issue, 'i1');
      expect(find.byType(IssueDetail), findsOneWidget, reason: 'the issue opens over the register');
      expect(rig.router.state.uri.toString(), '/matters/m1?tab=issues&issue=i1');
    });

    testWidgets('an approval opens its screen', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        approvals: [approvalJson('a1', title: 'Send consent letter')],
        lists: {'clients': clients},
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Send consent letter'), 200, scrollable: _overviewScroll);
      // Clear of the bar pinned over the foot of the page.
      await tester.drag(_overviewScroll, const Offset(0, -150));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send consent letter'));
      await tester.pumpAndSettle();
      expect(find.byType(ApprovalScreen), findsOneWidget);
      expect(tester.widget<ApprovalScreen>(find.byType(ApprovalScreen)).id, 'a1');
      expect(rig.router.routerDelegate.currentConfiguration.last.matchedLocation, '/approvals/a1');
    });

    testWidgets('plans that cannot be loaded: no composer, the failure says so', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [_matter('m1', 'Project Helsinki', objective: 'Close the deal')],
        overrides: [_fixedClock],
        liveOverride: (q) => q.collection == 'plans' ? Stream<List<RecordModel>>.error(const ApiError(ApiErrorKind.server, 'down', status: 500)) : null,
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text("Couldn't load this."), findsOneWidget);
      expect(find.text('Change objective'), findsNothing);
      expect(find.text('Give Lisa the objective'), findsNothing);
      expect(find.text('No plan yet. Give Lisa the objective.'), findsNothing);
    });

    testWidgets('the Approvals tile opens Approvals', (tester) async {
      final rig = await pumpApp(tester, matters: [helsinki], approvals: [approvalJson('a1', title: 'Send consent letter')], lists: {'clients': clients}, overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.bySemanticsLabel('1 approval waiting for you'));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('1 approval waiting for you'));
      await tester.pumpAndSettle();
      expect(rig.location, '/approvals');
      expect(find.byType(MatterScreen), findsNothing);
    });

    testWidgets('the matter brief reads cut short, unfolds, and its citations open the evidence', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {
          'clients': clients,
          'work_products': [_brief('w1', 'Matter brief: Project Helsinki', documents: 12)],
          'evidence': [_evidence('ev1')],
          'sources': [_source('s1', 'reviewed')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(find.text('MATTER BRIEF'), 200, scrollable: _overviewScroll);
      expect(find.text('Where things stand'), findsOneWidget);
      expect(find.textContaining('3 hours ago \u00B7 from 12 documents'), findsOneWidget);
      // Cut short: the last paragraph lies below the clip, out of sight.
      final clip = find.descendant(of: find.byType(MatterBriefSection), matching: find.byType(ClipRect));
      expect(tester.getRect(clip).height, lessThan(300));
      expect(tester.getRect(find.textContaining('Final paragraph')).top, greaterThanOrEqualTo(tester.getRect(clip).bottom));
      expect(find.text('Read full brief'), findsOneWidget);

      // The mark in the brief is a numbered chip, and it opens the evidence.
      await tester.ensureVisible(find.byType(CitationChip));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(CitationChip));
      await tester.pumpAndSettle();
      expect(find.textContaining('prior written consent'), findsWidgets);
      expect(find.text('Quote verified against source'), findsOneWidget);
      await tester.tap(find.byTooltip('Close'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Read full brief'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.textContaining('Final paragraph'), 200, scrollable: _overviewScroll);
      expect(find.descendant(of: find.byType(MatterBriefSection), matching: find.byType(ClipRect)), findsNothing);
      expect(find.textContaining('Final paragraph'), findsOneWidget);
      expect(find.text('Show less'), findsOneWidget);
    });

    testWidgets('no brief, or only a replaced one: no Matter brief section', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {
          'clients': clients,
          'work_products': [_brief('w1', 'Old brief', status: 'superseded'), _wp('w2', 'Diligence memo', kind: 'diligence_memo')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('MATTER BRIEF'), findsNothing);
    });

    testWidgets('what changed lists the change report and the new and changed issues, and opens them', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {
          'clients': clients,
          'work_products': [_wp('w9', 'Changes since the amended draft', kind: 'change_report')],
          'issues': [
            {..._issue('i1', 'Indemnity cap lowered'), 'change': 'changed', 'change_note': 'Cap moved from 10M to 5M'},
            {..._issue('i2', 'New non-compete'), 'change': 'new'},
            {..._issue('i3', 'Same as before'), 'change': 'unchanged'},
          ],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(find.text('WHAT CHANGED'), 200, scrollable: _overviewScroll);
      expect(find.text('Changes since the amended draft'), findsOneWidget);
      expect(find.textContaining('Change report \u00B7 '), findsOneWidget);
      expect(find.text('Indemnity cap lowered'), findsOneWidget);
      expect(find.text('Cap moved from 10M to 5M'), findsOneWidget);
      expect(find.text('New non-compete'), findsOneWidget);
      expect(find.text('Same as before'), findsNothing);
      expect(find.text('Changed'), findsOneWidget);
      expect(find.text('New'), findsOneWidget);
      expect(find.text('Show in register'), findsOneWidget);

      await tester.ensureVisible(find.text('New non-compete'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('New non-compete'));
      await tester.pumpAndSettle();
      expect(rig.router.state.uri.toString(), '/matters/m1?tab=issues&issue=i2');
    });

    testWidgets('Show in register opens the Issues tab filtered to changed, and the filter survives in the address', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {
          'clients': clients,
          'issues': [{..._issue('i2', 'New non-compete'), 'change': 'new'}],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Show in register'), 200, scrollable: _overviewScroll);
      await tester.ensureVisible(find.text('Show in register'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Show in register'));
      await tester.pumpAndSettle();

      expect(rig.router.state.uri.toString(), '/matters/m1?tab=issues&view=changed');
      expect(tester.widget<IssuesTab>(find.byType(IssuesTab)).view, 'changed');

      // A link carries it too.
      rig.router.go('/matters/m1?tab=overview');
      await tester.pumpAndSettle();
      rig.router.go('/matters/m1?tab=issues&view=changed');
      await tester.pumpAndSettle();
      expect(tester.widget<IssuesTab>(find.byType(IssuesTab)).view, 'changed');
    });

    testWidgets('the change report opens as a work product', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {'clients': clients, 'work_products': [_wp('w9', 'Changes since the amended draft', kind: 'change_report')]},
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Changes since the amended draft'), 200, scrollable: _overviewScroll);
      expect(find.text('Show in register'), findsNothing, reason: 'no changed issues to show');
      await tester.ensureVisible(find.text('Changes since the amended draft'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Changes since the amended draft'));
      await tester.pumpAndSettle();
      expect(rig.router.routerDelegate.currentConfiguration.last.matchedLocation, '/work/w9');
    });

    testWidgets('nothing changed: no What changed section', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {'clients': clients, 'issues': [{..._issue('i3', 'Same as before'), 'change': 'unchanged'}]},
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('WHAT CHANGED'), findsNothing);
    });

    testWidgets('a matter with nothing yet reads plainly', (tester) async {
      final rig = await pumpApp(tester, matters: [_matter('m1', 'New matter')], overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('No objective yet'), findsOneWidget);
      expect(find.text('Give Lisa the objective'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('No upcoming deadlines.'), 200, scrollable: _overviewScroll);
      expect(find.text('Nothing is waiting on a lawyer.'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('No activity yet.'), 200, scrollable: _overviewScroll);
      expect(find.text('No activity yet.'), findsOneWidget);
    });

    testWidgets('a proposed plan is offered for review, never approved from here', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [helsinki],
        lists: {
          'clients': clients,
          'plans': [_plan('p1', 'proposed', summary: 'Read the data room, then draft the memo.')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('A plan is ready for your review.'), findsOneWidget);
      expect(find.text('Read the data room, then draft the memo.'), findsOneWidget);
      expect(find.text('Change objective'), findsNothing, reason: 'the composer waits while a plan is open');
      await tester.tap(find.text('Review plan'));
      await tester.pumpAndSettle();
      expect(find.byType(PlanTab), findsOneWidget);
      expect(rig.requests.where((r) => r.$1 == 'POST'), isEmpty);
    });

    testWidgets('a plan being compiled shows Lisa drafting it', (tester) async {
      _stillMotion(tester);
      final rig = await pumpApp(
        tester,
        matters: [_matter('m1', 'Project Helsinki', lisa: 'planning', note: 'Drafting a plan for your objective')],
        lists: {
          'plans': [_plan('p1', 'compiling', objective: 'Prepare the diligence report')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('Lisa is drafting a plan…'), findsOneWidget);
      expect(find.text('“Prepare the diligence report”'), findsOneWidget);
      expect(find.text('Nothing runs until you approve the plan.'), findsOneWidget);
      expect(find.text('Give Lisa the objective'), findsNothing);
    });

    testWidgets('an archived matter cannot be given a new objective', (tester) async {
      final rig = await pumpApp(tester, matters: [_matter('m1', 'Old matter', status: 'archived')], overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('Give Lisa the objective'), findsNothing);
    });

    testWidgets('a paralegal is not offered the objective', (tester) async {
      final rig = await pumpApp(tester, role: 'paralegal', matters: [_matter('m1', 'Project Helsinki')], overrides: [_fixedClock]);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('Give Lisa the objective'), findsNothing);
    });
  });

  group('the objective', () {
    testWidgets('objective_submit_shows_compiling_plan', (tester) async {
      _stillMotion(tester);
      final rig = await pumpApp(
        tester,
        matters: [_matter('m1', 'Project Helsinki', objective: '')],
        overrides: [_fixedClock],
        api: (req) async => req.url.path == '/api/os/matters/m1/objective' ? (200, <String, Object>{'plan': 'p9'}) : (404, <String, Object>{'error': 'no script'}),
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(find.text('Lisa is drafting a plan…'), findsNothing);

      await tester.tap(find.text('Give Lisa the objective'));
      await tester.pumpAndSettle();
      expect(find.text('Give Lisa the objective'), findsWidgets);
      expect(find.text('She proposes a plan. Nothing runs until you approve it.'), findsOneWidget);

      // Too short: said at once, nothing sent.
      await tester.enterText(find.byType(TextField), 'Short');
      await tester.tap(find.text('Plan it'));
      await tester.pumpAndSettle();
      expect(find.text('Describe the outcome in a sentence.'), findsOneWidget);
      expect(rig.requests.where((r) => r.$1 == 'POST'), isEmpty);

      await tester.enterText(find.byType(TextField), '  Prepare the diligence report and keep us ready for signing  ');
      await tester.tap(find.text('Plan it'));
      await tester.pumpAndSettle();

      // One request, with the trimmed objective.
      final posts = rig.requests.where((r) => r.$1 == 'POST').toList();
      expect(posts, hasLength(1));
      expect(posts.single.$2, '/api/os/matters/m1/objective');
      expect(jsonDecode(posts.single.$3! as String), {'objective': 'Prepare the diligence report and keep us ready for signing'});

      // The sheet closes and the plan shows compiling at once (before realtime brings it).
      expect(find.text('She proposes a plan. Nothing runs until you approve it.'), findsNothing);
      expect(find.text('Lisa is drafting a plan…'), findsOneWidget);
      expect(find.text('“Prepare the diligence report and keep us ready for signing”'), findsOneWidget);
      expect(find.text('Lisa is drafting a plan. You approve it before anything runs.'), findsOneWidget, reason: 'the toast');
      expect(find.text('Give Lisa the objective'), findsNothing);
    });

    testWidgets('a refusal from the server stays in the sheet with its words', (tester) async {
      final rig = await pumpApp(
        tester,
        matters: [_matter('m1', 'Project Helsinki', objective: 'Close the deal')],
        overrides: [_fixedClock],
        api: (req) async => (409, <String, Object>{'error': 'Lisa is already working on a plan for this matter. Pause or finish it first.'}),
      );
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Change objective'));
      await tester.pumpAndSettle();
      // The matter's own objective is offered to pick up and reword.
      expect(find.text('Close the deal'), findsWidgets);
      await tester.enterText(find.byType(TextField), 'Tell me what changed in the new uploads');
      await tester.tap(find.text('Plan it'));
      await tester.pumpAndSettle();
      expect(find.text('Lisa is already working on a plan for this matter. Pause or finish it first.'), findsOneWidget);
      expect(find.text('Plan it'), findsOneWidget, reason: 'the sheet is still open to try again');
      expect(find.text('Lisa is drafting a plan…'), findsNothing);
    });

    testWidgets('an example fills the field; a second tap while sending sends once', (tester) async {
      var calls = 0;
      final rig = await pumpApp(
        tester,
        matters: [_matter('m1', 'Project Helsinki')],
        overrides: [_fixedClock],
        api: (req) async {
          calls++;
          await Future<void>.delayed(const Duration(milliseconds: 300));
          return (200, <String, Object>{'plan': 'p1'});
        },
      );
      _stillMotion(tester);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Give Lisa the objective'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('What is due in the next 30 days, and what is missing from the file?'));
      await tester.pump();
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, startsWith('What is due in the next 30 days'));
      await tester.tap(find.text('Plan it'));
      await tester.pump();
      await tester.tap(find.descendant(of: find.byType(BottomSheet), matching: find.byType(FilledButton)), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(calls, 1);
    });
  });

  group('Matters list', () {
    final meridian = _matter(
      'm1',
      'Project Helsinki',
      number: '23-0412',
      practice: 'M&A',
      lisa: 'waiting',
      note: 'Waiting for your approval',
      team: ['u1'],
      health: _health(high: 2, judgments: 1, approvals: 1, total: 9, reviewed: 4, next: {'title': 'Signing', 'due': '2026-10-24 12:00:00.000Z', 'all_day': true}),
    );
    final kaveri = _matter('m2', 'Kaveri Textiles v. Union', number: '22-1020', client: 'c2', practice: 'Litigation', lisa: 'idle', team: ['u2'], partner: 'u1');
    final carnation = _matter('m3', 'Project Carnation', number: '21-0007', client: 'c1', practice: 'M&A', status: 'on_hold', team: ['u2']);
    final old = _matter('m4', 'Old Lease Dispute', number: '19-0003', client: 'c2', practice: 'Litigation', status: 'archived', team: ['u1']);
    final lists = {
      'clients': [_client('c1', 'Meridian Holdings'), _client('c2', 'Kaveri Textiles')],
    };

    testWidgets('500 matters: only the rows on screen are built, and a long fling settles cleanly', (tester) async {
      final many = [
        for (var i = 0; i < 500; i++)
          _matter('x$i', 'Matter number $i', number: '26-${i.toString().padLeft(4, '0')}', team: ['u1'], health: _health(open: i % 7, high: i % 3)),
      ];
      final rig = await pumpApp(tester, matters: many, lists: lists, overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      expect(find.byType(CaseRow).evaluate().length, lessThan(30), reason: 'built as they scroll into view');
      await tester.fling(find.byType(CaseRow).first, const Offset(0, -6000), 8000);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byType(CaseRow).evaluate().length, lessThan(30));
    });

    testWidgets('each row: the name, one line of facts, and one thing on the right', (tester) async {
      final rig = await pumpApp(tester, matters: [meridian, kaveri, carnation, old], lists: lists, overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();

      expect(find.byType(MattersScreen), findsOneWidget);
      expect(find.text('Project Helsinki'), findsOneWidget);
      expect(find.text('#23-0412 · Meridian Holdings'), findsOneWidget);
      // Waiting on the lawyer: one status, in a word or two; not the date as well.
      expect(find.text('Your turn'), findsOneWidget);
      expect(find.text('Oct 24'), findsNothing, reason: 'one accent per row');
      expect(find.text('Waiting for your approval'), findsNothing);
      // Nothing waiting and no date: the status, quietly.
      expect(find.text('On hold'), findsOneWidget);
      // Archived matters are behind the filter and not in the main list.
      expect(find.text('Old Lease Dispute'), findsNothing);
    });

    testWidgets('a quiet row shows its next date, in the site\'s order', (tester) async {
      final quiet = _matter('m5', 'Project Quiet', number: '20-0001', client: 'c1', team: ['u1'], health: _health(next: {'title': 'Signing', 'due': '2026-10-24 12:00:00.000Z', 'all_day': true}));
      final rig = await pumpApp(tester, matters: [quiet], lists: lists, overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      expect(find.text('Oct 24'), findsOneWidget);
    });

    testWidgets('a row opens the matter, and back returns to the list', (tester) async {
      final rig = await pumpApp(tester, matters: [meridian, kaveri], lists: lists, overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Kaveri Textiles v. Union'));
      await tester.pumpAndSettle();
      expect(find.byType(MatterScreen), findsOneWidget);
      expect(tester.widget<MatterScreen>(find.byType(MatterScreen)).id, 'm2');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(MattersScreen), findsOneWidget);
      expect(find.byType(MatterScreen), findsNothing);
    });

    testWidgets('search narrows by name, client, number and practice', (tester) async {
      final rig = await pumpApp(tester, matters: [meridian, kaveri, carnation], lists: lists, overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'kaveri');
      await tester.pumpAndSettle();
      expect(find.text('Kaveri Textiles v. Union'), findsOneWidget);
      expect(find.text('Project Helsinki'), findsNothing);

      await tester.enterText(find.byType(TextField), '23-0412');
      await tester.pumpAndSettle();
      expect(find.text('Project Helsinki'), findsOneWidget);
      expect(find.text('Kaveri Textiles v. Union'), findsNothing);

      await tester.enterText(find.byType(TextField), 'litigation');
      await tester.pumpAndSettle();
      expect(find.text('Kaveri Textiles v. Union'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'zzz');
      await tester.pumpAndSettle();
      expect(find.text('No matters match'), findsOneWidget);
      await tester.tap(find.text('Clear filters'));
      await tester.pumpAndSettle();
      expect(find.text('Project Helsinki'), findsOneWidget);
    });

    testWidgets('filters: one menu for mine, status, practice and archived', (tester) async {
      final rig = await pumpApp(tester, matters: [meridian, kaveri, carnation, old], lists: lists, overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      Finder option(String label) => find.descendant(of: find.byType(BottomSheet), matching: find.text(label));
      Future<void> menu(String pick) async {
        await tester.tap(find.byKey(const Key('matters-filter')));
        await tester.pumpAndSettle();
        await tester.tap(option(pick));
        await tester.pumpAndSettle();
      }

      // Mine: on the team, or the responsible partner (u1 is both for Helsinki and Kaveri).
      await menu('Mine');
      expect(find.text('Project Helsinki'), findsOneWidget);
      expect(find.text('Kaveri Textiles v. Union'), findsOneWidget);
      expect(find.text('Project Carnation'), findsNothing);
      expect(find.byKey(const Key('matters-active-filters')), findsOneWidget, reason: 'what is on, under the search');
      await menu('Mine');
      expect(find.text('Project Carnation'), findsOneWidget);
      expect(find.byKey(const Key('matters-active-filters')), findsNothing);

      // Status: the menu, then its choices.
      await menu('Status');
      await tester.tap(option('On hold'));
      await tester.pumpAndSettle();
      expect(find.text('Project Carnation'), findsOneWidget);
      expect(find.text('Project Helsinki'), findsNothing);
      await menu('Status');
      await tester.tap(option('Needs you'));
      await tester.pumpAndSettle();
      expect(find.text('Project Helsinki'), findsOneWidget);
      expect(find.text('Project Carnation'), findsNothing);
      // Clear, under the search.
      await tester.tap(find.text('Clear'));
      await tester.pumpAndSettle();
      expect(find.text('Project Carnation'), findsOneWidget);

      // Practice: only the practices there are (archived ones count too).
      await menu('Practice');
      expect(option('Corporate'), findsNothing);
      await tester.tap(option('Litigation'));
      await tester.pumpAndSettle();
      expect(find.text('Kaveri Textiles v. Union'), findsOneWidget);
      expect(find.text('Project Helsinki'), findsNothing);
      await menu('Practice');
      await tester.tap(option('Any practice'));
      await tester.pumpAndSettle();
      expect(find.text('Project Helsinki'), findsOneWidget);

      // Archived: on its own, and it empties the rest.
      await menu('Archived (1)');
      expect(find.text('Old Lease Dispute'), findsOneWidget);
      expect(find.text('Project Helsinki'), findsNothing);
      await menu('Archived (1)');
      expect(find.text('Old Lease Dispute'), findsNothing);
      expect(find.text('Project Helsinki'), findsOneWidget);
    });

    testWidgets('a matter list with nothing in it says so and offers a new matter', (tester) async {
      final rig = await pumpApp(tester, matters: const [], overrides: [_fixedClock]);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      expect(find.text('No matters yet'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'New matter'), findsOneWidget);
    });

    testWidgets('a list that fails to load says so and offers to try again', (tester) async {
      final rig = await pumpApp(
        tester,
        liveOverride: (q) => q.collection == 'matters' && (q.fields ?? '').contains('lisa_note') && !(q.fields ?? '').contains('objective')
            ? Stream<List<RecordModel>>.error(const ApiError(ApiErrorKind.server, 'down', status: 500))
            : null,
      );
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      expect(find.text("Couldn't load matters"), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });

    testWidgets('client names are looked up 50 ids at a time', (tester) async {
      final many = [for (var i = 0; i < 120; i++) _matter('m$i', 'Matter $i', number: 'N-$i', client: 'client$i')];
      final rig = await pumpApp(
        tester,
        matters: many,
        lists: {
          'clients': [for (var i = 0; i < 120; i++) _client('client$i', 'Client $i')],
        },
        overrides: [_fixedClock],
      );
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      final lookups = rig.queries.where((q) => q.collection == 'clients' && q.fields == 'id,name').map((q) => q.filter).toSet();
      expect(lookups, hasLength(3), reason: '120 clients: 50 + 50 + 20');
      for (final f in lookups) {
        expect(RegExp(r"id = '").allMatches(f).length, lessThanOrEqualTo(50));
        expect(f.length, lessThan(3000));
      }
      expect({for (final f in lookups) ...RegExp(r"id = '(\w+)'").allMatches(f).map((m) => m[1])}, hasLength(120));
      expect(find.textContaining('Client 0'), findsOneWidget);
    });

    testWidgets('big text on a small phone, dark: everything fits', (tester) async {
      final rig = await pumpApp(tester, matters: [meridian, kaveri], lists: lists, overrides: [_fixedClock], size: const Size(320, 640), textScale: 2, dark: true);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      // The header may fill a small screen at this size; it scrolls away to the tab.
      await tester.drag(find.byType(NestedScrollView), const Offset(0, -600));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byType(OverviewTab), findsOneWidget);
      expect(find.byType(SegmentedTabs), findsOneWidget);
    });
  });
}
