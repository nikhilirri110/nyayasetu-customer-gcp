import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../app/routes.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/format.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/status_dot.dart';
import '../../ui/tone.dart';
import 'matter_ui.dart';

/// What a matter's row says on its right: one status (a dot and one or two
/// words) when something waits or Lisa works, else the next date, else
/// nothing. Never both: one accent per row.
@immutable
class CaseTrailing {
  const CaseTrailing.status(this.label, this.tone, {this.pulse = false}) : day = null;
  const CaseTrailing.date(String this.day, {this.tone = Tone.muted}) : label = '', pulse = false;

  final String label;
  final Tone tone;
  final bool pulse;

  /// The next date ("24 Oct" / "Oct 24") when this is a date.
  final String? day;
}

/// The trailing of [m]'s row on [today], most pressing first.
CaseTrailing? caseTrailing(Matter m, CalendarDay today) {
  final note = m.lisaNote.toLowerCase();
  if (m.lisaState == LisaState.blocked) return const CaseTrailing.status('Blocked', Tone.blocked);
  if (m.lisaState == LisaState.waiting) return CaseTrailing.status(note.contains('plan') ? 'Plan ready' : 'Your turn', Tone.judgment);
  if (m.health.judgments > 0) return const CaseTrailing.status('To review', Tone.judgment);
  if (m.health.approvalsPending > 0) return const CaseTrailing.status('Approval', Tone.judgment);
  if (m.lisaState == LisaState.running || m.lisaState == LisaState.planning) return const CaseTrailing.status('Working', Tone.run, pulse: true);
  final next = m.health.nextDeadline?.dueDay;
  if (next != null && daysBetween(today, next) >= 0) {
    final d = DateTime.utc(next.year, next.month, next.day);
    return CaseTrailing.date(dayMonth(d, dayFirst: terms.cases, year: next.year != today.year), tone: soonDay(next, today) ? Tone.judgment : Tone.muted);
  }
  final status = matterStatusNote(m.status);
  if (status.isNotEmpty) return CaseTrailing.status(status, Tone.muted);
  return null;
}

/// One matter in an inset grouped list: its name on one line, one line of
/// facts (the firm's number and the client), and on the right one status or
/// the next date. The whole row opens the matter (no chevron: the row is the
/// button).
class CaseRow extends StatelessWidget {
  const CaseRow({super.key, required this.matter, required this.clientName, required this.today});

  final Matter matter;
  final String clientName;
  final CalendarDay today;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final m = matter;
    final meta = [matterRef(m.number), clientName].where((s) => s.isNotEmpty).join(' · ');
    final trailing = caseTrailing(m, today);
    final Widget? end = switch (trailing) {
      null => null,
      CaseTrailing(day: final day?) => Text(day, style: text.meta.copyWith(fontSize: 14, color: trailing.tone == Tone.muted ? status.mutedFg : ToneColors.of(context, trailing.tone).foreground).weight(500)),
      final t => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          StatusDot(tone: t.tone, pulse: t.pulse),
          const SizedBox(width: 6),
          Text(t.label, style: text.meta.copyWith(fontSize: 14, color: t.tone == Tone.muted ? status.mutedFg : ToneColors.of(context, t.tone).foreground).weight(500)),
        ],
      ),
    };
    final said = [m.name, if (meta.isNotEmpty) meta, if (trailing != null) trailing.day ?? trailing.label].join(', ');
    return Semantics(
      button: true,
      label: said,
      excludeSemantics: true,
      child: InkWell(
        onTap: () => context.push(AppRoutes.matter(m.id)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 64),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 11, 16, 11),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(m.name, style: text.body.copyWith(fontSize: 17, height: 1.25).weight(600), maxLines: 1, overflow: TextOverflow.ellipsis),
                      if (meta.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(meta, style: text.meta.copyWith(fontSize: 14), maxLines: 1, overflow: TextOverflow.ellipsis),
                      ],
                    ],
                  ),
                ),
                if (end != null) ...[const SizedBox(width: 12), end],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
