import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../ui/motion.dart';
import 'authenticator_setup_screen.dart';
import 'auth_controller.dart';
import 'code_screen.dart';
import 'invite_screen.dart';
import 'recovery_codes_screen.dart';
import 'second_step_screen.dart';
import 'sign_in_screen.dart';

/// Everything shown while nobody is signed in, one screen per [AuthStage].
/// The router (M7) puts this at the signed-out location; an invitation link
/// calls `AuthController.openInviteLink` and shows this screen.
class AuthFlowScreen extends ConsumerWidget {
  const AuthFlowScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final stage = ref.watch(authControllerProvider.select((f) => f.stage));
    final controller = ref.read(authControllerProvider.notifier);
    final screen = switch (stage) {
      AuthStage.start => const SignInScreen(key: ValueKey(AuthStage.start)),
      AuthStage.emailCode => const CodeScreen(key: ValueKey(AuthStage.emailCode)),
      AuthStage.secondStep => const SecondStepScreen(key: ValueKey(AuthStage.secondStep)),
      AuthStage.setup => const AuthenticatorSetupScreen(key: ValueKey(AuthStage.setup)),
      AuthStage.recoveryCodes => const RecoveryCodesScreen(key: ValueKey(AuthStage.recoveryCodes)),
      AuthStage.invite => const InviteScreen(key: ValueKey(AuthStage.invite)),
    };
    // Back (Android) steps back through the flow; it never leaves the app from
    // the middle of a sign-in, and cannot skip past the recovery codes.
    return PopScope(
      canPop: stage == AuthStage.start,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) controller.startOver();
      },
      child: AnimatedSwitcher(
        duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 180),
        child: screen,
      ),
    );
  }
}
