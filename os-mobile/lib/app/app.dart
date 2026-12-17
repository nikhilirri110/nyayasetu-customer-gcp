import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/terms.dart';

import '../core/ui/adaptive/native_ui.dart';
import '../features/capture/share_inbox.dart';
import '../features/voice/voice_pill.dart';
import 'invite_prompt.dart';
import 'lock_gate.dart';
import 'push_host.dart';
import 'router.dart';
import 'theme/theme.dart';

/// Root widget. Follows the phone's light or dark setting.
class CouncilGptApp extends ConsumerWidget {
  const CouncilGptApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: 'CouncilGPT',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: ThemeMode.system,
      routerConfig: ref.watch(routerProvider),
      // Outermost: the tap
      // tracker (native iOS menus grow from where the finger went down when
      // their trigger has no rect of its own); the site's words (Case on the
      // India site, Matter elsewhere). Then, over every screen: the app lock,
      // the app-switcher cover, the prompt for an invitation link that arrives
      // while someone is signed in, push notices (the question that turns them
      // on, the in-app banner, taps), the "Send to a matter" sheet for files
      // shared into the app, and Lisa voice's pill, which keeps a conversation
      // in sight across every screen.
      builder: (context, app) => TapTracker(
        child: TermsHost(
          child: LockGate(child: InvitePromptHost(child: PushHost(child: ShareInboxHost(child: VoicePillHost(child: app!))))),
        ),
      ),
    );
  }
}
