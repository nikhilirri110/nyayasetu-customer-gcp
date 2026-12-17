import 'package:councilgpt_os/ui/avatar.dart';
import 'package:councilgpt_os/ui/decision_bar.dart';
import 'package:councilgpt_os/ui/empty_state.dart';
import 'package:councilgpt_os/ui/error_state.dart';
import 'package:councilgpt_os/ui/lisa_mark.dart';
import 'package:councilgpt_os/ui/list_row.dart';
import 'package:councilgpt_os/ui/offline_banner.dart';
import 'package:councilgpt_os/ui/pill.dart';
import 'package:councilgpt_os/ui/section_title.dart';
import 'package:councilgpt_os/ui/segmented_tabs.dart';
import 'package:councilgpt_os/ui/severity_badge.dart';
import 'package:councilgpt_os/ui/sheet.dart';
import 'package:councilgpt_os/ui/skeleton.dart';
import 'package:councilgpt_os/ui/status_dot.dart';
import 'package:councilgpt_os/ui/step_glyph.dart';
import 'package:councilgpt_os/ui/tone.dart';
import 'package:councilgpt_os/ui/verified_mark.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  final widgets = <String, Widget Function()>{
    'Pill': () => const Pill(
      label: 'Waiting for your approval from the supervising partner',
      tone: Tone.judgment,
      icon: Icons.lock_outline,
    ),
    'StatusDot': () => const StatusDot(tone: Tone.ok, pulse: true),
    'StepGlyph': () => Row(children: [for (final s in StepStatus.values) StepGlyph(status: s)]),
    'SeverityBadge': () => const SeverityBadge(severity: Severity.medium),
    'VerifiedMark': () => const VerifiedMark(match: 'normalized', verified: true),
    'VerifiedMark unverified': () => const VerifiedMark(match: 'unverified'),
    'Avatar': () => const Avatar(name: 'Maya Rao'),
    'LisaMark': () => const LisaMark(working: true),
    'SectionTitle': () => const SectionTitle('Plan and progress', action: Text('See all')),
    'Skeleton list': () => const SkeletonList(count: 2),
    'EmptyState': () => EmptyState(
      icon: Icons.folder_outlined,
      title: 'No files in this matter yet',
      body: 'Add a document and Lisa will read it and cite it in her work.',
      action: FilledButton(onPressed: () {}, child: const Text('Add a file')),
    ),
    'ErrorState': () => ErrorState(message: 'Check your connection and try again.', onRetry: () {}),
    'ErrorState noAccess': () => const ErrorState.noAccess(),
    'OfflineBanner': () => const OfflineBanner(visible: true),
    'ListRow': () => ListRow(
      leading: const Avatar(name: 'Maya Rao'),
      title: 'Supply agreement review for the Northwind acquisition',
      subtitle: 'Updated 4 minutes ago by Lisa and two colleagues',
      trailing: const Pill(label: 'Needs you', tone: Tone.judgment),
      chevron: true,
      onTap: () {},
    ),
    'SegmentedTabs': () => SegmentedTabs(
      tabs: const [
        TabSpec(id: 'a', label: 'Overview'),
        TabSpec(id: 'b', label: 'Plan'),
        TabSpec(id: 'c', label: 'Evidence', count: 12),
        TabSpec(id: 'd', label: 'Files'),
        TabSpec(id: 'e', label: 'People'),
      ],
      current: 'a',
      onSelect: (_) {},
    ),
    'DecisionBar (two)': () => DecisionBar(
      actions: [
        DecisionAction(label: 'Approve', kind: DecisionKind.primary, onPressed: () async {}),
        DecisionAction(label: 'Reject', kind: DecisionKind.destructive, onPressed: () async {}),
      ],
    ),
    'DecisionBar (three)': () => DecisionBar(
      actions: [
        DecisionAction(
          label: 'Approve and send',
          kind: DecisionKind.primary,
          onPressed: () async {},
        ),
        DecisionAction(
          label: 'Ask Lisa to revise',
          kind: DecisionKind.secondary,
          onPressed: () async {},
        ),
        DecisionAction(label: 'Reject', kind: DecisionKind.destructive, onPressed: () async {}),
      ],
    ),
  };

  for (final dark in [false, true]) {
    testWidgets('widgets_render_at_text_scale_2 (${dark ? 'dark' : 'light'})', (tester) async {
      usePhone(tester, width: 320, height: 1200);
      for (final entry in widgets.entries) {
        await tester.pumpWidget(
          themed(
            SingleChildScrollView(child: entry.value()),
            textScale: 2,
            dark: dark,
            disableAnimations: true,
          ),
        );
        // An overflow or layout error is reported as an exception and fails here.
        expect(tester.takeException(), isNull, reason: entry.key);
        final bounds = tester.getRect(find.byType(Scaffold).first);
        // The tab row scrolls sideways by design; "More" is pinned and must be reachable.
        if (entry.key == 'SegmentedTabs') {
          expect(tester.getRect(find.text('More')).right, lessThanOrEqualTo(bounds.right));
          continue;
        }
        for (final element in find.byType(Text).evaluate()) {
          final rect = tester.getRect(find.byWidget(element.widget).first);
          expect(
            rect.right,
            lessThanOrEqualTo(bounds.right + 0.5),
            reason: '${entry.key} text off screen',
          );
        }
      }
    });
  }

  testWidgets('widgets_render_at_text_scale_2: pinned 3-action DecisionBar at 320pt', (
    tester,
  ) async {
    usePhone(tester, width: 320, height: 568);
    await tester.pumpWidget(
      themed(
        Scaffold(
          body: const SizedBox.expand(),
          bottomNavigationBar: DecisionBar(
            actions: [
              DecisionAction(
                label: 'Approve and send',
                kind: DecisionKind.primary,
                onPressed: () async {},
              ),
              DecisionAction(
                label: 'Ask for changes',
                kind: DecisionKind.secondary,
                onPressed: () async {},
              ),
              DecisionAction(
                label: 'Reject',
                kind: DecisionKind.destructive,
                onPressed: () async {},
              ),
            ],
          ),
        ),
        textScale: 2,
        scaffold: false,
        disableAnimations: true,
      ),
    );
    expect(tester.takeException(), isNull);
    for (final label in ['Approve and send', 'Ask for changes', 'Reject']) {
      final button = find.ancestor(
        of: find.text(label),
        matching: find.bySubtype<ButtonStyleButton>(),
      );
      final rect = tester.getRect(button);
      expect(rect.height, greaterThanOrEqualTo(48), reason: label);
      expect(rect.left, greaterThanOrEqualTo(0));
      expect(rect.right, lessThanOrEqualTo(320));
    }
    expect(tester.getRect(find.byType(DecisionBar)).height, lessThan(568 * 0.6));
  });

  for (final dark in [false, true]) {
    testWidgets(
      'widgets_render_at_text_scale_2: AppSheet content at 320pt (${dark ? 'dark' : 'light'})',
      (tester) async {
        usePhone(tester, width: 320, height: 568);
        await tester.pumpWidget(
          themed(
            Builder(
              builder: (context) => TextButton(
                onPressed: () => AppSheet.show<void>(
                  context,
                  title: 'Ask Lisa to revise this paragraph',
                  child: Column(
                    children: [
                      const TextField(decoration: InputDecoration(hintText: 'What should change?')),
                      const SizedBox(height: 12),
                      for (var i = 0; i < 8; i++)
                        ListRow(
                          title: 'Option number $i for the supervising partner',
                          chevron: true,
                        ),
                      FilledButton(onPressed: () {}, child: const Text('Send to Lisa')),
                    ],
                  ),
                ),
                child: const Text('open'),
              ),
            ),
            textScale: 2,
            dark: dark,
            disableAnimations: true,
          ),
        );
        await tester.tap(find.text('open'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('Ask Lisa to revise this paragraph'), findsOneWidget);
        // The sheet stays within the screen and its content scrolls instead of overflowing.
        final sheet = tester.getRect(find.byType(BottomSheet));
        expect(sheet.height, lessThanOrEqualTo(568 * 0.9 + 0.5));
        await tester.drag(find.byType(SingleChildScrollView).last, const Offset(0, -400));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('Send to Lisa'), findsOneWidget);
      },
    );
  }
}
