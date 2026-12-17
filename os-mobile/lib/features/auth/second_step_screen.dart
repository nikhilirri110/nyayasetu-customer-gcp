import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import 'auth_controller.dart';
import 'auth_widgets.dart';

/// The authenticator app's code, or a recovery code when the phone is lost.
class SecondStepScreen extends ConsumerStatefulWidget {
  const SecondStepScreen({super.key});

  @override
  ConsumerState<SecondStepScreen> createState() => _SecondStepScreenState();
}

class _SecondStepScreenState extends ConsumerState<SecondStepScreen> {
  final _recovery = TextEditingController();
  var _useRecovery = false;

  @override
  void dispose() {
    _recovery.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final flow = ref.watch(authControllerProvider);
    final controller = ref.read(authControllerProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return AuthFrame(
      onBack: controller.startOver,
      children: [
        const AuthHeadline('Two-step sign-in'),
        AuthLead(Text(
          _useRecovery
              ? 'Enter one of the recovery codes you saved. Each works once.'
              : 'Enter the 6-digit code from your authenticator app.',
          style: text.body.copyWith(color: status.mutedFg),
        )),
        const SizedBox(height: 28),
        if (!_useRecovery)
          CodeEntry(
            label: 'Authenticator code',
            buttonLabel: 'Continue',
            busy: flow.busy,
            error: flow.error,
            resetSignal: flow.attempts,
            onSubmit: (code) => controller.submitSecondStep(code: code),
          )
        else
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AuthField(
                label: 'Recovery code',
                controller: _recovery,
                hint: 'abcde-fghij',
                mono: true,
                autofocus: true,
                readOnly: flow.busy,
                textInputAction: TextInputAction.go,
                onChanged: (_) => setState(() {}),
                onSubmitted: (v) => controller.submitSecondStep(recovery: v),
              ),
              AuthError(flow.error),
              const SizedBox(height: 20),
              AuthButton(
                label: 'Continue',
                busy: flow.busy,
                onPressed: _recovery.text.trim().length < 10 ? null : () => controller.submitSecondStep(recovery: _recovery.text),
              ),
            ],
          ),
        const SizedBox(height: 8),
        AuthLink(
          _useRecovery ? 'Use the authenticator app' : 'Lost your phone? Use a recovery code',
          onPressed: flow.busy ? null : () => setState(() => _useRecovery = !_useRecovery),
        ),
        AuthLink('Use a different account', onPressed: flow.busy ? null : controller.startOver),
      ],
    );
  }
}
