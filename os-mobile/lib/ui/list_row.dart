import 'package:flutter/material.dart';

import '../app/theme/spacing.dart';

import '../app/theme/theme.dart';
import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';

/// The chevron of a row that opens something. Its stroke, not its icon box,
/// ends on the row's trailing edge, so every chevron in the app lines up with
/// the cards' and fields' right edge (a 20pt Material chevron has about 7pt of
/// empty space either side of the stroke).
class Disclosure extends StatelessWidget {
  const Disclosure({super.key});

  @override
  Widget build(BuildContext context) {
    final color = StatusColors.of(context).mutedFg;
    return ExcludeSemantics(
      child: SizedBox(
        width: 6,
        height: 20,
        child: OverflowBox(maxWidth: 20, maxHeight: 20, child: Icon(Icons.chevron_right_rounded, size: 20, color: color)),
      ),
    );
  }
}

/// One row of a list: optional leading widget, a title, an optional second line,
/// optional trailing widget and a chevron when it opens something. At least 44pt
/// tall, with a hairline under it.
class ListRow extends StatelessWidget {
  const ListRow({
    super.key,
    required this.title,
    this.subtitle,
    this.leading,
    this.trailing,
    this.onTap,
    this.chevron = false,
    this.divider = true,
    this.serifTitle = false,
    this.padding = const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
  });

  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;

  /// Show a chevron after the trailing widget, for rows that open a screen.
  final bool chevron;

  /// Draw the hairline under the row.
  final bool divider;

  /// Set the title in the serif, for matter and document names.
  final bool serifTitle;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final titleStyle = serifTitle ? text.title.copyWith(fontSize: 17) : text.body.weight(500);
    final content = Container(
      constraints: const BoxConstraints(minHeight: kMinTouchTarget),
      padding: padding,
      decoration: BoxDecoration(
        border: divider ? Border(bottom: BorderSide(color: status.border)) : null,
      ),
      // The trailing widget never takes more than 40% of the row, so a long pill
      // shortens itself instead of squeezing the title out at large text sizes.
      child: LayoutBuilder(
        builder: (context, box) => Row(
          children: [
            if (leading != null) ...[leading!, const SizedBox(width: 12)],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(title, style: titleStyle, maxLines: 2, overflow: TextOverflow.ellipsis),
                  if (subtitle != null) ...[
                    const SizedBox(height: 2),
                    Text(subtitle!, style: text.meta, maxLines: 2, overflow: TextOverflow.ellipsis),
                  ],
                ],
              ),
            ),
            if (trailing != null) ...[
              const SizedBox(width: 12),
              ConstrainedBox(
                constraints: BoxConstraints(maxWidth: box.maxWidth * 0.4),
                child: trailing,
              ),
            ],
            if (chevron) ...[const SizedBox(width: Space.x3), const Disclosure()],
          ],
        ),
      ),
    );
    if (onTap == null) return content;
    return Semantics(
      button: true,
      child: InkWell(onTap: onTap, child: content),
    );
  }
}
