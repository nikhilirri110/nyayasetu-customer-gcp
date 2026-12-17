import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/spacing.dart';
import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/lifecycle.dart' show Connection, connectivityProvider;
import '../../data/models.dart';
import '../../ui/list_row.dart';
import '../../ui/motion.dart';
import '../../ui/toast.dart';
import '../new_matter/live_recorder.dart';
import '../new_matter/recording_controls.dart' show recordingClock;
import '../today/today_data.dart' show todayClockProvider;
import 'conversation_data.dart';
import 'listening_controller.dart';
import 'listening_outbox.dart';
import 'listening_progress.dart';
import 'stop_sheet.dart';

/// Starts Lisa listening (in [matter] when given) and opens the
/// conversation. While one is being recorded, opens that one instead.
Future<void> startListening(BuildContext context, WidgetRef ref, {String? matter}) =>
    startListeningWith(ref.read(listeningProvider.notifier), GoRouter.maybeOf(context), matter: matter, toastContext: () => context.mounted ? context : null);

/// [startListening] for a caller about to go away (a sheet that closes first):
/// everything it needs is taken up front; [toastContext] says where to tell
/// the person what went wrong.
Future<void> startListeningWith(ListeningController listening, GoRouter? router, {String? matter, required BuildContext? Function() toastContext}) async {
  HapticFeedback.mediumImpact();
  final id = await listening.start(matter: matter);
  if (id == null) {
    final why = listening.notice;
    listening.dismissNotice();
    final context = toastContext();
    if (context != null && context.mounted && why != null) AppToast.show(context, why, tone: ToastTone.error);
    return;
  }
  router?.push(AppRoutes.conversation(id));
}

/// What the recording is doing, in a word.
String listeningLabel(RecorderPhase phase) => switch (phase) {
  RecorderPhase.starting => 'Starting',
  RecorderPhase.recording => 'Listening',
  RecorderPhase.paused => 'Paused',
  RecorderPhase.idle => 'Stopped',
};

/// The listening line: the red dot, Listening or Paused, the clock, the level,
/// and Pause/Resume and Stop. No responses from Lisa while she listens.
class ListeningControls extends ConsumerWidget {
  const ListeningControls({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(listeningProvider);
    final r = s.recorder;
    final c = ref.read(listeningProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final recording = r.phase == RecorderPhase.recording;
    final phase = s.starting ? RecorderPhase.starting : r.phase;
    final label = listeningLabel(phase);
    return Row(
      children: [
        Expanded(
          child: Semantics(
            liveRegion: true,
            label: '$label, ${recordingClock(r.seconds)}',
            excludeSemantics: true,
            child: Row(
              children: [
                Pulse(
                  active: recording,
                  lowestOpacity: 0.3,
                  period: const Duration(milliseconds: 1400),
                  child: Container(
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: recording ? status.blocked : status.mutedFg),
                  ),
                ),
                const SizedBox(width: 8),
                Flexible(child: Text(label, style: text.body.weight(500), maxLines: 1, overflow: TextOverflow.ellipsis)),
                const SizedBox(width: 8),
                Text(recordingClock(r.seconds), style: text.mono.copyWith(color: status.mutedFg)),
              ],
            ),
          ),
        ),
        if (r.phase == RecorderPhase.recording)
          IconButton(key: const Key('listening-pause'), tooltip: 'Pause listening', onPressed: c.pause, icon: const Icon(Icons.pause_rounded))
        else if (r.phase == RecorderPhase.paused)
          IconButton(key: const Key('listening-resume'), tooltip: 'Resume listening', onPressed: c.resume, icon: const Icon(Icons.mic_rounded)),
        const SizedBox(width: 4),
        OutlinedButton.icon(
          key: const Key('listening-stop'),
          onPressed: phase == RecorderPhase.starting || phase == RecorderPhase.idle ? null : () => confirmStop(context, ref),
          icon: Icon(Icons.stop_rounded, size: 18, color: status.blocked),
          label: const Text('Stop'),
          style: OutlinedButton.styleFrom(minimumSize: const Size(72, kMinTouchTarget)),
        ),
      ],
    );
  }
}

/// The bar at the top of the conversation while Lisa listens: the controls,
/// what paused the recording (a call came in), and the consent line.
class ListeningBar extends ConsumerWidget {
  const ListeningBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final message = ref.watch(listeningProvider.select((s) => s.recorder.message));
    final id = ref.watch(listeningProvider.select((s) => s.conversationId));
    final queued = id == null ? 0 : (ref.watch(outboxEntryProvider(id))?.queued ?? 0);
    final offline = ref.watch(connectivityProvider) == Connection.offline;
    // Quiet by default: only "Listening". Upload state shows only when pieces pile up or there is no network.
    final upload = uploadStateLine(queued: queued, offline: offline);
    return Container(
      key: const Key('listening-bar'),
      padding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
      decoration: BoxDecoration(
        color: status.blockedSoft.withValues(alpha: 0.5),
        border: Border(bottom: BorderSide(color: status.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ListeningControls(),
          if (message != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6, right: 8),
              child: Text(message, style: text.meta.copyWith(fontSize: 12.5)),
            ),
          if (upload != null)
            Padding(
              key: const Key('listening-upload-state'),
              padding: const EdgeInsets.only(bottom: 6, right: 8),
              child: Text(upload, style: text.meta.copyWith(fontSize: 12.5)),
            ),
        ],
      ),
    );
  }
}

