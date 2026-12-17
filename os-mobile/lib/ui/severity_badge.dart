import 'package:flutter/material.dart';

import 'pill.dart';
import 'tone.dart';

/// How serious a finding is. Wire values match the web's `Severity`.
enum Severity {
  high('High', Tone.blocked),
  medium('Medium', Tone.judgment),
  low('Low', Tone.muted);

  const Severity(this.label, this.tone);

  final String label;
  final Tone tone;

  /// Reads the server's value. Anything unknown is treated as low.
  static Severity fromWire(String? value) => switch (value) {
    'high' => Severity.high,
    'medium' => Severity.medium,
    _ => Severity.low,
  };
}

/// "High", "Medium" or "Low" in the matching tone. Always shows the word, so the
/// colour is never the only signal.
class SeverityBadge extends StatelessWidget {
  const SeverityBadge({super.key, required this.severity});

  final Severity severity;

  @override
  Widget build(BuildContext context) => Pill(label: severity.label, tone: severity.tone);
}
