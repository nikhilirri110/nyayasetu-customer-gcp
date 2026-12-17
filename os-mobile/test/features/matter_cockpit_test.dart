import 'package:councilgpt_os/app/theme/tokens.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/ui/segmented_tabs.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app/app_rig.dart';

/// The matter screen's frame: the tab row fits the phone, the pinned bars never
/// sit over the top of a tab, and the pinned bar follows light and dark.

Map<String, dynamic> _matter() => {
  ...matterJson('m1', 'Project Helsinki'),
  'client': 'c1',
  'team': ['u1'],
  'health': <String, dynamic>{},
};

Map<String, dynamic> _issue(int i) => {
  'id': 'i$i',
  'collectionName': 'issues',
  'matter': 'm1',
  'title': 'Finding number $i',
  'severity': i.isEven ? 'high' : 'medium',
  'status': 'open',
};

Map<String, dynamic> _source(int i) => {'id': 's$i', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Document $i', 'status': 'reviewed'};

Map<String, dynamic> _event(int i) => {
  'id': 'e$i',
  'collectionName': 'events',
  'matter': 'm1',
  'type': 'source.added',
  'summary': 'Event number $i',
  'actor_type': 'user',
  'actor_label': 'Jordan Smith',
  'created': '2026-10-18 08:${i.toString().padLeft(2, '0')}:00.000Z',
};

/// Two-digit counts on both badges, and enough rows that every list scrolls.
final _lists = <String, List<Map<String, dynamic>>>{
  'clients': [
    {'id': 'c1', 'collectionName': 'clients', 'name': 'Meridian Holdings'},
  ],
  'issues': [for (var i = 0; i < 48; i++) _issue(i)],
  'sources': [for (var i = 0; i < 64; i++) _source(i)],
  'events': [for (var i = 0; i < 40; i++) _event(i)],
};

void main() {
  for (final width in [390.0, 393.0, 402.0, 430.0]) {
    testWidgets('all four tabs and More fit on a ${width.toInt()}pt phone with counts', (tester) async {
      final rig = await pumpApp(tester, matters: [_matter()], lists: _lists, size: Size(width, 844));
      rig.router.go('/matters/m1');
      await tester.pumpAndSettle();
      final bar = find.byType(SegmentedTabs);
      final row = tester.widget<SingleChildScrollView>(find.descendant(of: bar, matching: find.byType(SingleChildScrollView)));
      expect(row.controller!.position.maxScrollExtent, 0, reason: 'nothing scrolls off the row');
      final issues = tester.getRect(find.descendant(of: bar, matching: find.text('Issues')));
      final more = tester.getRect(find.descendant(of: bar, matching: find.text('More')));
      expect(issues.right, lessThan(more.left), reason: 'Issues is whole, beside More');
      expect(find.descendant(of: bar, matching: find.text('64')), findsOneWidget);
      expect(find.descendant(of: bar, matching: find.text('48')), findsOneWidget);
      expect(more.right, lessThanOrEqualTo(width - 8));
    });
  }

  testWidgets("every tab's first row starts below the pinned bars once the header has folded away", (tester) async {
    final rig = await pumpApp(tester, matters: [_matter()], lists: _lists, firmRecord: firmJson(calendar: true, browser: true));
    for (final tab in ['overview', 'lisa', 'documents', 'issues', 'plan', 'court', 'work', 'review', 'graph', 'browser', 'activity']) {
      rig.router.go('/matters/m1?tab=$tab');
      await tester.pumpAndSettle();
      final outer = tester.state<NestedScrollViewState>(find.byType(NestedScrollView)).outerController;
      outer.jumpTo(outer.position.maxScrollExtent);
      await tester.pumpAndSettle();
      final pinnedBottom = tester.getRect(find.byType(SegmentedTabs)).bottom;
      // The tab's own scrolling list: the first vertical one inside the body
      // (the first Scrollable of all is the screen's own, outer scroll).
      final vertical = find
          .descendant(of: find.byType(NestedScrollView), matching: find.byType(Scrollable))
          .evaluate()
          .skip(1)
          .where((e) => axisDirectionToAxis((e.widget as Scrollable).axisDirection) == Axis.vertical)
          .toList();
      expect(vertical, isNotEmpty, reason: '$tab has a list');
      final top = tester.getRect(find.byElementPredicate((e) => identical(e, vertical.first))).top;
      expect(top, greaterThanOrEqualTo(pinnedBottom - 0.5), reason: '$tab: its top is not under the tabs');
      outer.jumpTo(0);
      await tester.pumpAndSettle();
    }
  });

  testWidgets('the pinned tab bar follows the phone from light to dark', (tester) async {
    final rig = await pumpApp(tester, matters: [_matter()], lists: _lists);
    rig.router.go('/matters/m1');
    await tester.pumpAndSettle();
    Color barColor() {
      final box = tester.widget<DecoratedBox>(find.ancestor(of: find.byType(SegmentedTabs), matching: find.byType(DecoratedBox)).first);
      return (box.decoration as BoxDecoration).color!;
    }

    expect(barColor(), Tokens.lightScheme.surface);
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    await tester.pumpAndSettle();
    expect(barColor(), Tokens.darkScheme.surface);
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.light;
    await tester.pumpAndSettle();
    expect(barColor(), Tokens.lightScheme.surface);
    expect(find.byType(MatterScreen), findsOneWidget);
  });
}
