import 'package:councilgpt_os/app/theme/tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// WCAG AA (4.5:1 for body text) for every text colour the app sets on every
/// fill it sets it on, in both themes. Checked from the tokens, so it holds on
/// every screen that uses them.
double contrast(Color a, Color b) {
  final la = a.computeLuminance();
  final lb = b.computeLuminance();
  final (hi, lo) = la > lb ? (la, lb) : (lb, la);
  return (hi + 0.05) / (lo + 0.05);
}

void main() {
  for (final dark in [false, true]) {
    final scheme = dark ? Tokens.darkScheme : Tokens.lightScheme;
    final s = dark ? Tokens.darkStatus : Tokens.lightStatus;
    final theme = dark ? 'dark' : 'light';
    final fills = <String, Color>{
      'page': scheme.surface,
      'card': scheme.surfaceContainerLowest,
      'muted fill': s.muted,
      'paper': s.paper,
      'tab bar fill': Color.alphaBlend(scheme.onSurface.withValues(alpha: 0.05), scheme.surface),
    };

    test('$theme: body and muted text keep AA on every fill', () {
      for (final MapEntry(key: name, value: fill) in fills.entries) {
        expect(contrast(scheme.onSurface, fill), greaterThanOrEqualTo(4.5), reason: 'text on $name');
        expect(contrast(s.mutedFg, fill), greaterThanOrEqualTo(4.5), reason: 'muted text on $name');
        expect(contrast(scheme.onSurfaceVariant, fill), greaterThanOrEqualTo(4.5), reason: 'variant text on $name');
      }
    });

    test('$theme: each tone reads on its own tint and on the page', () {
      final tones = <String, (Color, Color)>{
        'ok': (s.ok, s.okSoft),
        'run': (s.run, s.runSoft),
        'judgment': (s.judgment, s.judgmentSoft),
        'blocked': (s.blocked, s.blockedSoft),
        'muted': (s.mutedFg, s.muted),
        'primary': (scheme.primary, Color.alphaBlend(scheme.primary.withValues(alpha: 0.1), scheme.surface)),
      };
      for (final MapEntry(key: name, value: (fg, bg)) in tones.entries) {
        expect(contrast(fg, bg), greaterThanOrEqualTo(4.5), reason: '$name on its tint');
        expect(contrast(fg, scheme.surface), greaterThanOrEqualTo(4.5), reason: '$name on the page');
        expect(contrast(fg, scheme.surfaceContainerLowest), greaterThanOrEqualTo(4.5), reason: '$name on a card');
      }
    });

    test('$theme: filled buttons', () {
      expect(contrast(scheme.onPrimary, scheme.primary), greaterThanOrEqualTo(4.5), reason: 'primary button');
      // What onSolid() gives: white in light mode, the page colour in dark.
      final onSolid = dark ? scheme.surface : Colors.white;
      expect(contrast(onSolid, s.blocked), greaterThanOrEqualTo(4.5), reason: 'destructive button');
      for (final solid in [s.ok, s.run, s.judgment, s.blocked]) {
        expect(contrast(onSolid, solid), greaterThanOrEqualTo(3), reason: 'a check on a filled glyph');
      }
    });
  }
}