/// "Remember to take your client's consent before recording." One line, closed
/// with the cross; it never stands in the way.
class ConsentBanner extends ConsumerWidget {
  const ConsentBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (ref.watch(listeningProvider.select((s) => s.consentDismissed))) return const SizedBox.shrink();
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    return Container(
      key: const Key('consent-banner'),
      padding: const EdgeInsets.only(left: 16),
      decoration: BoxDecoration(
        color: status.judgmentSoft,
        border: Border(bottom: BorderSide(color: status.border)),
      ),
      child: Row(
        children: [
          ExcludeSemantics(child: Icon(Icons.info_outline_rounded, size: 18, color: status.judgment)),
          const SizedBox(width: 8),
          Expanded(child: Text(consentReminder, style: text.body.copyWith(fontSize: 14, height: 1.35))),
          IconButton(
            key: const Key('consent-dismiss'),
            tooltip: 'Close',
            onPressed: ref.read(listeningProvider.notifier).dismissConsent,
            icon: const Icon(Icons.close_rounded, size: 20),
          ),
        ],
      ),
    );
  }
}

/// Above the tab bar while Lisa listens and her conversation is not on screen:
/// back to it in one tap.
class ListeningMiniBar extends ConsumerWidget {
  const ListeningMiniBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(listeningProvider);
    final id = s.conversationId;
    if (!s.recorder.active || id == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    final recording = s.recorder.phase == RecorderPhase.recording;
    return Material(
      color: scheme.surfaceContainerLowest,
      child: InkWell(
        key: const Key('listening-mini'),
        onTap: () => GoRouter.of(context).push(AppRoutes.conversation(id)),
        child: Container(
          constraints: const BoxConstraints(minHeight: kMinTouchTarget),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          decoration: BoxDecoration(border: Border(top: BorderSide(color: status.border))),
          child: Semantics(
            button: true,
            label: '${listeningLabel(s.recorder.phase)}, ${recordingClock(s.recorder.seconds)}. Open the conversation',
            excludeSemantics: true,
            child: Row(
              children: [
                Pulse(
                  active: recording,
                  lowestOpacity: 0.3,
                  period: const Duration(milliseconds: 1400),
                  child: Container(width: 9, height: 9, decoration: BoxDecoration(shape: BoxShape.circle, color: recording ? status.blocked : status.mutedFg)),
                ),
                const SizedBox(width: 8),
                Expanded(child: Text('Lisa is ${recording ? 'listening' : 'paused'}', style: text.body.copyWith(fontSize: 14).weight(500), maxLines: 1, overflow: TextOverflow.ellipsis)),
                Text(recordingClock(s.recorder.seconds), style: text.mono.copyWith(fontSize: 13, color: status.mutedFg)),
                const SizedBox(width: Space.x3),
                const Disclosure(),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Today's large Listen button: one tap and Lisa listens. While she does, it
/// shows the clock and opens the conversation.
class ListenButton extends ConsumerWidget {
  const ListenButton({super.key, this.matter});

  /// The matter the conversation goes to, when started inside one.
  final String? matter;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(listeningProvider);
    final live = s.recorder.active && s.conversationId != null;
    final title = live ? 'Lisa is ${s.recorder.phase == RecorderPhase.paused ? 'paused' : 'listening'} · ${recordingClock(s.recorder.seconds)}' : 'Listen';
    final sub = live ? 'Open the conversation' : 'Record a meeting. Lisa files it.';
    return Padding(
      padding: const EdgeInsets.only(top: Space.section),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [_card(context, ref, s, live, title, sub), const SizedBox(height: Space.x1), const RecordingsLinks()],
      ),
    );
  }

  Widget _card(BuildContext context, WidgetRef ref, ListeningState s, bool live, String title, String sub) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
        button: true,
        label: live ? '$title. $sub' : 'Listen. $sub',
        excludeSemantics: true,
        child: Material(
          color: live ? status.blockedSoft : scheme.primary,
          borderRadius: BorderRadius.circular(16),
          child: InkWell(
            key: const Key('listen-button'),
            borderRadius: BorderRadius.circular(16),
            onTap: s.starting
                ? null
                : () => live ? GoRouter.of(context).push(AppRoutes.conversation(s.conversationId!)) : startListening(context, ref, matter: matter),
            child: Container(
              constraints: const BoxConstraints(minHeight: 64),
              padding: const EdgeInsets.symmetric(horizontal: Space.card, vertical: Space.x3),
              child: Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: live ? status.blocked : scheme.onPrimary.withValues(alpha: 0.14)),
                    alignment: Alignment.center,
                    child: s.starting
                        ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary))
                        : Icon(live ? Icons.graphic_eq_rounded : Icons.mic_rounded, color: live ? scheme.surface : scheme.onPrimary, size: 24),
                  ),
                  const SizedBox(width: Space.x3),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(title, style: text.body.copyWith(fontSize: 17, color: live ? scheme.onSurface : scheme.onPrimary).weight(600), maxLines: 1, overflow: TextOverflow.ellipsis),
                        const SizedBox(height: 1),
                        // Full white on the green: the 85% tint read 4.1:1 on the dark mode green.
                        Text(sub, style: text.meta.copyWith(fontSize: 14, color: live ? status.mutedFg : scheme.onPrimary), maxLines: 2, overflow: TextOverflow.ellipsis),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
    );
  }
}

/// Under Today's Listen card: Recordings (with how many are ready to file)
/// and, when there are any, Recently discarded.
class RecordingsLinks extends ConsumerWidget {
  const RecordingsLinks({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final recordings = ref.watch(myRecordingsProvider).value ?? const <Conversation>[];
    final now = minuteOf(ref.watch(todayClockProvider)());
    final discarded = ref.watch(myDiscardedProvider(now)).value ?? const <Conversation>[];
    final ready = recordings.where((c) => c.status == ConversationStatus.ready).length;
    final text = AppText.of(context);
    final style = TextButton.styleFrom(minimumSize: const Size(kMinTouchTarget, kMinTouchTarget), tapTargetSize: MaterialTapTargetSize.shrinkWrap, padding: const EdgeInsetsDirectional.only(end: Space.x2));
    return Wrap(
      spacing: Space.x4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        TextButton(
          key: const Key('today-recordings'),
          style: style,
          onPressed: () => GoRouter.of(context).push(AppRoutes.recordings),
          child: Text(ready > 0 ? 'Recordings · $ready ready to file' : 'Recordings', style: text.body.copyWith(fontSize: 14).weight(500)),
        ),
        if (discarded.isNotEmpty)
          TextButton(
            key: const Key('today-discarded'),
            style: style,
            onPressed: () => GoRouter.of(context).push(AppRoutes.discardedConversations),
            child: Text('Recently discarded', style: text.body.copyWith(fontSize: 14)),
          ),
      ],
    );
  }
}

/// The matter header's Listen: Lisa listens and the conversation goes to this
/// matter. While she listens (to anything), it opens that conversation.
class MatterListenButton extends ConsumerWidget {
  const MatterListenButton({super.key, required this.matterId});

  final String matterId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(listeningProvider);
    final live = s.recorder.active && s.conversationId != null;
    final status = StatusColors.of(context);
    return IconButton(
      key: const Key('matter-listen'),
      tooltip: live ? 'Lisa is listening. Open the conversation' : 'Listen',
      onPressed: s.starting
          ? null
          : () => live ? GoRouter.of(context).push(AppRoutes.conversation(s.conversationId!)) : startListening(context, ref, matter: matterId),
      icon: Icon(live ? Icons.graphic_eq_rounded : Icons.mic_none_rounded, color: live ? status.blocked : null),
    );
  }
}
