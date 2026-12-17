import 'package:councilgpt_os/app/theme/tokens.dart';
import 'package:councilgpt_os/ui/avatar.dart';
import 'package:councilgpt_os/ui/empty_state.dart';
import 'package:councilgpt_os/ui/error_state.dart';
import 'package:councilgpt_os/ui/lisa_mark.dart';
import 'package:councilgpt_os/ui/list_row.dart';
import 'package:councilgpt_os/ui/offline_banner.dart';
import 'package:councilgpt_os/ui/pill.dart';
import 'package:councilgpt_os/ui/section_title.dart';
import 'package:councilgpt_os/ui/severity_badge.dart';
import 'package:councilgpt_os/ui/tone.dart';
import 'package:councilgpt_os/ui/verified_mark.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';

void main() {
  group('Avatar', () {
    test('initials come from the first two words', () {
      expect(Avatar.initialsFor('Maya Rao'), 'MR');
      expect(Avatar.initialsFor('  maya  '), 'M');
      expect(Avatar.initialsFor('Ana Maria de Souza'), 'AM');
      expect(Avatar.initialsFor(''), '?');
      expect(Avatar.initialsFor(null), '?');
    });

    testWidgets('explicit initials win and the name is read out', (tester) async {
      final handle = tester.ensureSemantics();
      await tester.pumpWidget(themed(const Avatar(name: 'Maya Rao', initials: 'MR')));
      expect(find.text('MR'), findsOneWidget);
      expect(find.bySemanticsLabel('Maya Rao'), findsOneWidget);
      handle.dispose();
    });
  });

  group('Severity and verification wording matches the web', () {
    testWidgets('severity badge', (tester) async {
      for (final entry in {
        'high': 'High',
        'medium': 'Medium',
        'low': 'Low',
        'odd': 'Low',
      }.entries) {
        await tester.pumpWidget(themed(SeverityBadge(severity: Severity.fromWire(entry.key))));
        expect(find.text(entry.value), findsOneWidget, reason: entry.key);
      }
    });

    testWidgets('verified mark', (tester) async {
      Future<void> label(Widget w, String text) async {
        await tester.pumpWidget(themed(w));
        expect(find.text(text), findsOneWidget);
      }

      await label(
        const VerifiedMark(match: 'exact', verified: true),
        'Verbatim · verified against source',
      );
      await label(
        const VerifiedMark(match: 'normalized', verified: true),
        'Verbatim (typographic) · verified against source',
      );
      await label(
        const VerifiedMark(match: 'fuzzy', verified: true),
        'Near-verbatim · verified against source',
      );
      await label(const VerifiedMark(match: 'exact', verified: true, compact: true), 'Verified');
      await label(
        const VerifiedMark(match: 'unverified', verified: true),
        'Not found in source, excluded',
      );
      await label(const VerifiedMark(), 'Not found in source, excluded');
      await label(const VerifiedMark(compact: true), 'Unverified');
    });
  });

  testWidgets('pill uses the tone colours in both themes', (tester) async {
    for (final dark in [false, true]) {
      await tester.pumpWidget(
        themed(
          const Pill(label: 'Done', tone: Tone.ok),
          dark: dark,
        ),
      );
      await tester.pumpAndSettle(); // the app animates a theme change
      final status = dark ? Tokens.darkStatus : Tokens.lightStatus;
      final box = tester.widget<DecoratedBox>(
        find.descendant(of: find.byType(Pill), matching: find.byType(DecoratedBox)),
      );
      expect((box.decoration as BoxDecoration).color, status.okSoft);
      expect(tester.widget<Text>(find.text('Done')).style!.color, status.ok);
    }
  });

  testWidgets('section title is capitalised and a header', (tester) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(themed(const SectionTitle('Plan and progress')));
    expect(find.text('PLAN AND PROGRESS'), findsOneWidget);
    expect(tester.getSemantics(find.text('PLAN AND PROGRESS')).flagsCollection.isHeader, isTrue);
    handle.dispose();
  });

  testWidgets('lisa mark paints in both themes and labels itself', (tester) async {
    final handle = tester.ensureSemantics();
    for (final dark in [false, true]) {
      await tester.pumpWidget(
        themed(const LisaMark(size: 48), dark: dark, disableAnimations: true),
      );
      expect(find.bySemanticsLabel('Lisa'), findsOneWidget);
      expect(tester.getSize(find.byType(LisaMark)), const Size(48, 48));
    }
    await tester.pumpWidget(themed(const LisaMark(working: true), disableAnimations: true));
    expect(find.bySemanticsLabel('Lisa, working'), findsOneWidget);
    // Reduce Motion: working does not keep a frame loop alive.
    await tester.pumpAndSettle();
    handle.dispose();
  });

  testWidgets('empty state shows its parts, error state retries', (tester) async {
    await tester.pumpWidget(
      themed(
        const EmptyState(
          icon: Icons.inbox_outlined,
          title: 'Nothing waiting for you',
          body: 'Approvals and questions from Lisa will show up here.',
        ),
      ),
    );
    expect(find.text('Nothing waiting for you'), findsOneWidget);
    expect(find.text('Approvals and questions from Lisa will show up here.'), findsOneWidget);

    var retried = 0;
    await tester.pumpWidget(
      themed(ErrorState(message: 'We could not load your matters.', onRetry: () => retried++)),
    );
    expect(find.text('Something went wrong'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    expect(retried, 1);

    await tester.pumpWidget(themed(const ErrorState.noAccess()));
    expect(find.text("You don't have access to this"), findsOneWidget);
    expect(find.text('Try again'), findsNothing);
    await tester.pumpWidget(themed(const ErrorState.removed()));
    expect(find.text('This was removed'), findsOneWidget);
  });

  testWidgets('offline banner shows and hides', (tester) async {
    await tester.pumpWidget(themed(const OfflineBanner(visible: true)));
    expect(find.textContaining("You're offline"), findsOneWidget);
    await tester.pumpWidget(themed(const OfflineBanner(visible: false)));
    await tester.pumpAndSettle();
    expect(find.textContaining("You're offline"), findsNothing);
  });

  testWidgets('list row is at least 44pt, taps, and draws its parts', (tester) async {
    var taps = 0;
    await tester.pumpWidget(
      themed(
        ListRow(
          title: 'Supply agreement',
          subtitle: 'Updated today',
          trailing: const Text('3'),
          chevron: true,
          onTap: () => taps++,
        ),
      ),
    );
    expect(tester.getSize(find.byType(ListRow)).height, greaterThanOrEqualTo(44));
    expect(find.text('Updated today'), findsOneWidget);
    expect(find.byIcon(Icons.chevron_right_rounded), findsOneWidget);
    await tester.tap(find.text('Supply agreement'));
    expect(taps, 1);
  });
}
