import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';
import 'motion.dart';

/// A thin strip shown over cached data when the phone has no connection.
/// Collapses to nothing when [visible] is false.
class OfflineBanner extends StatelessWidget {
  const OfflineBanner({
    super.key,
    required this.visible,
    this.message = "You're offline. Showing what was saved on this phone.",
  });

  final bool visible;
  final String message;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    return AnimatedSize(
      duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 180),
      alignment: Alignment.topCenter,
      child: visible
          ? Semantics(
              liveRegion: true,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                decoration: BoxDecoration(
                  color: status.judgmentSoft,
                  border: Border(bottom: BorderSide(color: status.border)),
                ),
                child: Row(
                  children: [
                    ExcludeSemantics(
                      child: Icon(Icons.wifi_off_rounded, size: 16, color: status.judgment),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(message, style: text.meta.copyWith(color: status.judgment)),
                    ),
                  ],
                ),
              ),
            )
          : const SizedBox(width: double.infinity),
    );
  }
}
