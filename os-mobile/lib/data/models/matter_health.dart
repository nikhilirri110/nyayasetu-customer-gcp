import 'package:flutter/foundation.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

/// The next date on a matter, as counted into its health.
@immutable
class NextDeadline {
  const NextDeadline({this.title = '', this.due, this.allDay = false});

  final String title;
  final DateTime? due;

  /// A date with no time of day. The server does not send this flag today, so
  /// when it is absent a due time of exactly 12:00 UTC (how every all-day
  /// deadline is stored) counts as all-day.
  final bool allDay;

  /// The date to show: the UTC date for an all-day deadline, else the phone's local date.
  CalendarDay? get dueDay => dayOf(due, allDay: allDay);
}

NextDeadline _nextDeadline(Fields f) {
  final due = f.date('due');
  final flagged = f.has('all_day') ? f.boolean('all_day') : f.boolean('allDay');
  final noon = due != null && due.hour == 12 && due.minute == 0 && due.second == 0 && due.millisecond == 0;
  return NextDeadline(
    title: f.str('title'),
    due: due,
    allDay: (f.has('all_day') || f.has('allDay')) ? flagged : noon,
  );
}

/// The numbers on a matter card (`matters.health`). The server fills this in as
/// Lisa works, so a new matter has none: every number then reads 0.
@immutable
class MatterHealth {
  const MatterHealth({
    this.highIssues = 0,
    this.openIssues = 0,
    this.judgments = 0,
    this.approvalsPending = 0,
    this.sourcesTotal = 0,
    this.sourcesReviewed = 0,
    this.scopeProcessedPct = 0,
    this.nextDeadline,
    this.costUsd = 0,
    this.lisaMinutes = 0,
  });

  static const empty = MatterHealth();

  factory MatterHealth.fromJson(Object? json) {
    if (json is! Map) return empty;
    final f = Fields.fromJson(json);
    final next = f.sub('next_deadline');
    return MatterHealth(
      highIssues: f.integer('high_issues'),
      openIssues: f.integer('open_issues'),
      judgments: f.integer('judgments'),
      approvalsPending: f.integer('approvals_pending'),
      sourcesTotal: f.integer('sources_total'),
      sourcesReviewed: f.integer('sources_reviewed'),
      scopeProcessedPct: f.number('scope_processed_pct'),
      nextDeadline: next == null ? null : _nextDeadline(next),
      costUsd: f.number('cost_usd'),
      lisaMinutes: f.number('lisa_minutes'),
    );
  }

  final int highIssues;
  final int openIssues;

  /// Items waiting for a lawyer's judgment.
  final int judgments;
  final int approvalsPending;
  final int sourcesTotal;
  final int sourcesReviewed;
  final double scopeProcessedPct;
  final NextDeadline? nextDeadline;
  final double costUsd;
  final double lisaMinutes;
}
