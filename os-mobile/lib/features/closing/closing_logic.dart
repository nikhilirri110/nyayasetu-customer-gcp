// Closing a decided matter (spec section 8): how remedies and their two dates
// read, which follow-ups to offer, and the request bodies. Pure.

import 'package:pocketbase/pocketbase.dart';

import '../../data/models.dart';
import '../journey/journey_logic.dart' show dayMonthYear;

/// Every date Lisa computes says so until the advocate confirms it.
const lisaCalculation = "Lisa's calculation, check before relying on it";

/// What one remedy says, line by line.
typedef RemedyLines = ({String title, String period, String safe, String outer, String status, bool needsConfirm});

String _from(String from) => switch (from) {
  'judgment' => 'the judgment',
  'decree' => 'the decree',
  'order' => 'the order',
  'knowledge' => 'when you learned of it',
  'sentence' => 'the sentence',
  '' => 'the decision',
  _ => from,
};

/// The words for [r]: its name and forum, the period, the safe date (no copy
/// time excluded) and the outer date (copy time excluded), and whether it
/// still needs the advocate's confirmation.
RemedyLines remedyLines(Remedy r) {
  final title = [r.name.isEmpty ? 'Remedy' : r.name, if (r.forum.isNotEmpty) r.forum].join(', ');
  final period = r.days > 0 ? '${r.days} days from ${_from(r.from)}' : '';
  final safe = r.safeDate == null ? 'Safe date: not worked out yet' : 'Safe date: ${dayMonthYear(r.safeDate!)}';
  final outer = r.outerDate == null
      ? 'Outer date: add the certified copy dates'
      : 'Outer date: ${dayMonthYear(r.outerDate!)} (time for the certified copy excluded)';
  return (title: title, period: period, safe: safe, outer: outer, status: r.confirmed ? 'Confirmed by you' : lisaCalculation, needsConfirm: !r.confirmed);
}

/// The remedies kept on the matter as computed deadlines (origin closing,
/// one per remedy, `rule` its id, `due` the safe date), for before the
/// server's list arrives. The outer date is not kept on the deadline: it
/// comes from `GET /matters/:id/outcome`. Follow-up deadlines (rule
/// `followup:...`) are not remedies.
List<Remedy> remediesFromDates(List<RecordModel> deadlines) => [
  for (final r in deadlines)
    if (Deadline.fromRecord(r) case final d when d.origin == DeadlineOrigin.closing && d.status != DeadlineStatus.waived && !d.rule.startsWith('followup:'))
      Remedy(
        id: d.rule,
        name: d.title.replaceFirst(RegExp(r'^Last day:\s*'), ''),
        safeDate: d.dueDay,
        deadline: d.id,
        confirmed: d.confirmed,
        note: d.note,
      ),
];

/// The remedies to show: the ones just computed (with their full detail),
/// their confirmation taken from the matter's dates as it changes; else the
/// dates on the matter.
List<Remedy> mergeRemedies(List<Remedy> computed, List<Remedy> fromDates) {
  if (computed.isEmpty) return fromDates;
  final byDeadline = {for (final r in fromDates) if (r.deadline.isNotEmpty) r.deadline: r};
  return [
    for (final r in computed)
      if (byDeadline[r.deadline] case final d?)
        Remedy(
          id: r.id,
          name: r.name,
          forum: r.forum,
          days: r.days,
          from: r.from,
          safeDate: d.safeDate ?? r.safeDate,
          outerDate: d.outerDate ?? r.outerDate,
          deadline: r.deadline,
          confirmed: d.confirmed || r.confirmed,
          source: r.source,
          basis: r.basis,
          note: r.note,
        )
      else
        r,
  ];
}

/// The follow-ups worth offering after [o], in order, before the server's
/// list (`GET /matters/:id/outcome` `followups`) arrives.
List<FollowupKind> offeredFollowups(MatterOutcome o) {
  final criminal = const {Disposal.acquittal, Disposal.discharge, Disposal.quashed}.contains(o.disposal);
  return [
    if (o.disposal == Disposal.conviction) FollowupKind.bailAppeal,
    if (o.result.offersFollowups && criminal) FollowupKind.sureties,
    if (o.result.offersFollowups && !criminal && o.disposal != Disposal.conviction) ...[
      FollowupKind.caveat,
      FollowupKind.compliance,
      FollowupKind.contempt,
      FollowupKind.execution,
      FollowupKind.originals,
    ],
  ];
}

/// `POST /matters/:id/outcome` body.
Map<String, Object?> outcomeBody({
  required Disposal disposal,
  required CaseResult result,
  required CalendarDay decidedOn,
  String court = '',
  String bench = '',
  OurSide ourSide = OurSide.unknown,
  String summary = '',
}) => {
  'disposal': disposal.wire,
  'result': result.wire,
  'decided_on': decidedOn.iso,
  if (court.trim().isNotEmpty) 'court': court.trim(),
  if (bench.trim().isNotEmpty) 'bench': bench.trim(),
  if (ourSide != OurSide.unknown) 'our_side': ourSide.wire,
  if (summary.trim().isNotEmpty) 'summary': summary.trim(),
};
