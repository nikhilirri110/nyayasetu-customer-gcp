import 'package:councilgpt_os/app/platform_only_screen.dart' show webLauncherProvider;
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/data/citations.dart';
import 'package:councilgpt_os/ui/lisa_markdown.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app_fonts.dart';
import 'harness.dart';

late SharedPreferences _prefs;

Widget _scope(Widget child, {List<Uri>? launched, bool dark = false}) => ProviderScope(
  overrides: [
    sharedPreferencesProvider.overrideWithValue(_prefs),
    webLauncherProvider.overrideWithValue((uri) async {
      launched?.add(uri);
      return true;
    }),
  ],
  child: themed(SingleChildScrollView(child: child), dark: dark, scaffold: true),
);

List<String> _chips(WidgetTester tester) => [for (final c in tester.widgetList<CitationChip>(find.byType(CitationChip))) c.label];

void main() {
  setUpAll(() async {
    await loadAppFonts();
    SharedPreferences.setMockInitialValues({'site': 'us'});
    _prefs = await SharedPreferences.getInstance();
  });

  group('citations', () {
    testWidgets('renders_citation_chips_in_order', (tester) async {
      usePhone(tester);
      final opened = <String>[];
      await tester.pumpWidget(
        _scope(
          LisaMarkdown(
            'Rent is capped [[E:bbb]]. Notice is 30 days [[E:aaa]], see **also the cap** [[E:bbb]].\n\n- A list item [[E:ccc]]',
            onOpenEvidence: opened.add,
          ),
        ),
      );

      // Numbered by first appearance; the same evidence keeps its number.
      expect(_chips(tester), ['1', '2', '1', '3']);
      expect(find.textContaining('[[E:'), findsNothing);

      // The chips sit in reading order on the page, top to bottom.
      final ys = [for (final c in tester.widgetList(find.byType(CitationChip))) tester.getTopLeft(find.byWidget(c)).dy];
      expect(ys, orderedEquals([...ys]..sort()));

      await tester.tap(find.byType(CitationChip).at(1));
      await tester.tap(find.byType(CitationChip).last);
      expect(opened, ['aaa', 'ccc']);
    });

    testWidgets('a chip flows with the sentence around it', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(_scope(LisaMarkdown('Before the mark [[E:aaa]] and after the mark.', onOpenEvidence: (_) {})));

      // One paragraph, not three pieces: the words either side are in the same line of text.
      final paragraph = find.byWidgetPredicate((w) => w is RichText && w.text.toPlainText().contains('Before the mark'));
      expect(paragraph, findsOneWidget);
      expect(tester.widget<RichText>(paragraph).text.toPlainText(), contains('and after the mark.'));
      // And the chip is a small mark, not a bar across the line.
      expect(tester.getSize(find.byType(CitationChip)).width, lessThan(40));
      expect(tester.getSize(find.byType(CitationChip)).height, lessThan(30));
    });

    testWidgets('a chip takes taps in a 44 point square around it, without changing the line', (tester) async {
      usePhone(tester);
      final opened = <String>[];
      const filler = 'The agreement bars assignment without the other parties prior written consent and the clause runs on over several lines of text so that the mark sits in the middle of the paragraph';
      await tester.pumpWidget(_scope(LisaMarkdown('$filler [[E:aaa]] $filler.', onOpenEvidence: opened.add)));

      final chip = find.byType(CitationChip);
      final rect = tester.getRect(chip);
      // Drawn small: the lines of text are not pushed apart.
      expect(rect.height, lessThan(26));
      final c = rect.center;
      // Ten points beyond the drawn edge, above, below and to either side.
      for (final away in [Offset(0, -(rect.height / 2 + 10)), Offset(0, rect.height / 2 + 10), Offset(-(rect.width / 2 + 8), 0), Offset(rect.width / 2 + 8, 0)]) {
        opened.clear();
        await tester.tapAt(c + away);
        expect(opened, ['aaa'], reason: 'tap at $away from the chip');
      }
      // Past 22 points from the centre it is the text, not the chip.
      opened.clear();
      await tester.tapAt(c + const Offset(0, -27));
      expect(opened, isEmpty);
    });

    testWidgets('chips side by side each open their own', (tester) async {
      usePhone(tester);
      final opened = <String>[];
      await tester.pumpWidget(_scope(LisaMarkdown('Both points [[E:aaa]][[E:bbb]] are covered.', onOpenEvidence: opened.add)));

      final chips = find.byType(CitationChip);
      final a = tester.getRect(chips.at(0));
      final b = tester.getRect(chips.at(1));
      expect(a.center.dx, lessThan(b.center.dx));
      final mid = (a.center.dx + b.center.dx) / 2;
      final y = a.center.dy;
      // Just either side of the half-way point: the nearer chip wins.
      await tester.tapAt(Offset(mid - 2, y));
      await tester.tapAt(Offset(mid + 2, y));
      // Well outside each, still its own side.
      await tester.tapAt(Offset(a.left - 8, y));
      await tester.tapAt(Offset(b.right + 8, y));
      expect(opened, ['aaa', 'bbb', 'aaa', 'bbb']);
    });

    testWidgets('chips work inside table cells', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(_scope(const LisaMarkdown('| Clause | Basis |\n|---|---|\n| Assignment | Needs consent [[E:aaa]] |')));
      expect(_chips(tester), ['1']);
    });

    testWidgets('a passage mark opens the document at that passage, an unknown one stays text', (tester) async {
      usePhone(tester);
      final opened = <PassageRef>[];
      await tester.pumpWidget(
        _scope(
          LisaMarkdown(
            'Rent is capped [P1] and notice is [P2].',
            passages: const [PassageRef(key: 'P1', source: 's1', start: 10, end: 40, label: 'Lease s.4')],
            onOpenPassage: opened.add,
          ),
        ),
      );
      expect(_chips(tester), ['1']);
      expect(find.textContaining('[P2]'), findsOneWidget);

      await tester.tap(find.byType(CitationChip));
      expect(opened.single.source, 's1');
      expect(opened.single.start, 10);
    });
  });

  group('content', () {
    testWidgets('headings, lists, code and the house style render', (tester) async {
      usePhone(tester);
      final dash = String.fromCharCode(0x2014);
      await tester.pumpWidget(
        _scope(LisaMarkdown('# Memo\n\n## Findings\n\nTerm $dash 30 days.\n\n1. First\n2. Second\n\n- Bullet\n\n```\nlet x = 1;\n```\n\n`inline`')),
      );
      expect(find.text('Memo'), findsOneWidget);
      expect(find.text('Findings'), findsOneWidget);
      expect(find.text('First'), findsOneWidget);
      expect(find.text('Bullet'), findsOneWidget);
      expect(find.textContaining('let x = 1;'), findsOneWidget);
      expect(find.textContaining('inline'), findsOneWidget);
      // No long dash anywhere on screen.
      expect(find.textContaining(dash), findsNothing);
      expect(find.textContaining('Term, 30 days.'), findsOneWidget);
    });

    testWidgets('tables scroll sideways instead of squeezing', (tester) async {
      usePhone(tester);
      const md =
          '| Clause | Consent | Counterparty | Basis | Risk |\n|---|---|---|---|---|\n| Assignment | Yes | Nordvik | Section 11.2(a) requires prior written consent | High |';
      await tester.pumpWidget(_scope(const LisaMarkdown(md)));

      final sideways = find.byWidgetPredicate((w) => w is SingleChildScrollView && w.scrollDirection == Axis.horizontal);
      expect(sideways, findsWidgets);
      final table = tester.getSize(find.byType(Table));
      expect(table.width, greaterThan(390), reason: 'five readable columns are wider than the phone');
      expect(tester.takeException(), isNull);

      // It really moves.
      await tester.drag(sideways.first, const Offset(-200, 0));
      await tester.pump();
      expect(find.text('Risk'), findsOneWidget);
    });

    testWidgets('a table that fits is not wider than the screen', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(_scope(const LisaMarkdown('| Term | Value |\n|---|---|\n| Notice | 30 days |')));
      expect(tester.getSize(find.byType(Table)).width, lessThanOrEqualTo(390));
    });

    testWidgets('a remote image is never fetched; its description shows instead', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(_scope(const LisaMarkdown('![Signed copy](https://tracker.example/p.png)')));
      expect(find.byType(Image), findsNothing);
      expect(find.text('Signed copy'), findsOneWidget);
    });

    testWidgets('renders in the dark theme without overflowing', (tester) async {
      usePhone(tester);
      await tester.pumpWidget(
        _scope(
          const LisaMarkdown('## Heading\n\nA long paragraph with a mark [[E:aaa]] in the middle of it, running over several lines of text.\n\n> A quote'),
          dark: true,
        ),
      );
      expect(tester.takeException(), isNull);
    });
  });

  group('links', () {
    Future<void> tapLink(WidgetTester tester, String md, {required List<Uri> launched}) async {
      usePhone(tester);
      await tester.pumpWidget(_scope(LisaMarkdown(md), launched: launched));
      final link = find.byWidgetPredicate((w) => w is RichText && w.text.toPlainText().contains('the link'));
      final rich = tester.widget<RichText>(link);
      // Find the span with a tap recogniser and tap it.
      TextSpan? target;
      rich.text.visitChildren((s) {
        if (s is TextSpan && s.recognizer != null) target = s;
        return true;
      });
      expect(target, isNotNull);
      (target!.recognizer! as dynamic).onTap();
      await tester.pumpAndSettle();
    }

    testWidgets('another host asks first, naming it', (tester) async {
      final launched = <Uri>[];
      await tapLink(tester, 'See [the link](https://example.org/page).', launched: launched);

      expect(find.text('Open this link?'), findsOneWidget);
      expect(find.textContaining('example.org'), findsOneWidget);
      expect(launched, isEmpty);

      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(launched, isEmpty);
    });

    testWidgets('confirming opens it in the browser', (tester) async {
      final launched = <Uri>[];
      await tapLink(tester, 'See [the link](https://example.org/page).', launched: launched);
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      expect(launched, [Uri.parse('https://example.org/page')]);
    });

    testWidgets('an address on the site opens at once', (tester) async {
      final launched = <Uri>[];
      // The default site is the US site.
      await tapLink(tester, 'See [the link](https://app.us.councilgpt.com/matters/m1).', launched: launched);
      expect(find.text('Open this link?'), findsNothing);
      expect(launched.single.host, 'app.us.councilgpt.com');
    });

    testWidgets('only a secure address on the site\'s host skips the question', (tester) async {
      final launched = <Uri>[];
      await tapLink(tester, 'See [the link](http://app.us.councilgpt.com/matters/m1).', launched: launched);
      expect(find.text('Open this link?'), findsOneWidget, reason: 'plain http is not the site');
      expect(launched, isEmpty);
    });

    testWidgets('a path on the site means the site, and a script link is refused', (tester) async {
      final launched = <Uri>[];
      await tapLink(tester, 'See [the link](/matters/m1?tab=issues).', launched: launched);
      expect(launched.single.toString(), 'https://app.us.councilgpt.com/matters/m1?tab=issues');

      final bad = <Uri>[];
      await tapLink(tester, 'See [the link](javascript:alert(1)).', launched: bad);
      expect(bad, isEmpty);
      expect(find.text('That kind of link cannot be opened.'), findsOneWidget);
    });
  });

  test('a citation mark is not left in the text that parseCitations reads', () {
    // The renderer parses the same cleaned string the numbering is taken from.
    final cleaned = cleanLisaMarkdown('See [I:abc] and [[E:x1]]');
    expect(parseCitations(cleaned).single.id, 'x1');
  });
}
