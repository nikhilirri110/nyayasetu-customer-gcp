import 'package:flutter/material.dart';

import '../app/theme/spacing.dart';
import '../app/theme/typography.dart';

/// A small capitalised section label with an optional action on the right.
///
/// The row is always [Space.titleRow] tall (a 44pt target for the action), so
/// a title sits the same distance from its content with or without one. A
/// text button action ends exactly on the row's right edge, the same line the
/// cards and fields under it end on.
class SectionTitle extends StatelessWidget {
  const SectionTitle(
    this.title, {
    super.key,
    this.action,
    this.padding = EdgeInsets.zero,
  });

  final String title;
  final Widget? action;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Padding(
      padding: padding,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: Space.titleRow),
        child: Row(
          children: [
            Expanded(
              child: Semantics(header: true, child: Text(title.toUpperCase(), style: text.section)),
            ),
            if (action != null) ...[const SizedBox(width: Space.x3), TrailingActionTheme(child: action!)],
          ],
        ),
      ),
    );
  }
}

/// Text buttons under it end flush on the trailing edge ([trailingTextButton]),
/// unless they set their own padding.
class TrailingActionTheme extends StatelessWidget {
  const TrailingActionTheme({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final base = Theme.of(context).textButtonTheme.style;
    return TextButtonTheme(
      data: TextButtonThemeData(style: base == null ? trailingTextButton() : trailingTextButton().merge(base)),
      child: child,
    );
  }
}
