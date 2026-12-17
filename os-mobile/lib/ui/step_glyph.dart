import 'package:flutter/material.dart';

import '../app/theme/tokens.dart';
import 'motion.dart';
import 'tone.dart';

/// Where one plan step stands. Wire values match the web's `StepStatus`.
enum StepStatus {
  queued('queued'),
  running('running'),
  waitingApproval('waiting_approval'),
  waitingJudgment('waiting_judgment'),
  completed('completed'),
  failed('failed'),
  skipped('skipped'),
  cancelled('cancelled'),
  blocked('blocked');

  const StepStatus(this.wire);

  final String wire;

  /// Reads the server's value. Anything unknown is shown as queued, like the web.
  static StepStatus fromWire(String? value) =>
      StepStatus.values.firstWhere((s) => s.wire == value, orElse: () => StepStatus.queued);
}

/// Label and tone for one status. Copied from the web's `STEP_META`
/// (`components/os/ui.tsx`); `test/ui/step_glyph_test.dart` checks they still match.
@immutable
class StepMeta {
  const StepMeta(this.label, this.tone);

  final String label;
  final Tone tone;
}

const Map<StepStatus, StepMeta> stepMeta = {
  StepStatus.queued: StepMeta('Queued', Tone.muted),
  StepStatus.running: StepMeta('Running', Tone.run),
  StepStatus.waitingApproval: StepMeta('Waiting for your approval', Tone.judgment),
  StepStatus.waitingJudgment: StepMeta('Needs your judgment', Tone.judgment),
  StepStatus.completed: StepMeta('Complete', Tone.ok),
  StepStatus.failed: StepMeta('Failed', Tone.blocked),
  StepStatus.skipped: StepMeta('Removed', Tone.muted),
  StepStatus.cancelled: StepMeta('Not run', Tone.muted),
  StepStatus.blocked: StepMeta('Blocked by policy', Tone.blocked),
};

/// The step glyph language from the web: a tick in a green disc when complete,
/// a ringed dot while running, a lock when waiting for approval, scales when
/// waiting for judgment, a cross when failed, a shield when blocked, a pause
/// when removed or not run, and an empty ring while queued.
class StepGlyph extends StatelessWidget {
  const StepGlyph({super.key, required this.status, this.size = 16});

  final StepStatus status;
  final double size;

  @override
  Widget build(BuildContext context) {
    final meta = stepMeta[status]!;
    return Semantics(
      label: meta.label,
      image: true,
      excludeSemantics: true,
      child: SizedBox(width: size, height: size, child: _glyph(context, meta.tone)),
    );
  }

  Widget _glyph(BuildContext context, Tone tone) {
    final colors = ToneColors.of(context, tone);
    switch (status) {
      case StepStatus.completed:
        return DecoratedBox(
          decoration: BoxDecoration(color: colors.solid, shape: BoxShape.circle),
          child: Icon(Icons.check_rounded, size: size * 0.75, color: onSolid(context), weight: 700),
        );
      case StepStatus.running:
        return Pulse(
          child: Icon(Icons.radio_button_checked, size: size, color: colors.solid),
        );
      case StepStatus.waitingApproval:
        return Icon(Icons.lock_outline, size: size, color: colors.solid);
      case StepStatus.waitingJudgment:
        return Icon(Icons.balance_outlined, size: size, color: colors.solid);
      case StepStatus.failed:
        return Icon(Icons.close_rounded, size: size, color: colors.solid);
      case StepStatus.blocked:
        return Icon(Icons.gpp_maybe_outlined, size: size, color: colors.solid);
      case StepStatus.skipped:
      case StepStatus.cancelled:
        return Icon(Icons.pause_rounded, size: size, color: StatusColors.of(context).mutedFg);
      case StepStatus.queued:
        return Icon(
          Icons.circle_outlined,
          size: size,
          color: StatusColors.of(context).mutedFg.withValues(alpha: 0.6),
        );
    }
  }
}
