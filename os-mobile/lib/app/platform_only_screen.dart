import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/site.dart';
import '../features/auth/auth_controller.dart';
import '../ui/empty_state.dart';
import '../ui/toast.dart';
import 'theme/theme.dart';

/// Opens an address in the phone's browser. True when something took it.
/// Replaced in tests.
final webLauncherProvider = Provider<Future<bool> Function(Uri)>(
  (ref) => (uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } on PlatformException {
      return false;
    }
  },
);

/// Signed in with no firm: the platform owner. Their tools are on the web, so
/// the phone says so and offers the way there, and the way out.
class PlatformOnlyScreen extends ConsumerWidget {
  const PlatformOnlyScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: EmptyState(
                icon: Icons.language_rounded,
                title: 'Platform administration is on the web.',
                body: 'Firms and plans are managed in a browser. Nothing here needs your phone.',
                action: SizedBox(
                  height: kMinTouchTarget + 6,
                  child: FilledButton(
                    onPressed: () async {
                      final url = Uri.parse('${ref.read(siteProvider).baseUrl}/platform');
                      final opened = await ref.read(webLauncherProvider)(url);
                      if (!opened && context.mounted) {
                        AppToast.show(context, 'Could not open the web browser.', tone: ToastTone.error);
                      }
                    },
                    child: const Text('Open on the web'),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
              child: SizedBox(
                width: double.infinity,
                height: kMinTouchTarget + 6,
                child: OutlinedButton(
                  onPressed: ref.read(authControllerProvider.notifier).signOut,
                  child: const Text('Sign out'),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
