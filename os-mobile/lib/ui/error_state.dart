import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';

/// Shown in place of content that could not load. Says what happened in plain
/// words and, when there is something to retry, offers "Try again".
class ErrorState extends StatelessWidget {
  const ErrorState({
    super.key,
    this.title = 'Something went wrong',
    this.message,
    this.icon = Icons.error_outline,
    this.onRetry,
    this.retryLabel = 'Try again',
  });

  /// The server said 403. Shown in place; the person stays signed in.
  const ErrorState.noAccess({super.key, this.message, this.onRetry})
    : title = "You don't have access to this",
      icon = Icons.lock_outline,
      retryLabel = 'Try again';

  /// The matter or item no longer exists.
  const ErrorState.removed({super.key, this.message, this.onRetry})
    : title = 'This was removed',
      icon = Icons.inventory_2_outlined,
      retryLabel = 'Try again';

  final String title;
  final String? message;
  final IconData icon;
  final VoidCallback? onRetry;
  final String retryLabel;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 48),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 360),
          child: Semantics(
            liveRegion: true,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: status.blockedSoft, shape: BoxShape.circle),
                  child: Icon(icon, size: 18, color: status.blocked),
                ),
                const SizedBox(height: 12),
                Text(title, textAlign: TextAlign.center, style: text.body.weight(500)),
                if (message != null) ...[
                  const SizedBox(height: 4),
                  Text(message!, textAlign: TextAlign.center, style: text.meta),
                ],
                if (onRetry != null) ...[
                  const SizedBox(height: 16),
                  OutlinedButton(onPressed: onRetry, child: Text(retryLabel)),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
