import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/lock/app_lock.dart';
import '../core/pb/pb_client.dart';
import '../features/auth/auth_controller.dart';
import '../ui/lisa_mark.dart';
import 'theme/theme.dart';
import 'theme/tokens.dart';
import 'theme/typography.dart';

/// Keeps the app shut while it is locked, and hides it in the app switcher.
/// Wrap the app in it: [child] stays mounted underneath, so unlocking returns
/// to exactly where the person was.
class LockGate extends ConsumerWidget {
  const LockGate({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lock = ref.watch(appLockProvider);
    final signedIn = ref.watch(authStateProvider) != null;
    final shut = lock.locked && signedIn;
    return Stack(
      fit: StackFit.expand,
      children: [
        // Nothing of the app is drawn, read out or tapped while it is locked.
        Visibility(visible: !shut, maintainState: true, child: child),
        if (shut) const LockScreen(),
        if (lock.covered) const PrivacyCover(),
      ],
    );
  }
}

/// Shown over everything while the app is not the active app, so the app
/// switcher's picture of CouncilGPT shows the brand mark and a blur instead of
/// a matter. Always on. (iOS and Android also blank their own snapshot natively;
/// this covers the frames Flutter draws itself.)
class PrivacyCover extends StatelessWidget {
  const PrivacyCover({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ExcludeSemantics(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 28, sigmaY: 28),
        child: ColoredBox(
          color: scheme.surface.withValues(alpha: 0.86),
          child: const Center(child: LisaMark(size: 72)),
        ),
      ),
    );
  }
}

/// The lock screen: the mark, one sentence and the way in.
class LockScreen extends ConsumerStatefulWidget {
  const LockScreen({super.key});

  @override
  ConsumerState<LockScreen> createState() => _LockScreenState();
}

class _LockScreenState extends ConsumerState<LockScreen> {
  @override
  void initState() {
    super.initState();
    // Ask straight away: the phone's prompt is the screen's whole purpose.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) ref.read(appLockProvider.notifier).unlock();
    });
  }

  @override
  Widget build(BuildContext context) {
    final lock = ref.watch(appLockProvider);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Material(
      color: Theme.of(context).colorScheme.surface,
      child: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 360),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const LisaMark(size: 64),
                  const SizedBox(height: 24),
                  Semantics(header: true, child: Text('CouncilGPT is locked', style: text.display, textAlign: TextAlign.center, textScaler: headlineScaler(context))),
                  const SizedBox(height: 8),
                  Text('Use your face, fingerprint or phone passcode to continue.', style: text.meta, textAlign: TextAlign.center),
                  if (lock.message != null) ...[
                    const SizedBox(height: 16),
                    Semantics(
                      liveRegion: true,
                      child: Text(lock.message!, style: text.meta.copyWith(color: status.blocked), textAlign: TextAlign.center),
                    ),
                  ],
                  const SizedBox(height: 32),
                  SizedBox(
                    width: double.infinity,
                    height: kMinTouchTarget + 6,
                    child: FilledButton(
                      onPressed: lock.checking ? null : () => ref.read(appLockProvider.notifier).unlock(),
                      child: const Text('Unlock'),
                    ),
                  ),
                  const SizedBox(height: 8),
                  // The way out when this phone can no longer check (the passcode was removed).
                  TextButton(
                    onPressed: ref.read(authControllerProvider.notifier).signOut,
                    child: const Text('Sign out'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
