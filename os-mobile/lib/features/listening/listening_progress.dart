import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart' show dateTime;
import '../../data/models.dart';
import '../../ui/motion.dart' show reduceMotion;
import '../../ui/tone.dart';
import '../matter_tabs/tab_kit.dart' show TabPanel;
import '../today/today_data.dart' show todayClockProvider;
import 'listening_controller.dart';
import 'listening_outbox.dart';

/// What the bar at the top says after Send to Lisa.
@immutable
class ProgressView {
  const ProgressView({required this.label, this.fraction, this.eta = ''});

  /// The stage in words ("Transcribing").
  final String label;

  /// 0 to 1; null when Lisa is working but the server does not say how far.
  final double? fraction;

  /// "About 2 min left"; empty when not known.
  final String eta;

  @override
  bool operator ==(Object other) => other is ProgressView && other.label == label && other.fraction == fraction && other.eta == eta;

  @override
  int get hashCode => Object.hash(label, fraction, eta);

  @override
  String toString() => 'ProgressView($label, $fraction, $eta)';
}

/// Roughly how long is left, in words.
String etaLabel(double? seconds) {
  if (seconds == null || seconds <= 0) return '';
  if (seconds < 60) return 'Less than a minute left';
  return 'About ${(seconds / 60).round()} min left';
}

/// Sending takes the first tenth of the bar; the server's stages the rest.
const _sendingShare = 10.0;

/// The bar's contents for [c] (its record) and [entry] (what this phone still
/// has to send for it), or null when there is nothing to show: still
/// listening, or Lisa is done.
ProgressView? progressView(Conversation? c, OutboxEntry? entry, DateTime now) {
  if (entry != null && entry.sending && entry.busy) {
    final share = entry.total == 0 ? 0.0 : _sendingShare * entry.sent / entry.total;
    return ProgressView(label: ProgressStage.sending.label, fraction: share / 100);
  }
  if (c == null || c.status != ConversationStatus.processing) return null;
  final p = c.progress;
  if (p == null || !p.stage.running) {
    // An older server, or the first moment before the server writes a stage.
    return const ProgressView(label: 'Lisa is reading the conversation');
  }
  final pct = p.pct < _sendingShare ? _sendingShare : p.pct;
  return ProgressView(label: p.stage.label, fraction: pct / 100, eta: etaLabel(p.secondsLeft(now)));
}

/// The line in the listening bar about pieces still on the phone: nothing
/// while sending keeps up (one piece at a time is normal), so the lawyer just
/// sees "Listening".
String? uploadStateLine({required int queued, required bool offline}) {
  if (offline) return 'Offline. The recording is kept on this phone and sent when you are back online.';
  if (queued > 1) return '$queued pieces waiting to send';
  return null;
}

/// "N of M pieces sent".
String piecesSentLabel(OutboxEntry e) => '${e.sent} of ${e.total} pieces sent';

/// The progress bar at the top of a conversation after Send to Lisa: the
/// stage in words and roughly how long is left.
class ListeningProgressBar extends ConsumerStatefulWidget {
  const ListeningProgressBar({super.key, required this.conversation, this.now});

  final Conversation? conversation;

  /// For tests: the clock.
  final DateTime Function()? now;

  @override
  ConsumerState<ListeningProgressBar> createState() => _ListeningProgressBarState();
}

class _ListeningProgressBarState extends ConsumerState<ListeningProgressBar> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    // The time left counts down between the server's updates.
    _tick = Timer.periodic(const Duration(seconds: 5), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.conversation;
    final entry = c == null ? null : ref.watch(outboxEntryProvider(c.id));
    final DateTime Function() clock = widget.now ?? ref.read(todayClockProvider);
    final view = progressView(c, entry, clock());
    if (view == null) return const SizedBox.shrink();
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: true,
      label: [view.label, if (view.eta.isNotEmpty) view.eta].join('. '),
      excludeSemantics: true,
      child: Container(
        key: const Key('listening-progress'),
        decoration: BoxDecoration(
          color: scheme.surface,
          border: Border(bottom: BorderSide(color: status.border)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Moving when the server gives no figure, unless the phone asks for less motion.
            LinearProgressIndicator(value: view.fraction ?? (reduceMotion(context) ? 0.1 : null), minHeight: 3, backgroundColor: status.border),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Row(
                children: [
                  Expanded(child: Text(view.label, style: text.body.copyWith(fontSize: 14).weight(500))),
                  if (view.eta.isNotEmpty) Text(view.eta, style: text.meta.copyWith(fontSize: 13)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// While pieces are still on the phone after Send to Lisa: keep the app open
/// (it carries on in the background and on the next launch, but this is
/// quickest), with how far it has got, and Send again when it is stuck.
class SendingBanner extends ConsumerWidget {
  const SendingBanner({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entry = ref.watch(outboxEntryProvider(conversationId));
    final failing = ref.watch(listeningOutboxProvider.select((s) => s.failing.contains(conversationId)));
    if (entry == null || !entry.sending || entry.queued == 0) return const SizedBox.shrink();
    final text = AppText.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 4),
      child: TabPanel(
        key: const Key('sending-banner'),
        tone: failing ? Tone.blocked : Tone.judgment,
        padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Keep CouncilGPT open until your recording is sent', style: text.body.copyWith(fontSize: 14.5).weight(600)),
                  const SizedBox(height: 2),
                  Text(piecesSentLabel(entry), style: text.meta.copyWith(fontSize: 13)),
                ],
              ),
            ),
            if (failing) TextButton(key: const Key('listening-retry'), onPressed: () => ref.read(listeningProvider.notifier).retry(), child: const Text('Send again')),
          ],
        ),
      ),
    );
  }
}

/// "Oct 18, 3:45 PM" for a recording.
String recordingWhen(DateTime? d) => d == null ? '' : dateTime(d.toUtc().toIso8601String());

/// "45 s", "12 min", "1 h 5 min".
String recordingLength(double seconds) {
  final s = seconds.round();
  if (s <= 0) return '';
  if (s < 60) return '$s s';
  final m = (s / 60).round();
  if (m < 60) return '$m min';
  return '${m ~/ 60} h${m % 60 == 0 ? '' : ' ${m % 60} min'}';
}
