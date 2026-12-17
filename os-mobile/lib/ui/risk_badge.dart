import 'package:flutter/material.dart';

import '../data/approval_display.dart';
import '../data/models.dart';
import 'pill.dart';
import 'tone.dart';

/// How consequential an action is: "C3 · External". Amber from class 3 up
/// (leaves the firm or is legally consequential), grey below.
class RiskBadge extends StatelessWidget {
  const RiskBadge({super.key, required this.risk});

  final RiskClass risk;

  @override
  Widget build(BuildContext context) =>
      Pill(label: riskBadgeLabel(risk), tone: risk.level >= 3 ? Tone.judgment : Tone.muted, mono: true);
}
