import 'package:flutter/material.dart';

import '../app/theme/typography.dart';

/// A round avatar with one or two initials, as on the web.
class Avatar extends StatelessWidget {
  const Avatar({super.key, this.name, this.initials, this.size = 24});

  final String? name;

  /// Overrides the initials worked out from [name].
  final String? initials;
  final double size;

  /// "Maya Rao" -> "MR", "maya" -> "M", nothing -> "?".
  static String initialsFor(String? name) {
    final parts = (name ?? '').trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty);
    final letters = parts.take(2).map((p) => String.fromCharCode(p.runes.first)).join();
    return letters.isEmpty ? '?' : letters.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    final shown = (initials != null && initials!.isNotEmpty) ? initials! : initialsFor(name);
    return Semantics(
      label: name ?? shown,
      excludeSemantics: true,
      child: SizedBox(
        width: size,
        height: size,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: scheme.secondary,
            shape: BoxShape.circle,
            border: Border.all(color: scheme.surface, width: 2),
          ),
          // The initials stay inside the circle at any text size.
          child: Center(
            child: MediaQuery.withNoTextScaling(
              child: Text(
                shown,
                style: text.meta
                    .copyWith(fontSize: size * 0.42, color: scheme.onSecondary, height: 1)
                    .weight(600),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
