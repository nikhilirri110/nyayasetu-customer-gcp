import 'dart:io';
import 'dart:math' as math;

import 'package:councilgpt_os/app/app.dart';
import 'package:councilgpt_os/app/theme/theme.dart';
import 'package:councilgpt_os/app/theme/tokens.dart';
import 'package:councilgpt_os/app/theme/typography.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app_fonts.dart';
import 'core/pb_client_test.dart' show FakeSecrets;

/// OKLCH to sRGB (Bjorn Ottosson's matrices), written independently of
/// `tool/oklch_to_hex.mjs` so the constants in tokens.dart are checked by a second implementation.
List<int> oklchToRgb(double l, double c, double hDeg) {
  final h = hDeg * math.pi / 180;
  final a = c * math.cos(h);
  final b = c * math.sin(h);
  final lp = math.pow(l + 0.3963377774 * a + 0.2158037573 * b, 3).toDouble();
  final mp = math.pow(l - 0.1055613458 * a - 0.0638541728 * b, 3).toDouble();
  final sp = math.pow(l - 0.0894841775 * a - 1.291485548 * b, 3).toDouble();
  final lin = [
    4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp,
    -1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp,
    -0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp,
  ];
  return lin.map((v) {
    final x = v.clamp(0.0, 1.0);
    final g = x <= 0.0031308 ? 12.92 * x : 1.055 * math.pow(x, 1 / 2.4) - 0.055;
    return (g * 255).round();
  }).toList();
}

