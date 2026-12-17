import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/motion.dart';
import 'intake_controller.dart';
import 'live_recorder.dart';

/// `12:04` for a recording clock.
String recordingClock(int seconds) => '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';

/// The recording's state on one line: the red dot, Recording or Paused, the
/// clock, the level, and Pause/Resume and Stop.
class RecordingControls extends ConsumerWidget {
  const RecordingControls({super.key, this.onTap});

  /// Tapping the line itself (the form opens intake with it).
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(intakeProvider.select((s) => s.recorder));
    final intake = ref.read(intakeProvider.notifier);
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final recording = r.phase == RecorderPhase.recording;
    final label = switch (r.phase) {
      RecorderPhase.starting => 'Starting',
      RecorderPhase.recording => 'Recording',
      RecorderPhase.paused => 'Paused',
      RecorderPhase.idle => 'Stopped',
    };
    final line = Semantics(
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
          Text(label, style: text.body.weight(500)),
          const SizedBox(width: 8),
          Text(recordingClock(r.seconds), style: text.mono.copyWith(color: status.mutedFg)),
          const SizedBox(width: 8),
          if (recording) _Level(level: r.level),
        ],
      ),
    );
    return Row(
      children: [
        Expanded(
          child: onTap == null
              ? line
              : InkWell(
                  onTap: onTap,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: kMinTouchTarget),
                    child: Align(alignment: Alignment.centerLeft, child: line),
                  ),
                ),
        ),
        if (r.phase == RecorderPhase.recording)
          IconButton(key: const Key('recording-pause'), tooltip: 'Pause recording', onPressed: intake.pauseRecording, icon: const Icon(Icons.pause_rounded))
        else if (r.phase == RecorderPhase.paused)
          IconButton(key: const Key('recording-resume'), tooltip: 'Resume recording', onPressed: intake.resumeRecording, icon: const Icon(Icons.mic_rounded)),
        const SizedBox(width: 4),
        OutlinedButton.icon(
          key: const Key('recording-stop'),
          onPressed: r.phase == RecorderPhase.starting ? null : intake.stopRecording,
          icon: Icon(Icons.stop_rounded, size: 18, color: status.blocked),
          label: const Text('Stop'),
          style: OutlinedButton.styleFrom(minimumSize: const Size(72, kMinTouchTarget)),
        ),
      ],
    );
  }
}

class _Level extends StatelessWidget {
  const _Level({required this.level});

  final double level;

  @override
  Widget build(BuildContext context) {
    final color = StatusColors.of(context).blocked.withValues(alpha: 0.7);
    return ExcludeSemantics(
      child: SizedBox(
        height: 16,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final w in const [0.5, 0.8, 1.0, 0.8, 0.5])
              Container(
                width: 3,
                height: (level * 16 * w + 3).clamp(3, 16).toDouble(),
                margin: const EdgeInsets.symmetric(horizontal: 1),
                decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)),
              ),
          ],
        ),
      ),
    );
  }
}

/// Pinned above the form on every page while a call is being recorded.
class RecordingBar extends ConsumerWidget {
  const RecordingBar({super.key, required this.onOpen});

  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = StatusColors.of(context);
    final message = ref.watch(intakeProvider.select((s) => s.recorder.message));
    final text = AppText.of(context);
    return Container(
      key: const Key('recording-bar'),
      padding: const EdgeInsets.fromLTRB(16, 2, 8, 2),
      decoration: BoxDecoration(
        color: status.blockedSoft.withValues(alpha: 0.5),
        border: Border(bottom: BorderSide(color: status.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          RecordingControls(onTap: onOpen),
          if (message != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6, right: 8),
              child: Text(message, style: text.meta.copyWith(fontSize: 12.5)),
            ),
        ],
      ),
    );
  }
}
