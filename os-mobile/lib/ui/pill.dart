import 'package:flutter/material.dart';

import '../app/theme/typography.dart';
import 'tone.dart';

/// A small rounded label: soft tinted background, matching text, hairline ring.
class Pill extends StatelessWidget {
  const Pill({
    super.key,
    required this.label,
    this.tone = Tone.muted,
    this.icon,
    this.mono = false,
  });

  final String label;
  final Tone tone;

  /// Optional icon shown before the label, 12pt, in the pill's colour.
  final IconData? icon;

  /// Set the label in Geist Mono (references and risk classes).
  final bool mono;

  @override
  Widget build(BuildContext context) {
    final colors = ToneColors.of(context, tone);
    final text = AppText.of(context);
    final base = mono ? text.mono.copyWith(fontSize: 10.5) : text.meta.copyWith(fontSize: 11.5);
    final style = base.weight(500).copyWith(color: colors.foreground, height: 16 / 11.5);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: colors.background,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: colors.foreground.withValues(alpha: 0.15)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              ExcludeSemantics(child: Icon(icon, size: 12, color: colors.foreground)),
              const SizedBox(width: 4),
            ],
            Flexible(
              child: Text(label, style: style, maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
          ],
        ),
      ),
    );
  }
}
