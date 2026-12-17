import 'package:councilgpt_os/app/tab_bar.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/core/terms.dart';
import 'package:councilgpt_os/features/matters/matter_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app/app_rig.dart';

/// The words for a matter follow the site: "case" on the India site, "matter"
/// on the US site, and on a custom server whatever country it reports.
void main() {
  tearDown(() => Terms.current = Terms.matterWords);

  group('the words per site', () {
    Terms termsFor(Site site, {String? country}) {
      final c = ProviderContainer(
        overrides: [
          siteProvider.overrideWith(() => _FixedSite(site)),
          deploymentCountryProvider.overrideWith((ref) async => country),
        ],
      );
      addTearDown(c.dispose);
      return c.read(termsProvider);
    }

    test('India: case words', () {
      final t = termsFor(Site.india);
      expect([t.matter, t.matters, t.Matter, t.Matters, t.MATTERS], ['case', 'cases', 'Case', 'Cases', 'CASES']);
      expect(t.count(1), '1 case');
      expect(t.count(3), '3 cases');
    });

    test('US: matter words', () {
      final t = termsFor(Site.us);
      expect([t.matter, t.matters, t.Matter, t.Matters], ['matter', 'matters', 'Matter', 'Matters']);
      expect(t.count(2), '2 matters');
    });

    test('a custom server: its reported country, else matter', () async {
      for (final (country, cases) in [('IN', true), ('US', false), (null, false)]) {
        final c = ProviderContainer(
          overrides: [
            siteProvider.overrideWith(() => _FixedSite(Site.custom('http://localhost:3100'))),
            deploymentCountryProvider.overrideWith((ref) async => country),
          ],
        );
        addTearDown(c.dispose);
        await c.read(deploymentCountryProvider.future);
        expect(c.read(termsProvider).cases, cases, reason: 'country $country');
      }
    });

    test('the firm number is the File number on the India site, so the court case number keeps its name', () {
      expect(Terms.caseWords.firmNumber, 'File number');
      expect(Terms.matterWords.firmNumber, 'Matter number');
      Terms.current = Terms.caseWords;
      expect(matterRef('26-0001'), 'File 26-0001');
      Terms.current = Terms.matterWords;
      expect(matterRef('26-0001'), '#26-0001');
    });
  });

  test('apply swaps the words and keeps capitals, and leaves other words alone', () {
    const c = Terms.caseWords;
    expect(c.apply('New matter'), 'New case');
    expect(c.apply('Matters'), 'Cases');
    expect(c.apply('Your matters could not be loaded'), 'Your cases could not be loaded');
    expect(c.apply('Matter number'), 'File number');
    expect(c.apply('a different matter number'), 'a different file number');
    expect(c.apply('MATTERS'), 'CASES');
    expect(c.apply('Mattress'), 'Mattress');
    expect(Terms.matterWords.apply('New matter'), 'New matter');
  });

  group('on the India site', () {
    testWidgets('the tab bar says Cases', (tester) async {
      await pumpApp(tester, overrides: [termsProvider.overrideWithValue(Terms.caseWords)]);
      expect(find.descendant(of: find.byType(AppTabBar), matching: find.text('Cases')), findsOneWidget);
      expect(find.descendant(of: find.byType(AppTabBar), matching: find.text('Matters')), findsNothing);
    });

    testWidgets("Today's case shortcuts say Cases", (tester) async {
      await pumpApp(
        tester,
        overrides: [termsProvider.overrideWithValue(Terms.caseWords)],
        matters: [matterJson('m1', 'Harbor lease'), matterJson('m2', 'Sharma v. State')],
        approvals: [approvalJson('a1', matter: 'm1'), approvalJson('a2', matter: 'm2')],
      );
      expect(find.text('CASES'), findsOneWidget);
      expect(find.textContaining('matters', findRichText: true), findsNothing);
    });

    testWidgets('the US site keeps Matters', (tester) async {
      await pumpApp(tester);
      expect(find.descendant(of: find.byType(AppTabBar), matching: find.text('Matters')), findsOneWidget);
      expect(Terms.current, Terms.matterWords);
    });
  });
}

class _FixedSite extends SiteController {
  _FixedSite(this.site);

  final Site site;

  @override
  Site build() => site;
}
