import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/skeleton.dart';
import '../../ui/toast.dart';
import '../../app/theme/spacing.dart';
import 'auth_controller.dart';
import 'auth_widgets.dart';

/// Opens an `otpauth://` link in whatever app handles it (an authenticator, or
/// the Passwords app on iOS). True when something took it. Replaced in tests.
final otpauthLauncherProvider = Provider<Future<bool> Function(Uri)>(
  (ref) => (uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } on PlatformException {
      return false;
    }
  },
);

/// "ABCD EFGH IJKL ..." for reading a key aloud or typing it.
String groupKey(String secret) => [
  for (var i = 0; i < secret.length; i += 4) secret.substring(i, i + 4 > secret.length ? secret.length : i + 4),
].join(' ');

/// First-time authenticator setup, which the firm requires. The key is shown
/// as text and as an `otpauth://` link: on the same phone there is no QR code
/// to scan, so one tap opens the authenticator app with the account filled in.
class AuthenticatorSetupScreen extends ConsumerWidget {
  const AuthenticatorSetupScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final flow = ref.watch(authControllerProvider);
    final controller = ref.read(authControllerProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final secret = flow.setupSecret;
    final uri = flow.setupUri;

    return AuthFrame(
      onBack: controller.startOver,
      children: [
        const AuthHeadline('Set up two-step sign-in'),
        AuthLead(Text(
          'Your firm asks for a code from your phone each time you sign in. This takes a minute.',
          style: text.body.copyWith(color: status.mutedFg),
        )),
        const SizedBox(height: 24),
        if (secret == null || uri == null) ...[
          if (flow.error == null) ...[
            const Skeleton(height: 50, radius: 8),
            const SizedBox(height: Space.stack),
            const Skeleton(height: 76, radius: 8),
          ] else ...[
            AuthError(flow.error),
            const SizedBox(height: 16),
            AuthButton(label: 'Try again', busy: flow.busy, onPressed: controller.beginSetup),
          ],
        ] else ...[
          _Step(
            number: 1,
            title: 'Open your authenticator app',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Google Authenticator, Microsoft Authenticator or 1Password all work.', style: text.meta),
                const SizedBox(height: Space.x3),
                SizedBox(
                  height: kAuthButtonHeight,
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final opened = await ref.read(otpauthLauncherProvider)(Uri.parse(uri));
                      if (!opened && context.mounted) {
                        AppToast.show(
                          context,
                          'No authenticator app found on this phone. Copy the key and add it by hand.',
                          tone: ToastTone.error,
                        );
                      }
                    },
                    icon: const Icon(Icons.open_in_new_rounded, size: 18),
                    label: const Text('Open in authenticator app'),
                  ),
                ),
              ],
            ),
          ),
          _Step(
            number: 2,
            title: 'Or type this key into it',
            child: _KeyCard(secret: secret),
          ),
          _Step(
            number: 3,
            title: 'Enter the 6-digit code it shows',
            last: true,
            child: CodeEntry(
              label: 'Code from the app',
              buttonLabel: 'Turn on two-step sign-in',
              busy: flow.busy,
              error: flow.error,
              resetSignal: flow.attempts,
              autofocus: false,
              onSubmit: controller.confirmSetup,
            ),
          ),
        ],
        const SizedBox(height: 4),
        AuthLink('Use a different account', onPressed: flow.busy ? null : controller.startOver),
      ],
    );
  }
}

class _Step extends StatelessWidget {
  const _Step({required this.number, required this.title, required this.child, this.last = false});

  final int number;
  final String title;
  final Widget child;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 22),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ExcludeSemantics(
            child: Container(
              width: 24,
              height: 24,
              margin: const EdgeInsets.only(right: 12, top: 1),
              alignment: Alignment.center,
              decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: status.border)),
              child: Text('$number', style: text.meta.copyWith(fontSize: 12, color: scheme.onSurface).weight(600)),
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Semantics(header: true, label: 'Step $number. $title', excludeSemantics: true, child: Text(title, style: text.body.weight(500))),
                const SizedBox(height: 8),
                child,
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _KeyCard extends StatelessWidget {
  const _KeyCard({required this.secret});

  final String secret;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 6, 6, 6),
      decoration: BoxDecoration(
        color: status.paper,
        border: Border.all(color: status.border),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        children: [
          Expanded(
            child: Semantics(
              label: 'Setup key, ${secret.split('').join(' ')}',
              excludeSemantics: true,
              child: SelectableText(groupKey(secret), style: text.mono.copyWith(fontSize: 14, height: 1.5)),
            ),
          ),
          TextButton.icon(
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: secret));
              if (context.mounted) AppToast.show(context, 'Key copied', tone: ToastTone.success);
            },
            icon: const Icon(Icons.copy_rounded, size: 16),
            label: const Text('Copy'),
          ),
        ],
      ),
    );
  }
}
