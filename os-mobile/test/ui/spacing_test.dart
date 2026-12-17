import 'package:councilgpt_os/app/theme/spacing.dart';
import 'package:councilgpt_os/features/today/today_common.dart';
import 'package:councilgpt_os/ui/list_row.dart';
import 'package:councilgpt_os/ui/section_title.dart';
import 'package:councilgpt_os/ui/segmented_tabs.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

/// The spacing scale and the alignment rules the layout widgets follow: one
/// gutter, trailing actions on the same right edge as the cards under them,
/// title rows of one height.
void main() {
  test('one scale, and the named gaps come from it', () {
    expect(Space.scale, [4, 8, 12, 16, 20, 24, 32]);
    for (final v in [Space.gutter, Space.section, Space.stack, Space.card, Space.inline]) {
      expect(Space.scale, contains(v));
    }
    expect(Insets.page.left, Insets.page.right, reason: 'left and right gutters are identical');
    expect(Space.titleRow, greaterThanOrEqualTo(44), reason: 'the title row is a 44pt target for its action');
  });

  /// A page column with the gutter on both sides and a card under [header].
  Widget page(Widget header) => themed(
    Padding(
      padding: Insets.page,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [header, Container(key: const Key('card'), height: 40, color: Colors.black12)],
      ),
    ),
    scaffold: true,
  );

  testWidgets('a section title action ends on the card edge, not inside it', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(page(SectionTitle('Tasks', action: TextButton.icon(onPressed: () {}, icon: const Icon(Icons.add), label: const Text('Add task')))));
    final card = tester.getRect(find.byKey(const Key('card')));
    expect(card.left, Space.gutter);
    expect(card.right, 390 - Space.gutter);
    expect(tester.getRect(find.text('Add task')).right, card.right);
    expect(tester.getSize(find.byType(TextButton)).height, greaterThanOrEqualTo(44));
    expect(tester.getRect(find.text('TASKS')).left, card.left);
  });

  testWidgets('Today section titles are one height with or without an action, and the action is flush', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(
      page(
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const TodaySection(key: Key('plain'), title: 'Agenda', topGap: 0, child: SizedBox(height: 1)),
            TodaySection(
              key: const Key('action'),
              title: 'Tasks',
              topGap: 0,
              action: TextButton(onPressed: () {}, child: const Text('Add task')),
              child: const SizedBox(height: 1),
            ),
          ],
        ),
      ),
    );
    expect(tester.getSize(find.byKey(const Key('plain'))).height, Space.titleRow + 1);
    expect(tester.getSize(find.byKey(const Key('action'))).height, Space.titleRow + 1);
    expect(tester.getRect(find.text('Add task')).right, 390 - Space.gutter);
  });

  testWidgets('a row chevron ends on the row padding line', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(themed(ListRow(title: 'Settings', chevron: true, onTap: () {}), scaffold: true));
    final row = tester.getRect(find.byType(ListRow));
    expect(tester.getRect(find.byType(Disclosure)).right, row.right - Space.card);
  });

  testWidgets('segmented tabs fill the page between the gutters, dense or not', (tester) async {
    usePhone(tester);
    for (final dense in [false, true]) {
      await tester.pumpWidget(
        themed(
          Align(
            alignment: Alignment.topLeft,
            child: SegmentedTabs(
              dense: dense,
              tabs: const [TabSpec(id: 'a', label: 'Overview'), TabSpec(id: 'b', label: 'Journey')],
              current: 'a',
              onSelect: (_) {},
            ),
          ),
          scaffold: true,
        ),
      );
      final track = tester.getRect(find.descendant(of: find.byType(SegmentedTabs), matching: find.byType(DecoratedBox)).first);
      expect(track.left, Space.gutter, reason: 'dense: $dense');
      expect(track.right, 390 - Space.gutter, reason: 'full width, dense: $dense');
      // Two short tabs share the track equally.
      final a = tester.getSize(find.ancestor(of: find.text('Overview'), matching: find.byType(AnimatedContainer)).first);
      final b = tester.getSize(find.ancestor(of: find.text('Journey'), matching: find.byType(AnimatedContainer)).first);
      expect(a.width, closeTo(b.width, 0.01), reason: 'equal segments, dense: $dense');
    }
  });
}
