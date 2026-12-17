import 'dart:async';

import 'package:councilgpt_os/app/account_sheet.dart';
import 'package:councilgpt_os/app/ask_sheet.dart';
import 'package:councilgpt_os/data/models.dart' show Firm;
import 'package:councilgpt_os/app/lisa_orb.dart';
import 'package:councilgpt_os/app/tab_bar.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/features/calendar/calendar_screen.dart';
import 'package:councilgpt_os/features/work/work_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:councilgpt_os/ui/avatar.dart';
import 'package:councilgpt_os/features/approvals/approval_screen.dart';
import 'package:councilgpt_os/features/approvals/approvals_screen.dart';
import 'package:councilgpt_os/features/approvals/pending_approvals.dart';
import 'package:councilgpt_os/features/inbox/inbox_screen.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/matters/matters_screen.dart';
import 'package:councilgpt_os/features/settings/settings_screen.dart';
import 'package:councilgpt_os/features/today/today_screen.dart';
import 'package:flutter/cupertino.dart' show CupertinoIcons;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import 'app_rig.dart';

/// Text inside the open bottom sheet (Today behind it has words of its own).
Finder inSheet(String text) => find.descendant(of: find.byType(BottomSheet), matching: find.text(text));

Finder tab(String label) => find.descendant(of: find.byType(AppTabBar), matching: find.text(label));

