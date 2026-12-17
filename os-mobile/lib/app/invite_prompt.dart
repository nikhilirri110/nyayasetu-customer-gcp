import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/pb/pb_client.dart';
import '../features/auth/auth_controller.dart';
import '../ui/sheet.dart';
import 'router.dart';
import 'theme/theme.dart';
import 'theme/typography.dart';

/// Asks a signed-in person to sign out when an invitation link arrives, since
/// an invitation is for someone else's account (or a fresh one) and must never
/// replace the session in use. Wrap the app in it.
class InvitePromptHost extends ConsumerStatefulWidget {
  const InvitePromptHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<InvitePromptHost> createState() => _InvitePromptHostState();
}

class _InvitePromptHostState extends ConsumerState<InvitePromptHost> {
  var _showing = false;

  /// Only when signed in and not on the recovery codes: while those are up the
  /// link just waits, and this runs again when they are done.
  bool get _ready =>
      ref.read(authStateProvider) != null && ref.read(authControllerProvider).stage != AuthStage.recoveryCodes;

  void _maybeShow() {
    if (_showing || ref.read(pendingInviteProvider) == null) return;
    // Wait for the app to be on screen (the navigator exists only after the first frame).
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final context = rootNavigatorKey.currentContext;
      if (!mounted || _showing || context == null || !_ready || ref.read(pendingInviteProvider) == null) return;
      _showing = true;
      final signOut = await AppSheet.show<bool>(context, useRootNavigator: true, child: const _InviteSheet());
      _showing = false;
      if (!mounted) return;
      final auth = ref.read(authControllerProvider.notifier);
      if (signOut == true) {
        auth.signOut();
      } else {
        auth.clearPendingInvite();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(pendingInviteProvider, (_, _) => _maybeShow());
    ref.listen(authControllerProvider.select((f) => f.stage == AuthStage.recoveryCodes), (_, _) => _maybeShow());
    ref.listen(authStateProvider, (_, _) => _maybeShow());
    return widget.child;
  }
}

class _InviteSheet extends StatelessWidget {
  const _InviteSheet();

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text('Sign out to accept this invitation', style: text.title)),
        const SizedBox(height: 8),
        Text(
          'An invitation sets up a different account. You are signed in now, so nothing has changed. Sign out to open it.',
          style: text.meta,
        ),
        const SizedBox(height: 24),
        SizedBox(
          height: kMinTouchTarget + 6,
          child: FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('Sign out')),
        ),
        const SizedBox(height: 8),
        TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Not now')),
      ],
    );
  }
}
