
import 'package:flutter/material.dart';

import '../app/theme/typography.dart';
import '../core/format.dart';
import '../core/terms.dart';

/// The time at the end of a list row's first line: "now", "8 m", "8 h",
/// "3 d", then the day ("18 Oct" on the India site, "Oct 18" on the US one),
/// right aligned in a column of its own so a list of them lines up. Read out
/// in full ("3 hours ago").
class TrailingTime extends StatelessWidget {
  const TrailingTime(this.at, {super.key, required this.now});

  final DateTime? at;
  final DateTime now;

  /// The narrowest the column is, so short times ("8 h") still line up with
  /// longer ones ("18 Oct") in the rows above and below.
  static const double minWidth = 44;

  @override
  Widget build(BuildContext context) {
    final label = compactAgo(at, now: now, dayFirst: terms.cases);
    if (label.isEmpty) return const SizedBox.shrink();
    return Semantics(
      label: agoAt(at, now: now),
      excludeSemantics: true,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minWidth: minWidth),
        child: Text(
          label,
          textAlign: TextAlign.end,
          maxLines: 1,
          style: AppText.of(context).meta.copyWith(fontSize: 13, fontFeatures: const [FontFeature.tabularFigures()]),
        ),
      ),
    );
  }
}