/// "oklch(0.42 0.09 155)", "oklch(1 0 0 / 8%)" or "#ffffff" to 0xAARRGGBB.
int cssToArgb(String css) {
  final hex = RegExp(r'^#([0-9a-fA-F]{6})$').firstMatch(css.trim());
  if (hex != null) return 0xFF000000 | int.parse(hex.group(1)!, radix: 16);
  final m = RegExp(r'^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:/\s*([\d.]+)(%?))?\s*\)$')
      .firstMatch(css.trim());
  if (m == null) throw FormatException('Unsupported colour: $css');
  final rgb = oklchToRgb(double.parse(m[1]!), double.parse(m[2]!), double.parse(m[3]!));
  var alpha = 1.0;
  if (m[4] != null) alpha = m[5]!.isEmpty ? double.parse(m[4]!) : double.parse(m[4]!) / 100;
  return (((alpha * 255).round()) << 24) | (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

void expectSameColor(Color actual, int expectedArgb, {required String reason}) {
  final want = Color(expectedArgb);
  expect(actual.toARGB32() >> 24, expectedArgb >> 24, reason: '$reason alpha');
  for (final (name, got, exp) in [
    ('red', actual.toARGB32() >> 16 & 0xFF, expectedArgb >> 16 & 0xFF),
    ('green', actual.toARGB32() >> 8 & 0xFF, expectedArgb >> 8 & 0xFF),
    ('blue', actual.toARGB32() & 0xFF, expectedArgb & 0xFF),
  ]) {
    expect((got - exp).abs() <= 1, isTrue, reason: '$reason $name: $actual vs $want');
  }
}

Map<String, String> cssBlock(String css, String selector) {
  final start = css.indexOf('\n$selector {');
  final open = css.indexOf('{', start);
  var depth = 0;
  for (var i = open; i < css.length; i++) {
    if (css[i] == '{') depth++;
    if (css[i] == '}' && --depth == 0) {
      final out = <String, String>{};
      final decl = RegExp(r'^\s*--([\w-]+):\s*([^;]+);', multiLine: true);
      for (final m in decl.allMatches(css.substring(open + 1, i))) {
        out[m[1]!] = m[2]!.trim();
      }
      return out;
    }
  }
  throw StateError('unterminated $selector block');
}

/// The whole app, signed out, with its storage faked: what the phone shows first.
Future<Widget> appUnderTest() async {
  SharedPreferences.setMockInitialValues({'site': 'us'});
  final prefs = await SharedPreferences.getInstance();
  final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
  return ProviderScope(
    overrides: [
      sharedPreferencesProvider.overrideWithValue(prefs),
      authStoreProvider.overrideWithValue(store),
    ],
    child: const CouncilGptApp(),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadAppFonts);

  test('primary_matches_web_forest_green', () {
    final expected = cssToArgb('oklch(0.42 0.09 155)');
    expect(Tokens.lightScheme.primary.toARGB32(), expected);
    expect(Tokens.lightScheme.primary.toARGB32(), 0xFF185B37);
  });

  test('tokens_match_web_globals_css', () {
    const aaDarkened = {':root --muted-foreground', ':root --judgment'};
    final file = File('../app/globals.css');
    if (!file.existsSync()) {
      markTestSkipped('app/globals.css is not next to os-mobile/ in this checkout');
      return;
    }
    final css = file.readAsStringSync();
    for (final (selector, scheme, s) in [
      (':root', Tokens.lightScheme, Tokens.lightStatus),
      ('.dark', Tokens.darkScheme, Tokens.darkStatus),
    ]) {
      final v = cssBlock(css, selector);
      void check(String name, Color actual) {
        final web = Color(cssToArgb(v[name]!));
        // Darkened on purpose so text keeps WCAG AA on the app's fills
        // (test/app/contrast_test.dart); they must stay darker than the web's.
        if (aaDarkened.contains('$selector --$name')) {
          expect(actual.computeLuminance(), lessThan(web.computeLuminance()), reason: '$selector --$name is darker than the web');
          return;
        }
        expectSameColor(actual, cssToArgb(v[name]!), reason: '$selector --$name');
      }
      check('primary', scheme.primary);
      check('primary-foreground', scheme.onPrimary);
      check('secondary', scheme.secondary);
      check('secondary-foreground', scheme.onSecondary);
      check('destructive', scheme.error);
      check('background', scheme.surface);
      check('foreground', scheme.onSurface);
      check('muted-foreground', scheme.onSurfaceVariant);
      check('card', scheme.surfaceContainerLowest);
      check('muted', scheme.surfaceContainerHighest);
      check('border', scheme.outline);
      check('input', scheme.outlineVariant);
      check('lisa-accent', scheme.tertiary);
      check('ok', s.ok);
      check('ok-soft', s.okSoft);
      check('run', s.run);
      check('run-soft', s.runSoft);
      check('judgment', s.judgment);
      check('judgment-soft', s.judgmentSoft);
      check('blocked', s.blocked);
      check('blocked-soft', s.blockedSoft);
      check('lisa-accent', s.lisaAccent);
      check('paper', s.paper);
      check('border', s.border);
      check('muted', s.muted);
      check('muted-foreground', s.mutedFg);
    }
  });

  test('dark_theme_has_all_status_colors', () {
    final dark = AppTheme.dark();
    final light = AppTheme.light().extension<StatusColors>()!;
    expect(dark.brightness, Brightness.dark);
    final status = dark.extension<StatusColors>();
    expect(status, isNotNull);
    final fields = {
      'ok': status!.ok,
      'okSoft': status.okSoft,
      'run': status.run,
      'runSoft': status.runSoft,
      'judgment': status.judgment,
      'judgmentSoft': status.judgmentSoft,
      'blocked': status.blocked,
      'blockedSoft': status.blockedSoft,
      'lisaAccent': status.lisaAccent,
      'paper': status.paper,
      'border': status.border,
      'muted': status.muted,
      'mutedFg': status.mutedFg,
    };
    expect(fields.length, 13);
    // The dark set is its own palette, not the light one reused.
    final lightFields = {
      'ok': light.ok,
      'okSoft': light.okSoft,
      'run': light.run,
      'runSoft': light.runSoft,
      'judgment': light.judgment,
      'judgmentSoft': light.judgmentSoft,
      'blocked': light.blocked,
      'blockedSoft': light.blockedSoft,
      'lisaAccent': light.lisaAccent,
      'paper': light.paper,
      'border': light.border,
      'muted': light.muted,
      'mutedFg': light.mutedFg,
    };
    for (final name in fields.keys) {
      expect(fields[name], isNot(lightFields[name]), reason: '$name is identical in light and dark');
    }
    // Dark status text reads on its soft fill.
    for (final (fg, bg) in [
      (status.ok, status.okSoft),
      (status.run, status.runSoft),
      (status.judgment, status.judgmentSoft),
      (status.blocked, status.blockedSoft),
    ]) {
      expect(fg.computeLuminance(), greaterThan(bg.computeLuminance()));
    }
    expect(dark.scaffoldBackgroundColor, Tokens.darkScheme.surface);
    expect(light.lerp(status, 0.5).ok, Color.lerp(light.ok, status.ok, 0.5));
  });

  test('text_styles_use_bundled_fonts', () async {
    final t = AppText.withColors(ink: Colors.black, muted: Colors.grey);
    expect(t.display.fontFamily, 'Newsreader');
    expect(t.display.fontSize, 28);
    expect(t.title.fontFamily, 'Newsreader');
    expect(t.title.fontSize, 20);
    expect(t.section.fontFamily, 'Geist');
    expect(t.section.fontSize, 11);
    expect(t.section.fontWeight, FontWeight.w600);
    expect(t.section.letterSpacing, 0.6);
    expect(t.body.fontFamily, 'Geist');
    expect(t.body.fontSize, 15);
    expect(t.meta.fontFamily, 'Geist');
    expect(t.meta.fontSize, 13);
    expect(t.meta.color, Colors.grey);
    expect(t.mono.fontFamily, 'GeistMono');
    expect(t.mono.fontSize, 13);

    // Both themes carry the same set, and the families are really in the bundle.
    for (final theme in [AppTheme.light(), AppTheme.dark()]) {
      final fromTheme = theme.extension<AppText>()!;
      expect(fromTheme.display.fontFamily, 'Newsreader');
      expect(fromTheme.mono.fontFamily, 'GeistMono');
      expect(theme.textTheme.bodyMedium!.fontFamily, 'Geist');
    }
    final manifest = await rootBundle.loadString('FontManifest.json');
    for (final family in ['Geist', 'GeistMono', 'Newsreader']) {
      expect(manifest, contains('"family":"$family"'), reason: '$family missing from the font bundle');
    }
    for (final file in ['Geist-Variable', 'GeistMono-Variable', 'Newsreader-Variable']) {
      expect((await rootBundle.load('assets/fonts/$file.ttf')).lengthInBytes, greaterThan(100000));
    }
  });

  testWidgets('text_styles_scale_with_the_system_text_size', (tester) async {
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    await tester.pumpWidget(await appUnderTest());
    final normal = tester.getSize(find.text('CouncilGPT')).height;

    tester.platformDispatcher.textScaleFactorTestValue = 2;
    await tester.pump();
    final large = tester.getSize(find.text('CouncilGPT')).height;

    expect(large, greaterThan(normal * 1.5));
  });

  testWidgets('buttons_meet_the_44_point_touch_target', (tester) async {
    await tester.pumpWidget(await appUnderTest());
    expect(tester.getSize(find.byType(FilledButton)).height, greaterThanOrEqualTo(kMinTouchTarget));
  });

  testWidgets('app_follows_the_phone_light_and_dark_setting', (tester) async {
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    Brightness current() => Theme.of(tester.element(find.byType(Scaffold))).brightness;
    Color page() => Theme.of(tester.element(find.byType(Scaffold))).scaffoldBackgroundColor;

    tester.platformDispatcher.platformBrightnessTestValue = Brightness.light;
    await tester.pumpWidget(await appUnderTest());
    expect(find.text('CouncilGPT'), findsOneWidget);
    expect(current(), Brightness.light);
    expect(page(), Tokens.lightScheme.surface);

    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    await tester.pumpAndSettle(); // MaterialApp animates theme changes
    expect(current(), Brightness.dark);
    expect(page(), Tokens.darkScheme.surface);
  });
}
