import 'package:flutter/semantics.dart';
import 'package:councilgpt_os/ui/segmented_tabs.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  const tabs = [
    TabSpec(id: 'overview', label: 'Overview'),
    TabSpec(id: 'plan', label: 'Plan'),
    TabSpec(id: 'evidence', label: 'Evidence', count: 12),
    TabSpec(id: 'files', label: 'Files'),
    TabSpec(id: 'people', label: 'People'),
    TabSpec(id: 'billing', label: 'Billing'),
  ];

  testWidgets('segmented_tabs_overflow_goes_to_more', (tester) async {
    usePhone(tester);
    final picked = <String>[];
    var current = 'overview';
    await tester.pumpWidget(
      themed(
        StatefulBuilder(
          builder: (context, setState) => SegmentedTabs(
            tabs: tabs,
            current: current,
            onSelect: (id) {
              picked.add(id);
              setState(() => current = id);
            },
          ),
        ),
      ),
    );

    // First four are in the row, the rest are not.
    for (final label in ['Overview', 'Plan', 'Evidence', 'Files']) {
      expect(find.text(label), findsOneWidget, reason: label);
    }
    expect(find.text('People'), findsNothing);
    expect(find.text('Billing'), findsNothing);
    expect(find.text('More'), findsOneWidget);

    // More opens a sheet listing exactly the rest.
    await tester.tap(find.text('More'));
    await tester.pumpAndSettle();
    expect(find.text('People'), findsOneWidget);
    expect(find.text('Billing'), findsOneWidget);

    await tester.tap(find.text('Billing'));
    await tester.pumpAndSettle();
    expect(picked, ['billing']);
    expect(find.text('Billing'), findsNothing, reason: 'sheet closed');
  });

  testWidgets('no More when everything fits', (tester) async {
    await tester.pumpWidget(
      themed(SegmentedTabs(tabs: tabs.take(3).toList(), current: 'plan', onSelect: (_) {})),
    );
    expect(find.text('More'), findsNothing);
  });

  testWidgets('tapping a visible tab selects it and shows its count', (tester) async {
    usePhone(tester);
    String? picked;
    await tester.pumpWidget(
      themed(SegmentedTabs(tabs: tabs, current: 'overview', onSelect: (id) => picked = id)),
    );
    expect(find.text('12'), findsOneWidget);
    await tester.ensureVisible(find.text('Evidence'));
    await tester.pump();
    await tester.tap(find.text('Evidence'));
    expect(picked, 'evidence');
  });

  testWidgets('More is marked selected when the current tab is in it', (tester) async {
    usePhone(tester);
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(themed(SegmentedTabs(tabs: tabs, current: 'people', onSelect: (_) {})));
    expect(
      tester.getSemantics(find.bySemanticsLabel('More')),
      isSemantics(isSelected: true, isButton: true),
    );
    handle.dispose();
  });

  testWidgets('tabs and More can be activated through accessibility actions', (tester) async {
    usePhone(tester);
    final handle = tester.ensureSemantics();
    String? picked;
    await tester.pumpWidget(
      themed(SegmentedTabs(tabs: tabs, current: 'overview', onSelect: (id) => picked = id)),
    );
    for (final label in ['Plan', 'More']) {
      final node = tester.getSemantics(find.bySemanticsLabel(label));
      expect(node.getSemanticsData().hasAction(SemanticsAction.tap), isTrue, reason: label);
    }
    tester.semantics.tap(find.semantics.byLabel('Plan'));
    await tester.pump();
    expect(picked, 'plan');

    tester.semantics.tap(find.semantics.byLabel('More'));
    await tester.pumpAndSettle();
    expect(find.text('People'), findsOneWidget, reason: 'More opened its sheet');
    handle.dispose();
  });

  Rect rectOf(WidgetTester tester, Finder f) => tester.getRect(f);

  testWidgets('the selected tab is scrolled into view', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(
      themed(
        SegmentedTabs(tabs: tabs, current: 'files', onSelect: (_) {}),
        disableAnimations: true,
      ),
    );
    await tester.pumpAndSettle();
    final viewport = rectOf(tester, find.byType(SingleChildScrollView));
    final files = rectOf(tester, find.text('Files'));
    expect(files.left, greaterThanOrEqualTo(viewport.left));
    expect(files.right, lessThanOrEqualTo(viewport.right));
  });

  testWidgets('selecting a clipped tab scrolls it into view', (tester) async {
    usePhone(tester);
    var current = 'overview';
    await tester.pumpWidget(
      themed(
        StatefulBuilder(
          builder: (context, setState) => SegmentedTabs(
            tabs: tabs,
            current: current,
            onSelect: (id) => setState(() => current = id),
          ),
        ),
        disableAnimations: true,
      ),
    );
    final viewport = rectOf(tester, find.byType(SingleChildScrollView));
    expect(rectOf(tester, find.text('Files')).right, greaterThan(viewport.right));
    // Scroll it onscreen the way a person would, tap it, and it stays visible.
    await tester.drag(find.byType(SingleChildScrollView), const Offset(-200, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Files'));
    await tester.pumpAndSettle();
    expect(current, 'files');
    expect(rectOf(tester, find.text('Files')).right, lessThanOrEqualTo(viewport.right));
  });

  testWidgets('an edge fade shows only while there is more to scroll to', (tester) async {
    usePhone(tester);
    final fade = find.byKey(const ValueKey('tabs-edge-fade'));
    await tester.pumpWidget(
      themed(SegmentedTabs(tabs: tabs, current: 'overview', onSelect: (_) {})),
    );
    await tester.pumpAndSettle();
    expect(fade, findsOneWidget, reason: 'clipped tab on the right');

    await tester.drag(find.byType(SingleChildScrollView), const Offset(-600, 0));
    await tester.pumpAndSettle();
    expect(fade, findsOneWidget, reason: 'now clipped on the left');

    // Scroll position survives the fade changing.
    final scrolled = tester.state<ScrollableState>(find.byType(Scrollable).first).position.pixels;
    expect(scrolled, greaterThan(0));

    await tester.pumpWidget(
      themed(SegmentedTabs(tabs: tabs.take(2).toList(), current: 'overview', onSelect: (_) {})),
    );
    await tester.pumpAndSettle();
    expect(fade, findsNothing, reason: 'everything fits');
  });

  testWidgets('choosing a tab never scrolls the page around the tabs', (tester) async {
    usePhone(tester);
    var current = 'overview';
    final page = ScrollController();
    addTearDown(page.dispose);
    await tester.pumpWidget(
      themed(
        StatefulBuilder(
          builder: (context, setState) => ListView(
            controller: page,
            children: [
              const SizedBox(height: 300),
              SegmentedTabs(tabs: tabs, current: current, onSelect: (id) => setState(() => current = id)),
              const SizedBox(height: 1200),
            ],
          ),
        ),
        disableAnimations: true,
        scaffold: false,
      ),
    );
    await tester.pumpAndSettle();
    page.jumpTo(200);
    await tester.pumpAndSettle();

    final row = find.descendant(of: find.byType(SegmentedTabs), matching: find.byType(SingleChildScrollView));
    await tester.drag(row, const Offset(-200, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Files'));
    await tester.pumpAndSettle();
    expect(current, 'files');
    expect(page.offset, 200, reason: 'the page behind the tabs stays where it was');
    final rect = tester.getRect(find.text('Files'));
    expect(rect.right, lessThanOrEqualTo(tester.getRect(row).right));
  });
}
