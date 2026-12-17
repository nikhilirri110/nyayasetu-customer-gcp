import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';

/// The radius of an inset grouped card (iOS's 12 to 14 point continuous corner).
const double kGroupRadius = 14;

/// The card colour of an inset grouped list, light and dark.
Color groupFill(BuildContext context) => Theme.of(context).colorScheme.surfaceContainerLowest;

/// A hairline between two rows of a grouped card, inset to where the text
/// starts ([indent]), as iOS draws it.
class GroupSeparator extends StatelessWidget {
  const GroupSeparator({super.key, this.indent = 16});

  final double indent;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsetsDirectional.only(start: indent),
    // Dark mode's border is 8% white: a hairline at 0.5 needs a little more
    // to show, so it doubles there; light mode's opaque border is right as is.
    child: Container(height: 0.5, color: Theme.of(context).brightness == Brightness.dark ? Colors.white.withValues(alpha: 0.16) : StatusColors.of(context).border),
  );
}

/// The card around a group of rows: the card colour, the continuous corner and
/// a hairline edge, no heavy border; a soft lift only in dark mode, where the
/// card would otherwise sink into the page.
BoxDecoration groupDecoration(BuildContext context, {BorderRadius? radius}) {
  final dark = Theme.of(context).brightness == Brightness.dark;
  return BoxDecoration(
    color: groupFill(context),
    borderRadius: radius ?? BorderRadius.circular(kGroupRadius),
    border: Border.all(color: StatusColors.of(context).border, width: 0.5),
    boxShadow: dark ? const [BoxShadow(color: Color(0x33000000), blurRadius: 6, offset: Offset(0, 1))] : null,
  );
}

/// One row of a long grouped list built lazily: row [index] of [count] draws
/// its slice of the card (the rounded top on the first, the bottom on the
/// last) and the inset hairline above it.
class GroupedSlice extends StatelessWidget {
  const GroupedSlice({super.key, required this.index, required this.count, required this.child, this.indent = 16});

  final int index;
  final int count;
  final double indent;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    const r = Radius.circular(kGroupRadius);
    final first = index == 0;
    final last = index == count - 1;
    final radius = BorderRadius.only(topLeft: first ? r : Radius.zero, topRight: first ? r : Radius.zero, bottomLeft: last ? r : Radius.zero, bottomRight: last ? r : Radius.zero);
    final edge = BorderSide(color: StatusColors.of(context).border, width: 0.5);
    return Container(
      decoration: BoxDecoration(
        color: groupFill(context),
        borderRadius: radius,
        border: Border(left: edge, right: edge, top: first ? edge : BorderSide.none, bottom: last ? edge : BorderSide.none),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [if (!first) GroupSeparator(indent: indent), child],
      ),
    );
  }
}
