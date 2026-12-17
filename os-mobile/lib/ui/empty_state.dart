import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';

/// Shown when a list or screen has nothing in it yet: a quiet icon, a plain
/// title, one line of help and an optional action.
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.title, this.body, this.icon, this.action});

  final String title;
  final String? body;
  final IconData? icon;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 48),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 360),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: status.muted, shape: BoxShape.circle),
                  child: Icon(icon, size: 18, color: status.mutedFg),
                ),
                const SizedBox(height: 12),
              ],
              Text(title, textAlign: TextAlign.center, style: text.body.weight(500)),
              if (body != null) ...[
                const SizedBox(height: 4),
                Text(body!, textAlign: TextAlign.center, style: text.meta),
              ],
              if (action != null) ...[const SizedBox(height: 16), action!],
            ],
          ),
        ),
      ),
    );
  }
}
