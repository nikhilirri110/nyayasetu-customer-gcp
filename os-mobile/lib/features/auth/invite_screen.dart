import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/sheet.dart';
import '../../ui/skeleton.dart';
import '../../app/theme/spacing.dart';
import 'auth_controller.dart';
import 'auth_widgets.dart';

/// Accepting an invitation (create the account) or using a reset link (choose a
/// new password). Reached from a universal link `/m/invite/:code`, or from
/// "Have an invitation link?" on the sign-in screen.
class InviteScreen extends ConsumerStatefulWidget {
  const InviteScreen({super.key});

  @override
  ConsumerState<InviteScreen> createState() => _InviteScreenState();
}

class _InviteScreenState extends ConsumerState<InviteScreen> {
  final _name = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  final _passwordFocus = FocusNode();
  final _confirmFocus = FocusNode();
  final _email = TextEditingController();
  var _filledFrom = '';

  @override
  void dispose() {
    for (final c in [_name, _password, _confirm, _email]) {
      c.dispose();
    }
    _passwordFocus.dispose();
    _confirmFocus.dispose();
    super.dispose();
  }

  void _submit() => ref.read(authControllerProvider.notifier).redeemInvite(
        name: _name.text,
        password: _password.text,
        confirm: _confirm.text,
      );

  @override
  Widget build(BuildContext context) {
    final flow = ref.watch(authControllerProvider);
    final controller = ref.read(authControllerProvider.notifier);
    final info = flow.invite;
    final text = AppText.of(context);
    final status = StatusColors.of(context);

    if (flow.inviteLoad == InviteLoad.loading) {
      return const AuthFrame(
        children: [
          Skeleton(width: 220, height: 30),
          SizedBox(height: Space.stack),
          Skeleton(width: 260),
          SizedBox(height: 32),
          Skeleton(height: 50, radius: 8),
          SizedBox(height: 16),
          Skeleton(height: 50, radius: 8),
          SizedBox(height: 16),
          Skeleton(height: 50, radius: 8),
        ],
      );
    }

    if (flow.inviteLoad == InviteLoad.failed) {
      return AuthFrame(
        onBack: controller.startOver,
        children: [
          const AuthHeadline('Could not open the link'),
          AuthLead(Text(
            flow.error ?? 'Something went wrong. Try again.',
            style: text.body.copyWith(color: status.mutedFg),
          )),
          const SizedBox(height: 28),
          AuthButton(label: 'Try again', onPressed: controller.retryInvite),
          const SizedBox(height: 4),
          AuthLink('Go to sign in', onPressed: controller.startOver),
        ],
      );
    }

    if (flow.inviteLoad == InviteLoad.invalid || info == null) {
      return AuthFrame(
        onBack: controller.startOver,
        children: [
          const AuthHeadline('Link expired'),
          AuthLead(Text(
            'This link was already used or has expired. Ask your firm admin for a new one.',
            style: text.body.copyWith(color: status.mutedFg),
          )),
          const SizedBox(height: 28),
          AuthButton(label: 'Go to sign in', onPressed: controller.startOver),
        ],
      );
    }

    // Fill the form from the link once.
    if (_filledFrom != flow.inviteCode) {
      _filledFrom = flow.inviteCode ?? '';
      _email.text = info.email;
      _name.text = info.name;
    }
    final invite = info.kind == InviteKind.invite;
    return AuthFrame(
      onBack: controller.startOver,
      children: [
        AuthHeadline(invite ? 'Join ${info.firm}' : 'Set a new password'),
        AuthLead(Text(
          invite ? (info.roleLine.isEmpty ? 'You are invited.' : 'You are invited as ${info.roleLine}.') : info.firm,
          style: text.body.copyWith(color: status.mutedFg),
        )),
        const SizedBox(height: 28),
        AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AuthField(label: 'Email', controller: _email, readOnly: true),
              const SizedBox(height: 16),
              AuthField(
                label: 'Full name',
                controller: _name,
                autofillHints: const [AutofillHints.name],
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                readOnly: flow.busy,
                onSubmitted: (_) => _passwordFocus.requestFocus(),
              ),
              const SizedBox(height: 16),
              AuthField(
                label: 'Password',
                controller: _password,
                focusNode: _passwordFocus,
                obscureText: true,
                autofillHints: const [AutofillHints.newPassword],
                textInputAction: TextInputAction.next,
                readOnly: flow.busy,
                helper: 'At least 10 characters',
                onSubmitted: (_) => _confirmFocus.requestFocus(),
              ),
              const SizedBox(height: 16),
              AuthField(
                label: 'Confirm password',
                controller: _confirm,
                focusNode: _confirmFocus,
                obscureText: true,
                autofillHints: const [AutofillHints.newPassword],
                textInputAction: TextInputAction.go,
                readOnly: flow.busy,
                onSubmitted: (_) => _submit(),
              ),
              AuthError(flow.error),
              const SizedBox(height: 20),
              AuthButton(label: invite ? 'Create account' : 'Save password', busy: flow.busy, onPressed: _submit),
            ],
          ),
        ),
      ],
    );
  }
}

/// "Paste your invitation link": for someone who opened the email on a computer
/// or whose phone did not hand the link to the app.
Future<void> showInviteLinkSheet(BuildContext context) =>
    AppSheet.show<void>(context, title: 'Open your invitation', child: const _InviteLinkSheet());

class _InviteLinkSheet extends ConsumerStatefulWidget {
  const _InviteLinkSheet();

  @override
  ConsumerState<_InviteLinkSheet> createState() => _InviteLinkSheetState();
}

class _InviteLinkSheetState extends ConsumerState<_InviteLinkSheet> {
  final _link = TextEditingController();

  @override
  void dispose() {
    _link.dispose();
    super.dispose();
  }

  Future<void> _paste() async {
    final data = await Clipboard.getData(Clipboard.kTextPlain);
    final pasted = data?.text?.trim();
    if (pasted != null && pasted.isNotEmpty) setState(() => _link.text = pasted);
  }

  void _open() {
    final raw = _link.text;
    Navigator.of(context).pop();
    ref.read(authControllerProvider.notifier).openInviteLink(raw);
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Paste the link from your invitation or password reset email.', style: text.meta),
        const SizedBox(height: 16),
        AuthField(
          label: 'Invitation link',
          controller: _link,
          hint: 'https://app.us.councilgpt.com/invite/...',
          keyboardType: TextInputType.url,
          textInputAction: TextInputAction.go,
          autofocus: true,
          onChanged: (_) => setState(() {}),
          onSubmitted: (_) => _link.text.trim().isEmpty ? null : _open(),
          suffix: IconButton(tooltip: 'Paste', icon: const Icon(Icons.content_paste_rounded, size: 20), onPressed: _paste),
        ),
        const SizedBox(height: 16),
        AuthButton(label: 'Continue', onPressed: _link.text.trim().isEmpty ? null : _open),
      ],
    );
  }
}
