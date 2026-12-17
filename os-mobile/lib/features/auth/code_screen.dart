import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import 'auth_controller.dart';
import 'auth_widgets.dart';

/// Seconds before a new emailed code may be asked for (the web's 30).
const resendAfter = Duration(seconds: 30);

/// The six digits that were emailed.
class CodeScreen extends ConsumerWidget {
  const CodeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final flow = ref.watch(authControllerProvider);
    final controller = ref.read(authControllerProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final ink = Theme.of(context).colorScheme.onSurface;
    return AuthFrame(
      onBack: controller.useDifferentEmail,
      children: [
        const AuthHeadline('Check your email'),
        AuthLead(Text.rich(
          TextSpan(
            children: [
              const TextSpan(text: 'We sent a 6-digit code to '),
              TextSpan(text: flow.email, style: TextStyle(color: ink).copyWith(fontWeight: FontWeight.w600)),
              const TextSpan(text: '. It expires in 10 minutes.'),
            ],
          ),
          style: text.body.copyWith(color: status.mutedFg),
        )),
        const SizedBox(height: 28),
        CodeEntry(
          label: 'Code',
          buttonLabel: 'Sign in',
          busy: flow.busy,
          error: flow.error,
          resetSignal: flow.attempts,
          onSubmit: controller.verifyEmailCode,
        ),
        const SizedBox(height: 8),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            AuthLink('Use a different email', onPressed: flow.busy ? null : controller.useDifferentEmail),
            ResendButton(
              sentAt: flow.otpSentAt,
              now: ref.watch(authClockProvider),
              enabled: !flow.busy,
              onResend: () => controller.sendCode(flow.email),
            ),
          ],
        ),
        AuthLink(
          'Sign in with password instead',
          onPressed: flow.busy
              ? null
              : () {
                  controller.startOver();
                  controller.setMode(SignInMode.password);
                },
        ),
      ],
    );
  }
}

/// "Send a new code in 24s", then "Send a new code".
class ResendButton extends StatefulWidget {
  const ResendButton({super.key, required this.sentAt, required this.enabled, required this.onResend, this.now = DateTime.now});

  final DateTime? sentAt;
  final bool enabled;
  final VoidCallback onResend;

  /// The clock; replaced in tests.
  final DateTime Function() now;

  @override
  State<ResendButton> createState() => _ResendButtonState();
}

class _ResendButtonState extends State<ResendButton> {
  Timer? _tick;

  int get _wait {
    final sent = widget.sentAt;
    if (sent == null) return 0;
    final left = resendAfter - widget.now().difference(sent);
    return left.isNegative ? 0 : (left.inMilliseconds / 1000).ceil();
  }

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void didUpdateWidget(ResendButton old) {
    super.didUpdateWidget(old);
    // A new code was sent: count down again.
    if (old.sentAt != widget.sentAt) _start();
  }

  /// Ticks once a second while there is something to count; stops at zero.
  void _start() {
    _tick?.cancel();
    _tick = null;
    if (_wait == 0) return;
    _tick = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) return t.cancel();
      setState(() {});
      if (_wait == 0) t.cancel();
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final wait = _wait;
    return AuthLink(
      wait > 0 ? 'Send a new code in ${wait}s' : 'Send a new code',
      onPressed: widget.enabled && wait == 0 ? widget.onResend : null,
    );
  }
}
