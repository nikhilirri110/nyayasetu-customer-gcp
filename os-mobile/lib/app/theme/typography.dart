import 'package:flutter/material.dart';

/// The app's text styles. Same families as the web: Newsreader for statements
/// (matter names, objectives, document titles), Geist for the interface, Geist
/// Mono for references and numbers.
///
/// Sizes are plain logical pixels. `Text` multiplies them by the ambient
/// `MediaQuery.textScaler`, so Dynamic Type and Android font scaling apply to
/// every style without any extra work at the call site.
@immutable
class AppText extends ThemeExtension<AppText> {
  const AppText({
    required this.display,
    required this.title,
    required this.section,
    required this.body,
    required this.meta,
    required this.mono,
  });

  /// Newsreader 28. Screen headline.
  final TextStyle display;

  /// Newsreader 20. Card and sheet titles.
  final TextStyle title;

  /// Geist 11, semibold, tracked. Small section labels. Show the text in capitals:
  /// `Text(label.toUpperCase(), style: text.section)`.
  final TextStyle section;

  /// Geist 15. Reading and form text.
  final TextStyle body;

  /// Geist 13 in the muted colour. Dates, counts, helper lines.
  final TextStyle meta;

  /// Geist Mono 13. Matter references, amounts, ids.
  final TextStyle mono;

  static const serifFamily = 'Newsreader';
  static const sansFamily = 'Geist';
  static const monoFamily = 'GeistMono';

  /// Builds the set for one theme from its ink and muted colours.
  factory AppText.withColors({required Color ink, required Color muted}) {
    return AppText(
      display: _style(serifFamily, 28, 400, ink, height: 1.2, letterSpacing: -0.2, opticalSize: 28),
      title: _style(serifFamily, 20, 400, ink, height: 1.25, letterSpacing: -0.1, opticalSize: 20),
      section: _style(sansFamily, 11, 600, muted, height: 1.3, letterSpacing: 0.6),
      body: _style(sansFamily, 15, 400, ink, height: 1.4),
      meta: _style(sansFamily, 13, 400, muted, height: 1.35),
      mono: _style(monoFamily, 13, 400, ink, height: 1.35),
    );
  }

  static AppText of(BuildContext context) => Theme.of(context).extension<AppText>()!;

  static TextStyle _style(
    String family,
    double size,
    int weight,
    Color color, {
    required double height,
    double letterSpacing = 0,
    double? opticalSize,
  }) {
    return TextStyle(
      fontFamily: family,
      fontSize: size,
      fontWeight: FontWeight.values[(weight ~/ 100) - 1],
      // The bundled files are variable fonts; ask for the weight (and, for the
      // serif, the optical size) on the axes directly so it renders the same everywhere.
      fontVariations: [
        FontVariation('wght', weight.toDouble()),
        if (opticalSize != null) FontVariation('opsz', opticalSize.clamp(6, 72).toDouble()),
      ],
      color: color,
      height: height,
      letterSpacing: letterSpacing,
    );
  }

  @override
  AppText copyWith({
    TextStyle? display,
    TextStyle? title,
    TextStyle? section,
    TextStyle? body,
    TextStyle? meta,
    TextStyle? mono,
  }) {
    return AppText(
      display: display ?? this.display,
      title: title ?? this.title,
      section: section ?? this.section,
      body: body ?? this.body,
      meta: meta ?? this.meta,
      mono: mono ?? this.mono,
    );
  }

  @override
  AppText lerp(ThemeExtension<AppText>? other, double t) {
    if (other is! AppText) return this;
    return AppText(
      display: TextStyle.lerp(display, other.display, t)!,
      title: TextStyle.lerp(title, other.title, t)!,
      section: TextStyle.lerp(section, other.section, t)!,
      body: TextStyle.lerp(body, other.body, t)!,
      meta: TextStyle.lerp(meta, other.meta, t)!,
      mono: TextStyle.lerp(mono, other.mono, t)!,
    );
  }
}

/// Changes the weight of a style built by [AppText].
///
/// The bundled fonts are variable, and [AppText] pins the weight on the `wght`
/// axis, so `copyWith(fontWeight: ...)` alone would leave the axis at its old
/// value. This sets both.
extension AppTextWeight on TextStyle {
  TextStyle weight(int weight) {
    assert(
      weight >= 100 && weight <= 900 && weight % 100 == 0,
      'weight must be 100, 200, ... 900, got $weight',
    );
    return copyWith(
      fontWeight: FontWeight.values[(weight ~/ 100) - 1],
      fontVariations: [
        for (final v in fontVariations ?? const <FontVariation>[])
          if (v.axis != 'wght') v,
        FontVariation('wght', weight.toDouble()),
      ],
    );
  }
}

/// Above this text scale (iOS accessibility sizes, Android 160% and up) rows
/// put their trailing meta (a time, a due date) under the title, so the title
/// keeps the row's whole width.
const kLargeTextScale = 1.6;

/// Headlines ([AppText.display]) grow with the text size up to this factor:
/// beyond it a 26 to 32pt serif cannot fit one word on a phone line, and the
/// word (or its comma) is cut onto the next line.
const kDisplayMaxTextScale = 2.0;

/// Whether the person reads at an accessibility text size (see [kLargeTextScale]).
bool isLargeText(BuildContext context) => MediaQuery.textScalerOf(context).scale(15) > 15 * kLargeTextScale;

/// The text scaler for a headline: the ambient one, capped at [kDisplayMaxTextScale].
TextScaler headlineScaler(BuildContext context) => MediaQuery.textScalerOf(context).clamp(maxScaleFactor: kDisplayMaxTextScale);
