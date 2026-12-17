import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/router.dart';
import '../../app/routes.dart';
import '../../app/tab_bar.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/lisa_mark.dart';
import '../../ui/tone.dart' show onSolid;
import 'voice_controller.dart';
import 'voice_screen.dart';
import 'voice_session.dart';

/// The pages where the tab bar shows (the shell's own pages): the pill floats
/// just above it. Everywhere else it is a slim bar under the status bar that
/// moves the page down, so it never covers a page's own buttons.
const _barPages = {AppRoutes.today, AppRoutes.matters, AppRoutes.approvals, AppRoutes.inbox, AppRoutes.calendar, AppRoutes.work};

/// True while the Ask Lisa sheet is starting a conversation: the sheet says
/// "Connecting" itself, so the pill waits until Lisa is really there.
final voicePillHeldProvider = NotifierProvider<VoicePillHeld, bool>(VoicePillHeld.new);

class VoicePillHeld extends Notifier<bool> {
  @override
  bool build() => false;

  void set(bool held) => state = held;
}

/// Height of the bar shown on pages without the tab bar.
const double voiceBannerHeight = 48;

/// Keeps a conversation with Lisa in sight while the lawyer moves around the
/// app: wraps every screen (the app's `builder`). Always builds the same tree
/// around [child], so the app's navigator is never rebuilt when the pill comes
/// and goes.
class VoicePillHost extends ConsumerStatefulWidget {
  const VoicePillHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<VoicePillHost> createState() => _VoicePillHostState();
}

class _VoicePillHostState extends ConsumerState<VoicePillHost> {
  GoRouter? _router;

  void _follow(GoRouter router) {
    if (identical(router, _router)) return;
    _router?.routerDelegate.removeListener(_onRoute);
    _router = router;
    router.routerDelegate.addListener(_onRoute);
  }

  bool _relookScheduled = false;

  /// The router (built below this widget) can change while it builds itself:
  /// in a frame's build phase, and also while it restores its state on launch,
  /// which is a build outside any frame (the scheduler is idle then). Never
  /// rebuild during either: inside a frame, look again after it; otherwise
  /// look again once the code that changed the route has returned.
  void _onRoute() {
    if (!mounted || _relookScheduled) return;
    _relookScheduled = true;
    void relook() {
      _relookScheduled = false;
      if (mounted) setState(() {});
    }

    final phase = SchedulerBinding.instance.schedulerPhase;
    if (phase == SchedulerPhase.idle || phase == SchedulerPhase.postFrameCallbacks) {
      scheduleMicrotask(relook);
    } else {
      SchedulerBinding.instance.addPostFrameCallback((_) => relook());
    }
  }

  @override
  void dispose() {
    _router?.routerDelegate.removeListener(_onRoute);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Also for a few seconds after a conversation ended off the voice screen, to say why.
    final active = ref.watch(voiceControllerProvider.select((s) => s.active || s.parting != null)) && !ref.watch(voicePillHeldProvider);
    final router = ref.watch(routerProvider);
    _follow(router);
    final child = widget.child;
    String path;
    try {
      path = Uri.parse(topLocation(router)).path;
    } catch (_) {
      path = '';
    }
    final show = active && path != AppRoutes.voice && path != AppRoutes.signIn && path.isNotEmpty;
    final overBar = _barPages.contains(path);
    final banner = show && !overBar;
    final mq = MediaQuery.of(context);
    final top = mq.padding.top;
    return Stack(
      children: [
        Positioned.fill(
          key: const ValueKey('app'),
          child: MediaQuery(
            data: banner ? mq.copyWith(padding: mq.padding.copyWith(top: 0), viewPadding: mq.viewPadding.copyWith(top: 0)) : mq,
            child: Padding(padding: EdgeInsets.only(top: banner ? top + voiceBannerHeight : 0), child: child),
          ),
        ),
        if (show && overBar)
          Positioned(
            left: 16,
            right: 16,
            bottom: shellBarCovers(context) + 10,
            child: const Center(child: VoicePill()),
          ),
        if (banner) Positioned(left: 0, right: 0, top: 0, height: top + voiceBannerHeight, child: const VoicePill(banner: true)),
      ],
    );
  }
}

/// The minimised conversation: Lisa's mark, what she is doing, the clock,
/// mute and end. Tapping it opens the full view again. Drawn above the
/// navigator, so it carries its own `Material` and uses no tooltips.
class VoicePill extends ConsumerWidget {
  const VoicePill({super.key, this.banner = false});

