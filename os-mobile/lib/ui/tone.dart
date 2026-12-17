import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';

/// The semantic palette a status can carry. Matches the web's
/// `ok / run / judgment / blocked / muted / primary` tones.
///
/// Colour never carries meaning alone: every use is paired with text or an icon.
enum Tone { ok, run, judgment, blocked, muted, primary }

/// Text or an icon on a [ToneColors.solid] fill (a destructive button, a
/// filled step glyph): white in light mode; in dark mode the page colour, as
/// white on the lighter dark-mode tones falls below AA.
Color onSolid(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark ? Theme.of(context).colorScheme.surface : Colors.white;

/// Foreground, soft background and solid colour for one [Tone] in the current theme.
@immutable
class ToneColors {
  const ToneColors({required this.foreground, required this.background, required this.solid});

  /// Text and icon colour on [background].
  final Color foreground;

  /// Soft tint used behind pills.
  final Color background;

  /// Full-strength colour for dots and filled glyphs.
  final Color solid;

  static ToneColors of(BuildContext context, Tone tone) {
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    switch (tone) {
      case Tone.ok:
        return ToneColors(foreground: status.ok, background: status.okSoft, solid: status.ok);
      case Tone.run:
        return ToneColors(foreground: status.run, background: status.runSoft, solid: status.run);
      case Tone.judgment:
        return ToneColors(
          foreground: status.judgment,
          background: status.judgmentSoft,
          solid: status.judgment,
        );
      case Tone.blocked:
        return ToneColors(
          foreground: status.blocked,
          background: status.blockedSoft,
          solid: status.blocked,
        );
      case Tone.muted:
        return ToneColors(
          foreground: status.mutedFg,
          background: status.muted,
          solid: status.mutedFg.withValues(alpha: 0.4),
        );
      case Tone.primary:
        return ToneColors(
          foreground: scheme.primary,
          background: scheme.primary.withValues(alpha: 0.1),
          solid: scheme.primary,
        );
    }
  }
}
