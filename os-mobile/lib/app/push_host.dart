import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/links/deep_links.dart';
import '../core/pb/pb_client.dart';
import '../core/push/push_service.dart';
import '../features/auth/auth_controller.dart';
import '../ui/motion.dart';
import '../ui/sheet.dart';
import 'router.dart';
import 'routes.dart';
import 'theme/theme.dart';
import 'theme/typography.dart';

/// What the push service asks of the screen: the one-line sheet that asks to
/// turn notifications on, the banner for a notice that arrives while the app
/// is open, and opening the place a tapped notice points at. Wrap the app in it.
class PushHost extends ConsumerStatefulWidget {
  const PushHost({super.key, required this.child});

  final Widget child;

  /// How long a banner stays up on its own.
  static const bannerFor = Duration(seconds: 6);

  @override
  ConsumerState<PushHost> createState() => _PushHostState();
}

class _PushHostState extends ConsumerState<PushHost> {
  var _asking = false;
  Timer? _hide;
  late final Listenable _routes;

  @override
  void initState() {
    super.initState();
    // The question waits for the sign-in area to give way to the app.
    _routes = ref.read(routerProvider).routerDelegate..addListener(_maybeAsk);
    // A notice tapped before this was on screen (the one that launched the app).
    WidgetsBinding.instance.addPostFrameCallback((_) => _openPending());
  }

  @override
  void dispose() {
    _routes.removeListener(_maybeAsk);
    _hide?.cancel();
    super.dispose();
  }

  bool get _signedIn => ref.read(authStateProvider) != null;

  /// On a screen of the app itself: signed in, and past the sign-in area
  /// (recovery codes included).
  bool get _inApp {
    if (!_signedIn || ref.read(authControllerProvider).stage == AuthStage.recoveryCodes) return false;
    final path = ref.read(routerProvider).routerDelegate.currentConfiguration.uri.path;
    return path != AppRoutes.signIn && path != AppRoutes.platformOnly;
  }

  void _openPending() {
    final location = ref.read(pushOpenProvider);
    if (!mounted || location == null) return;
    ref.read(pushOpenProvider.notifier).set(null);
    DeepLinks.open(ref.read(routerProvider), location, signedIn: _signedIn);
  }

  void _maybeAsk() {
    if (_asking || !ref.read(pushOfferProvider)) return;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final context = rootNavigatorKey.currentContext;
      if (!mounted || _asking || context == null || !ref.read(pushOfferProvider) || !_inApp) return;
      _asking = true;
      final yes = await AppSheet.show<bool>(context, useRootNavigator: true, child: const _AskSheet());
      _asking = false;
      if (!mounted) return;
      final push = ref.read(pushServiceProvider);
      if (yes == true) {
        unawaited(push.accept());
      } else {
        push.decline();
      }
    });
  }

  void _bannerChanged(PushMessage? m) {
    _hide?.cancel();
    if (m != null) {
      _hide = Timer(PushHost.bannerFor, () {
        if (mounted && identical(ref.read(pushBannerProvider), m)) ref.read(pushBannerProvider.notifier).set(null);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(pushOpenProvider, (_, next) {
      if (next != null) _openPending();
    });
    ref.listen(pushOfferProvider, (_, _) => _maybeAsk());
    // The offer may come while the sign-in area (or the recovery codes) is up.
    ref.listen(authControllerProvider.select((f) => f.stage), (_, _) => _maybeAsk());
    ref.listen(pushBannerProvider, (_, next) => _bannerChanged(next));
    final banner = ref.watch(pushBannerProvider);
    return Stack(
      children: [
        widget.child,
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          child: AnimatedSwitcher(
            duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 240),
            transitionBuilder: (child, animation) => SlideTransition(
              position: Tween(begin: const Offset(0, -1), end: Offset.zero).animate(animation),
              child: child,
            ),
            child: banner == null
                ? const SizedBox.shrink()
                : _Banner(
                    key: ObjectKey(banner),
                    message: banner,
                    onOpen: () => ref.read(pushServiceProvider).open(banner),
                    onClose: () => ref.read(pushBannerProvider.notifier).set(null),
                  ),
          ),
        ),
      ],
    );
  }
}

/// The body every notice carries when the firm keeps matter references off
/// lock screens (`GENERIC_BODY` in `engine/src/workflow/push.ts`). Inside the
/// app it says nothing, so the banner leaves it out.
const _genericBody = 'Open CouncilGPT to see it';

class _Banner extends StatelessWidget {
  const _Banner({super.key, required this.message, required this.onOpen, required this.onClose});

  final PushMessage message;
  final VoidCallback onOpen;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final text = AppText.of(context);
    final title = (message.title ?? '').trim().isEmpty ? 'New notice' : message.title!.trim();
    final body = (message.body ?? '').trim();
    final detail = body.isEmpty || body == _genericBody ? null : body;
    return SafeArea(
      bottom: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Semantics(
          liveRegion: true,
          container: true,
          child: Material(
            color: scheme.surfaceContainerHighest,
            elevation: 6,
            shadowColor: Colors.black26,
            borderRadius: BorderRadius.circular(14),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: onOpen,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: kMinTouchTarget + 12),
                child: Row(
                  children: [
                    const SizedBox(width: 14),
                    ExcludeSemantics(child: Icon(Icons.notifications_none_rounded, size: 20, color: scheme.primary)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(title, style: text.body.weight(600), maxLines: 2, overflow: TextOverflow.ellipsis),
                            if (detail != null) Text(detail, style: text.meta, maxLines: 1, overflow: TextOverflow.ellipsis),
                            Text('Tap to open', style: text.meta),
                          ],
                        ),
                      ),
                    ),
                    // No tooltip: the banner sits above the navigator, where
                    // there is no overlay for one.
                    Semantics(
                      button: true,
                      label: 'Dismiss',
                      excludeSemantics: true,
                      child: IconButton(
                        key: const ValueKey('push-banner-dismiss'),
                        onPressed: onClose,
                        icon: const Icon(Icons.close_rounded, size: 20),
                      ),
                    ),
                    const SizedBox(width: 4),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AskSheet extends StatelessWidget {
  const _AskSheet();

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text('Turn on notifications?', style: text.title)),
        const SizedBox(height: 8),
        Text('CouncilGPT can tell you when an approval, a reply from Lisa or a deadline needs you.', style: text.meta),
        const SizedBox(height: 24),
        SizedBox(
          height: kMinTouchTarget + 6,
          child: FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('Turn on notifications')),
        ),
        const SizedBox(height: 8),
        TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Not now')),
      ],
    );
  }
}
