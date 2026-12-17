import 'package:flutter/material.dart';

import 'motion.dart';
import 'tone.dart';

/// The small round status dot. Decorative: always sits next to text that says
/// the same thing, so it is hidden from screen readers.
class StatusDot extends StatelessWidget {
  const StatusDot({super.key, this.tone = Tone.muted, this.pulse = false, this.size = 8});

  final Tone tone;

  /// Breathe while something is in progress. Ignored when Reduce Motion is on.
  final bool pulse;
  final double size;

  @override
  Widget build(BuildContext context) {
    final dot = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: ToneColors.of(context, tone).solid, shape: BoxShape.circle),
    );
    return ExcludeSemantics(child: pulse ? Pulse(child: dot) : dot);
  }
}