void main() {
  group('the Approvals badge, as the web counts it', () {
    test('the server leaves out archived matters, so a long list is never cut before they are', () {
      expect(pendingApprovalsQuery.filter, 'status = "pending" && matter.status != "archived"');
      expect(pendingApprovalsQuery.collection, 'approvals');
      expect(pendingProposalsQuery.filter, 'status = "pending"');
    });

    test('approvals plus proposals, and nothing else rebuilds it', () async {
      final streams = {for (final c in ['approvals', 'proposals', 'matters']) c: StreamController<List<RecordModel>>.broadcast()};
      final c = ProviderContainer(overrides: [
        liveListProvider.overrideWith((ref, q) => streams[q.collection]?.stream ?? const Stream.empty()),
      ]);
      addTearDown(c.dispose);
      addTearDown(() {
        for (final s in streams.values) {
          s.close();
        }
      });
      var rebuilds = 0;
      c.listen(pendingApprovalCountProvider, (_, _) => rebuilds++);
      RecordModel rec(String id) => RecordModel.fromJson({'id': id});
      await Future<void>.delayed(const Duration(milliseconds: 10));
      streams['approvals']!.add([rec('a1'), rec('a2')]);
      streams['proposals']!.add([rec('p1')]);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(c.read(pendingApprovalCountProvider), 3);
      final before = rebuilds;

      // Matters changing, or an approval's own fields changing, leaves the count alone.
      streams['matters']!.add([rec('m1')]);
      streams['approvals']!.add([RecordModel.fromJson({'id': 'a1', 'title': 'Renamed'}), rec('a2')]);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(rebuilds, before);
      streams['proposals']!.add([]);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(c.read(pendingApprovalCountProvider), 2);
    });
  });

  testWidgets('four tabs around the orb; the badge counts approvals and proposals, whoever may decide them', (tester) async {
    final rig = await pumpApp(
      tester,
      role: 'associate',
      approvals: [approvalJson('a1'), approvalJson('a2', requiredRole: 'partner')],
      proposals: [
        {'id': 'p1'},
      ],
      matters: [matterJson('m1', 'Project Helsinki')],
    );
    for (final label in ['Today', 'Matters', 'Approvals', 'Inbox']) {
      expect(tab(label), findsOneWidget, reason: label);
    }
    expect(labelled('Ask Lisa'), findsOneWidget);
    expect(rig.container.read(pendingApprovalCountProvider), 3, reason: 'the partner-only one counts too, as on the web');
    expect(labelled('Approvals, 3 waiting'), findsOneWidget);
    expect(rig.queries.where((q) => q.collection == 'approvals').every((q) => q.filter.contains('matter.status != "archived"')), isTrue);
    expect(find.byType(TodayScreen), findsOneWidget);
  });

  group('the fourth tab follows the firm', () {
    testWidgets('with email sorting on it is Inbox, with the web\'s badge', (tester) async {
      final rig = await pumpApp(
        tester,
        inboxItems: [
          {'id': 'i1'},
          {'id': 'i2'},
        ],
      );
      expect(tab('Inbox'), findsOneWidget);
      expect(labelled('Inbox, 2 waiting'), findsOneWidget);
      final q = rig.queries.singleWhere((q) => q.collection == 'inbox_items');
      expect(q.filter, 'user = "u1" && status = "new" && (queue = "leads" || urgency >= 2)');
    });

    testWidgets('with email sorting off it is Calendar when that is on; Inbox is gone and asks nothing', (tester) async {
      final rig = await pumpApp(tester, firmRecord: firmJson(emailTriage: false, calendar: true));
      expect(tab('Calendar'), findsOneWidget);
      expect(tab('Inbox'), findsNothing);
      expect(rig.queries.where((q) => q.collection == 'inbox_items'), isEmpty);
      await tester.tap(tab('Calendar'));
      await tester.pumpAndSettle();
      expect(find.byType(CalendarScreen), findsOneWidget);
      expect(rig.location, '/calendar');
    });

    testWidgets('with both off it is Work', (tester) async {
      final rig = await pumpApp(tester, firmRecord: firmJson(emailTriage: false));
      expect(tab('Work'), findsOneWidget);
      expect(tab('Inbox'), findsNothing);
      await tester.tap(tab('Work'));
      await tester.pumpAndSettle();
      expect(find.byType(WorkScreen), findsOneWidget);
      expect(rig.location, '/work');
    });

    testWidgets('a link to Inbox lands on an in-place note, and nothing signs out', (tester) async {
      final rig = await pumpApp(tester, firmRecord: firmJson(emailTriage: false));
      for (final link in ['/inbox', '/inbox/i1', 'councilgptos://inbox']) {
        rig.router.go(link);
        await tester.pumpAndSettle();
        expect(find.text('Email sorting is off for your firm'), findsOneWidget, reason: link);
        expect(find.byType(InboxScreen), findsNothing, reason: link);
      }
      expect(rig.container.read(authStateProvider), isNotNull);
    });

    test('a page that is the fourth tab is not offered again, and search offers Inbox only when it is a tab', () {
      Firm firm({required bool triage, required bool calendar}) => Firm.fromRecord(RecordModel.fromJson(firmJson(emailTriage: triage, calendar: calendar)));
      List<String> sheet(Firm f) => [for (final d in accountDestinations(firm: f)) d.label];
      List<String> search(Firm f) => [for (final p in askPages(firm: f)) p.label];

      final calendarTab = firm(triage: false, calendar: true);
      expect(sheet(calendarTab), isNot(contains('Calendar')));
      expect(sheet(calendarTab), contains('Work'));
      expect(search(calendarTab).where((l) => l == 'Calendar'), hasLength(1));
      expect(search(calendarTab), isNot(contains('Inbox')));

      final workTab = firm(triage: false, calendar: false);
      expect(sheet(workTab), isNot(contains('Work')));
      expect(search(workTab).where((l) => l == 'Work'), hasLength(1));

      final inboxTab = firm(triage: true, calendar: true);
      expect(sheet(inboxTab), containsAll(['Calendar', 'Work']));
      expect(search(inboxTab), contains('Inbox'));
    });

    testWidgets('Calendar opened from the account sheet is the fourth tab\'s page, with no tab named for it', (tester) async {
      final rig = await pumpApp(tester, firmRecord: firmJson(calendar: true));
      await tester.tap(find.byType(Avatar));
      await tester.pumpAndSettle();
      await tester.tap(inSheet('Calendar'));
      await tester.pumpAndSettle();
      expect(find.byType(CalendarScreen), findsOneWidget);
      expect(rig.location, '/calendar');
      // Inbox is the fourth tab here, so it is not the one lit; tapping it goes to Inbox.
      await tester.tap(tab('Inbox'));
      await tester.pumpAndSettle();
      expect(find.byType(InboxScreen), findsOneWidget);
      expect(rig.location, '/inbox');
    });
  });

  testWidgets('no badge when nothing waits', (tester) async {
    await pumpApp(tester);
    expect(labelled('Approvals'), findsOneWidget);
    expect(labelled(RegExp('waiting')), findsNothing);
  });

  testWidgets('tapping a tab switches to it, keeps each tab\'s place and buzzes once', (tester) async {
    final haptics = captureHaptics(tester);
    final rig = await pumpApp(tester);

    await tester.tap(tab('Matters'));
    await tester.pumpAndSettle();
    expect(find.byType(MattersScreen), findsOneWidget);
    expect(rig.location, '/matters');
    expect(haptics, ['HapticFeedbackType.selectionClick']);

    await tester.tap(tab('Approvals'));
    await tester.pumpAndSettle();
    expect(find.byType(ApprovalsScreen), findsOneWidget);
    await tester.tap(tab('Inbox'));
    await tester.pumpAndSettle();
    expect(find.byType(InboxScreen), findsOneWidget);
    await tester.tap(tab('Today'));
    await tester.pumpAndSettle();
    expect(find.byType(TodayScreen), findsOneWidget);
    expect(haptics, hasLength(4));

    // The tab you are already on does not buzz.
    await tester.tap(tab('Today'));
    await tester.pumpAndSettle();
    expect(haptics, hasLength(4));
  });

  testWidgets('a detail opened from the Matters tab covers the bar, and its tab stays selected underneath', (tester) async {
    final rig = await pumpApp(tester);
    rig.router.go('/matters/m1');
    await tester.pumpAndSettle();
    expect(find.byType(MatterScreen), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.byType(MattersScreen), findsOneWidget);
  });

  testWidgets('the account sheet: name, firm, and only the places this person may go', (tester) async {
    await pumpApp(tester, role: 'partner');
    await tester.tap(find.byType(Avatar));
    await tester.pumpAndSettle();
    expect(find.text('Jordan Smith'), findsOneWidget);
    expect(find.text('Partner at Ashford Keane LLP'), findsOneWidget);
    expect(find.text('Work'), findsOneWidget);
    expect(find.text('Library'), findsOneWidget);
    expect(find.text('Settings'), findsOneWidget);
    expect(find.text('Calendar'), findsNothing, reason: 'the firm has it off');
    expect(find.text('Browser'), findsNothing, reason: 'the firm has it off');
    expect(find.text('Admin'), findsOneWidget, reason: 'listed for everyone, as on the web');
    expect(find.text('Sign out'), findsOneWidget);

    await tester.tap(find.text('Settings'));
    await tester.pumpAndSettle();
    expect(find.byType(SettingsScreen), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.byType(TodayScreen), findsOneWidget, reason: 'back to the tab it was opened from');
  });

  testWidgets('the account sheet shows Calendar and Browser when the firm has them on', (tester) async {
    await pumpApp(tester, role: 'admin', firmRecord: firmJson(calendar: true, browser: true));
    await tester.tap(find.byType(Avatar));
    await tester.pumpAndSettle();
    for (final label in ['Calendar', 'Work', 'Library', 'Browser', 'Admin', 'Settings']) {
      expect(inSheet(label), findsOneWidget, reason: label);
    }
  });

  testWidgets('Sign out in the account sheet signs out', (tester) async {
    final rig = await pumpApp(tester);
    await tester.tap(find.byType(Avatar));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
    expect(rig.container.read(authStateProvider), isNull);
    expect(find.text('Email me a code'), findsOneWidget);
  });

  group('the Lisa button', () {
    testWidgets('a tap runs the swappable action (the Ask sheet); a long press opens the sheet too', (tester) async {
      var taps = 0;
      final haptics = captureHaptics(tester);
      await pumpApp(tester, overrides: [lisaOrbTapProvider.overrideWithValue((context, ref) => taps++)]);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      expect(taps, 1);
      expect(find.byType(AskContent), findsNothing, reason: 'the swapped action did not open the sheet');
      expect(haptics, ['HapticFeedbackType.lightImpact']);

      await tester.longPress(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      expect(find.byType(AskContent), findsOneWidget);
      expect(find.byType(TextField), findsOneWidget);
    });

    testWidgets('by default a tap opens the Ask sheet, its field first', (tester) async {
      await pumpApp(tester);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsOneWidget);
      expect(find.text('Ask Lisa'), findsOneWidget, reason: 'the field says it; no title repeats it');
    });
  });

  group('the Ask sheet', () {
    final matters = [matterJson('m1', 'Project Helsinki'), matterJson('m2', 'Project Carnation', number: '22-1020')];
    final approvals = [approvalJson('a1', title: 'Send consent letter', matter: 'm2')];

    Finder inAsk(String text) => find.descendant(of: find.byType(AskContent), matching: find.text(text));

    testWidgets('empty, it offers three short suggestions and no lists', (tester) async {
      await pumpApp(tester, matters: matters, approvals: approvals);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      expect(inAsk('What is due this week?'), findsOneWidget);
      expect(inAsk('Open a new matter'), findsOneWidget);
      expect(inAsk('Find a matter'), findsOneWidget);
      expect(inAsk('Send consent letter'), findsNothing, reason: 'approvals come up only in a search');
      expect(inAsk('In '), findsOneWidget);
      expect(inAsk('Project Helsinki'), findsOneWidget, reason: 'the matter a question goes to');
    });

    testWidgets('search finds matters, approvals waiting and pages, and jumps there', (tester) async {
      final rig = await pumpApp(tester, matters: matters, approvals: approvals);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'consent');
      await tester.pumpAndSettle();
      expect(find.text('Waiting for approval'.toUpperCase()), findsOneWidget);
      expect(inAsk('Send consent letter'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'carn');
      await tester.pumpAndSettle();
      expect(inAsk('Project Carnation'), findsWidgets, reason: 'the matter, and the approval waiting in it');
      expect(inAsk('Today'), findsNothing, reason: 'pages are filtered too');

      await tester.tap(find.text('22-1020'));
      await tester.pumpAndSettle();
      expect(rig.location, '/matters/m2');
      expect(find.byType(MatterScreen), findsOneWidget);
    });

    testWidgets('Find a matter lists them to pick from', (tester) async {
      final rig = await pumpApp(tester, matters: matters);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.tap(inAsk('Find a matter'));
      await tester.pumpAndSettle();
      expect(inAsk('22-1020'), findsOneWidget);
      await tester.tap(inAsk('22-1020'));
      await tester.pumpAndSettle();
      expect(rig.location, '/matters/m2');
    });

    testWidgets('an approval result opens that approval', (tester) async {
      final rig = await pumpApp(tester, matters: matters, approvals: approvals);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'consent');
      await tester.pumpAndSettle();
      await tester.tap(inAsk('Send consent letter'));
      await tester.pumpAndSettle();
      expect(rig.location, '/approvals/a1');
      expect(find.byType(ApprovalScreen), findsOneWidget);
    });

    testWidgets('asking posts the question to the matter, opens its Lisa tab and keeps it in Recent', (tester) async {
      final rig = await pumpApp(tester, matters: matters, api: (r) async => (200, {'id': 'msg1'}));
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      expect(inAsk('Project Helsinki'), findsOneWidget, reason: 'the first open matter, until another is chosen');

      await tester.tap(find.byKey(const Key('ask-scope')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(BottomSheet).last, matching: find.text('Project Carnation')));
      await tester.pumpAndSettle();
      expect(inAsk('Project Carnation'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'Where do we stand on consent?');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ask-send')));
      await tester.pumpAndSettle();

      final post = rig.requests.singleWhere((r) => r.$2 == '/api/os/matters/m2/messages');
      expect(post.$3, '{"content":"Where do we stand on consent?"}');
      expect(rig.location, '/matters/m2?tab=lisa');
      expect(find.byType(MatterScreen), findsOneWidget);

      // Ask again from the matter: the question is under Recent, and the
      // sheet is about this matter now.
      await tester.tap(find.byKey(const Key('matter-ask')));
      await tester.pumpAndSettle();
      expect(inAsk('RECENT'), findsOneWidget);
      expect(inAsk('Where do we stand on consent?'), findsOneWidget);
      expect(inAsk('Summarise this matter'), findsOneWidget);
      expect(inAsk('What is missing?'), findsOneWidget);
      expect(inAsk('Draft a reply'), findsOneWidget);
    });

    testWidgets('a suggestion inside a matter asks it there in one tap', (tester) async {
      final rig = await pumpApp(tester, matters: matters, api: (r) async => (200, {'id': 'msg1'}));
      rig.router.go('/matters/m2');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('matter-ask')));
      await tester.pumpAndSettle();
      await tester.tap(inAsk('What is missing?'));
      await tester.pumpAndSettle();
      final post = rig.requests.singleWhere((r) => r.$2 == '/api/os/matters/m2/messages');
      expect(post.$3, '{"content":"What is missing?"}');
      expect(rig.location, '/matters/m2?tab=lisa');
    });

    testWidgets('a matter pushed over the tabs (from a list) scopes the sheet to it', (tester) async {
      final rig = await pumpApp(tester, matters: matters);
      rig.router.go('/matters');
      await tester.pumpAndSettle();
      rig.router.push('/matters/m2');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('matter-ask')));
      await tester.pumpAndSettle();
      expect(inAsk('Project Carnation'), findsOneWidget);
      expect(inAsk('Summarise this matter'), findsOneWidget);
    });

    testWidgets('a refused question says why, in the sheet, and keeps the words', (tester) async {
      final rig = await pumpApp(tester, matters: matters, api: (r) async => (403, {'error': 'You are not on this matter'}));
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Status?');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ask-send')));
      await tester.pumpAndSettle();
      expect(find.text('You are not on this matter'), findsOneWidget);
      expect(find.byType(TextField), findsOneWidget);
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'Status?');
      expect(rig.location, '/today');
      expect(rig.container.read(authStateProvider), isNotNull, reason: 'a refusal never signs anyone out');
    });

    testWidgets('offline: says so in the sheet and keeps the question to send again', (tester) async {
      final rig = await pumpApp(tester, matters: matters, api: (r) async => throw http.ClientException('no route to host'));
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Status?');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ask-send')));
      await tester.pumpAndSettle();
      expect(find.text(ApiError.offlineMessage), findsOneWidget);
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'Status?');
      expect(rig.location, '/today');
      expect(rig.container.read(authStateProvider), isNotNull);
    });

    testWidgets('with no matters it says to open one first', (tester) async {
      await pumpApp(tester);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Hello');
      await tester.pumpAndSettle();
      expect(find.text('Open a matter first, then ask'), findsOneWidget);
    });

    testWidgets('on a matter screen the question goes to that matter', (tester) async {
      final rig = await pumpApp(tester, matters: matters);
      rig.router.go('/matters/m2');
      await tester.pumpAndSettle();
      unawaited(AskSheet.show(tester.element(find.byType(MatterScreen))));
      await tester.pumpAndSettle();
      expect(inAsk('Project Carnation'), findsOneWidget);
    });
  });

  group('the bar looks like the platform', () {
    testWidgets('Android: a Material 3 tonal bar, no blur, Material icons, Lisa as a floating button', (tester) async {
      await pumpApp(tester);
      expect(find.byType(BackdropFilter), findsNothing);
      expect(find.byIcon(Icons.wb_sunny), findsOneWidget, reason: 'selected Today, Material filled');
      final bar = tester.getRect(find.byType(AppTabBar));
      final orb = tester.getRect(find.byType(LisaOrb));
      expect(orb.right, bar.right - 16, reason: 'at the trailing end');
    }, variant: TargetPlatformVariant.only(TargetPlatform.android));

    testWidgets('iOS: an opaque capsule with Cupertino icons, Lisa a separate circle after it', (tester) async {
      await pumpApp(tester);
      expect(find.byType(BackdropFilter), findsNothing, reason: 'opaque: labels keep their contrast');
      expect(find.byIcon(CupertinoIcons.sun_max_fill), findsOneWidget);
      final orb = tester.getRect(find.byType(LisaOrb));
      final work = tester.getRect(tab('Inbox'));
      expect(orb.left, greaterThan(work.right), reason: 'after the four tabs, not between them');
      expect(orb.width, orb.height);
    }, variant: TargetPlatformVariant.only(TargetPlatform.iOS));

    for (final dark in [false, true]) {
      testWidgets('fits a small phone at the largest text, dark: $dark', (tester) async {
        await pumpApp(
          tester,
          dark: dark,
          textScale: 3,
          size: const Size(320, 568),
          approvals: [for (var i = 0; i < 120; i++) approvalJson('a$i')],
          matters: [matterJson('m1', 'A matter with a rather long name indeed')],
        );
        expect(tester.takeException(), isNull);
        expect(labelled('Approvals, 120 waiting'), findsOneWidget);
        expect(find.text('99+'), findsOneWidget);
        final bar = tester.getRect(find.byType(AppTabBar));
        expect(bar.bottom, 568);
        expect(bar.height, lessThan(180), reason: 'the bar does not grow with the text');
        await tester.tap(tab('Inbox'));
        await tester.pumpAndSettle();
        expect(find.byType(InboxScreen), findsOneWidget);
      });
    }

    testWidgets('every tab is at least 44 points square to touch', (tester) async {
      await pumpApp(tester);
      for (final label in ['Today', 'Matters', 'Approvals', 'Inbox']) {
        final size = tester.getSize(find.ancestor(of: find.text(label), matching: find.byType(InkResponse)).first);
        expect(size.height, greaterThanOrEqualTo(44), reason: label);
        expect(size.width, greaterThanOrEqualTo(44), reason: label);
      }
      expect(tester.getSize(find.byType(LisaOrb)), const Size(56, 56));
    });
  });
}
