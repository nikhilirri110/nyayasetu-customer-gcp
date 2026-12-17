import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import 'auth_controller.dart';
import 'auth_widgets.dart';
import 'invite_screen.dart';
import 'site_picker.dart';

/// The first screen: email, then either an emailed code or a password.
class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  late final _email = TextEditingController(text: ref.read(authControllerProvider).email);
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  var _showPassword = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  AuthController get _flow => ref.read(authControllerProvider.notifier);

  void _submit() {
    final mode = ref.read(authControllerProvider).mode;
    if (mode == SignInMode.password) {
      _flow.signInWithPassword(_email.text, _password.text);
    } else {
      _flow.sendCode(_email.text);
    }
  }

  @override
  Widget build(BuildContext context) {
    final flow = ref.watch(authControllerProvider);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final byPassword = flow.mode == SignInMode.password;

    return AuthFrame(
      footer: Column(
        children: [
          AuthLink('Have an invitation link?', onPressed: () => showInviteLinkSheet(context)),
          const SizedBox(height: 4),
          Text(
            'Private deployment. Each firm’s data is kept apart.',
            textAlign: TextAlign.center,
            style: text.meta.copyWith(fontSize: 12, color: status.mutedFg),
          ),
        ],
      ),
      children: [
        const AuthHeadline('Give Lisa the objective.', tail: 'Keep the judgment.', large: true),
        AuthLead(Text(
          byPassword ? 'Sign in with your firm email and password.' : 'We’ll email you a code to sign in.',
          style: text.body.copyWith(color: status.mutedFg),
        )),
        const SizedBox(height: 28),
        // Leaving the group (a right password moves on) lets the phone offer to save the password.
        AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AuthField(
                label: 'Email',
                controller: _email,
                hint: 'name@firm.com',
                keyboardType: TextInputType.emailAddress,
                textInputAction: byPassword ? TextInputAction.next : TextInputAction.go,
                autofillHints: byPassword ? const [AutofillHints.username, AutofillHints.email] : const [AutofillHints.email],
                onSubmitted: (_) => byPassword ? _passwordFocus.requestFocus() : _submit(),
                readOnly: flow.busy,
              ),
              const RegionLine(),
              if (byPassword) ...[
                const SizedBox(height: 8),
                AuthField(
                  label: 'Password',
                  controller: _password,
                  focusNode: _passwordFocus,
                  obscureText: !_showPassword,
                  textInputAction: TextInputAction.go,
                  autofillHints: const [AutofillHints.password],
                  onSubmitted: (_) => _submit(),
                  readOnly: flow.busy,
                  suffix: IconButton(
                    tooltip: _showPassword ? 'Hide password' : 'Show password',
                    icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20),
                    onPressed: () => setState(() => _showPassword = !_showPassword),
                  ),
                ),
              ],
              AuthError(flow.error),
              const SizedBox(height: 20),
              AuthButton(
                label: byPassword ? 'Sign in' : 'Email me a code',
                busy: flow.busy,
                onPressed: _submit,
              ),
            ],
          ),
        ),
        const SizedBox(height: 4),
        AuthLink(
          byPassword ? 'Email me a code instead' : 'Sign in with password instead',
          onPressed: flow.busy ? null : () => _flow.setMode(byPassword ? SignInMode.emailCode : SignInMode.password),
        ),
      ],
    );
  }
}