  /// The full-width bar under the status bar, rather than the floating pill.
  final bool banner;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(voiceControllerProvider);
    final c = ref.read(voiceControllerProvider.notifier);
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final last = s.lines.lastWhere(
      (l) => (l.role == VoiceLineRole.user || l.role == VoiceLineRole.lisa) && l.text.trim().isNotEmpty,
      orElse: () => const VoiceLine(0, VoiceLineRole.divider, ''),
    );
    // Ended while the lawyer was elsewhere: why, in place of the live caption.
    final parting = s.active ? null : s.parting;
    final caption = parting ?? (last.text.trim().isEmpty ? voiceStatusLine(s) : '${voiceStatusLine(s)}: ${last.text.trim()}');
    void expand() {
      HapticFeedback.selectionClick();
      ref.read(routerProvider).push(AppRoutes.voice);
    }

    final row = Row(
      children: [
        Expanded(
          child: Semantics(
            button: true,
            label: parting != null ? 'Lisa: $parting' : 'Lisa, ${voiceStatusLine(s)}. Open the conversation',
            liveRegion: parting != null,
            excludeSemantics: true,
            child: InkWell(
              key: const Key('voice-pill'),
              onTap: expand,
              borderRadius: BorderRadius.circular(banner ? 0 : 26),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                child: Padding(
                  padding: const EdgeInsets.only(left: 14, right: 6),
                  child: Row(
                    children: [
                      LisaMark(size: 22, working: s.status == VoiceStatus.speaking || s.status == VoiceStatus.thinking),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          caption,
                          key: parting != null ? const Key('voice-pill-parting') : null,
                          maxLines: parting != null ? 2 : 1,
                          overflow: TextOverflow.ellipsis,
                          style: text.meta.copyWith(color: scheme.onSurface, fontSize: parting != null ? 12.5 : 13.5),
                        ),
                      ),
                      const SizedBox(width: 6),
                      if (s.startedAt != null) _Clock(since: s.startedAt!),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
        if (parting != null)
          Semantics(
            button: true,
            label: 'Dismiss',
            excludeSemantics: true,
            child: IconButton(key: const Key('voice-pill-dismiss'), onPressed: c.dismissParting, icon: Icon(Icons.close_rounded, size: 20, color: status.mutedFg)),
          ),
        if (parting == null) Semantics(
          button: true,
          label: s.muted ? 'Unmute' : 'Mute',
          excludeSemantics: true,
          child: IconButton(
            key: const Key('voice-pill-mute'),
            onPressed: s.live ? () => c.setMuted(!s.muted) : null,
            icon: Icon(s.muted ? Icons.mic_off_rounded : Icons.mic_none_rounded, size: 20, color: s.muted ? status.blocked : status.mutedFg),
          ),
        ),
        if (parting == null) Padding(
          padding: const EdgeInsets.only(right: 6),
          child: Semantics(
            button: true,
            label: 'End the conversation',
            excludeSemantics: true,
            child: IconButton.filled(
              key: const Key('voice-pill-end'),
              style: IconButton.styleFrom(backgroundColor: status.blocked, foregroundColor: onSolid(context), minimumSize: const Size(36, 36)),
              onPressed: c.end,
              icon: const Icon(Icons.call_end_rounded, size: 18),
            ),
          ),
        ),
      ],
    );

    if (banner) {
      return Material(
        color: scheme.surfaceContainerLowest,
        child: DecoratedBox(
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: status.border))),
          child: SafeArea(bottom: false, child: SizedBox(height: voiceBannerHeight, child: row)),
        ),
      );
    }
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: Material(
        color: scheme.surfaceContainerLowest,
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(26), side: BorderSide(color: status.border)),
        shadowColor: Colors.black,
        clipBehavior: Clip.antiAlias,
        child: DecoratedBox(
          decoration: BoxDecoration(
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: scheme.brightness == Brightness.dark ? 0.35 : 0.08), blurRadius: 12, offset: const Offset(0, 3))],
          ),
          child: SizedBox(height: 52, child: row),
        ),
      ),
    );
  }
}

/// Minutes and seconds since the conversation started.
class _Clock extends StatefulWidget {
  const _Clock({required this.since});
  final DateTime since;

  @override
  State<_Clock> createState() => _ClockState();
}

class _ClockState extends State<_Clock> {
  late final Timer _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _tick.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = DateTime.now().difference(widget.since).inSeconds.clamp(0, 99 * 60);
    return Text(
      '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}',
      style: AppText.of(context).meta.copyWith(fontSize: 12.5, fontFeatures: const [FontFeature.tabularFigures()]),
    );
  }
}
