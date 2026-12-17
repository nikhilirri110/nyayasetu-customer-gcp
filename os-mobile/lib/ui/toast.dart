import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import '../app/theme/typography.dart';

enum ToastTone { info, success, error }

/// A short message at the bottom of the screen that goes away on its own.
/// Replaces any toast already showing. Needs a [Scaffold] or [ScaffoldMessenger]
/// above [context] (a `MaterialApp` provides one).
abstract final class AppToast {
  /// The snackbar is drawn in the inverse of the page (dark in the light theme,
  /// light in the dark theme), so the error red comes from the opposite theme's
  /// `blocked` token to keep at least 3:1 contrast against it.
  static Color _errorOnInverse(Brightness page) =>
      page == Brightness.light ? Tokens.darkStatus.blocked : Tokens.lightStatus.blocked;

  static ScaffoldFeatureController<SnackBar, SnackBarClosedReason> show(
    BuildContext context,
    String message, {
    ToastTone tone = ToastTone.info,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    final messenger = ScaffoldMessenger.of(context);
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    final (icon, color) = switch (tone) {
      ToastTone.info => (null, scheme.surface),
      ToastTone.success => (Icons.check_circle_outline, scheme.surface),
      ToastTone.error => (Icons.error_outline, _errorOnInverse(scheme.brightness)),
    };
    messenger.hideCurrentSnackBar();
    return messenger.showSnackBar(
      SnackBar(
        duration: const Duration(seconds: 4),
        content: Row(
          children: [
            if (icon != null) ...[
              ExcludeSemantics(child: Icon(icon, size: 18, color: color)),
              const SizedBox(width: 10),
            ],
            Expanded(
              child: Text(message, style: text.body.copyWith(color: scheme.surface)),
            ),
          ],
        ),
        action: actionLabel == null
            ? null
            : SnackBarAction(label: actionLabel, onPressed: onAction ?? () {}),
      ),
    );
  }
}
