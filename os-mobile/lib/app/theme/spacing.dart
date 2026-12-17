import 'package:flutter/material.dart';

/// The one spacing scale, in logical points. Layout code takes its gaps from
/// here, so screens share one rhythm:
///
/// * [gutter]: the page's left and right inset, the same on both sides.
/// * [section]: between one section and the next.
/// * [stack]: between cards, fields and buttons stacked in a section.
/// * [card]: inside a card or panel.
/// * [inline]: between chips, buttons and badges side by side (never less).
abstract final class Space {
  static const double x1 = 4;
  static const double x2 = 8;
  static const double x3 = 12;
  static const double x4 = 16;
  static const double x5 = 20;
  static const double x6 = 24;
  static const double x8 = 32;

  /// Every scale step, smallest first (for tests and the gallery).
  static const List<double> scale = [x1, x2, x3, x4, x5, x6, x8];

  /// The page's side inset. Cards, fields, section titles and their actions
  /// all start and end on these two lines.
  static const double gutter = x4;

  /// Above a section title row, from the content of the section before. The
  /// 44pt row centres its title, so about 32pt shows between sections.
  static const double section = x5;

  /// Between stacked cards, fields and buttons.
  static const double stack = x4;

  /// Inside a card.
  static const double card = x4;

  /// Between things side by side: chips, buttons, badges.
  static const double inline = x2;

  /// The height of a section title row: a 44pt target for its action, the
  /// same height with or without one, so every title sits the same distance
  /// from what follows. The title is centred in it, which leaves about 12pt
  /// between the title and the content under it with no extra gap.
  static const double titleRow = 44;
}

/// Insets built from [Space].
abstract final class Insets {
  /// The page's left and right gutter.
  static const page = EdgeInsets.symmetric(horizontal: Space.gutter);

  /// Inside a card.
  static const card = EdgeInsets.all(Space.card);
}

/// A text button whose label ends exactly on its row's trailing edge (the
/// page gutter or the card's inner edge), with the 44pt target kept: the
/// padding sits only on the leading side.
ButtonStyle trailingTextButton({Color? color}) => TextButton.styleFrom(
  minimumSize: const Size(44, 44),
  padding: const EdgeInsetsDirectional.only(start: Space.x2),
  alignment: AlignmentDirectional.centerEnd,
  // The 44pt minimum is the target; no extra padding, so a title row stays 44pt.
  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
  foregroundColor: color,
);

/// An icon button at the end of a row: the icon sits at the trailing side of
/// its 44pt target, so the glyph ends on the row's edge instead of 12pt in.
ButtonStyle trailingIconButton() => IconButton.styleFrom(
  minimumSize: const Size(44, 44),
  padding: EdgeInsets.zero,
  alignment: AlignmentDirectional.centerEnd,
);
