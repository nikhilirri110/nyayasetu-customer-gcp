// The case journey (spec section 5): the life of a case in order, past and
// future, with the next date always on top. Pure, so it is tested on its own.

import 'package:flutter/foundation.dart';

import '../../data/models.dart';

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// "24 Oct", the way an Indian diary writes a date.
String dayMonth(CalendarDay d) => '${d.day} ${_months[d.month - 1]}';

/// "24 Oct 2026".
String dayMonthYear(CalendarDay d) => '${dayMonth(d)} ${d.year}';

/// The next date on the case and where.
@immutable
class NextHearing {
  const NextHearing({required this.day, this.courtHall = '', this.itemNo = '', this.eventId = '', this.deadlineId = ''});

  final CalendarDay day;
  final String courtHall;
  final String itemNo;

  /// Where it came from: a journey event, or a hearing on the matter's dates.
  final String eventId;
  final String deadlineId;

  bool get hasPlace => courtHall.isNotEmpty || itemNo.isNotEmpty;
}

/// "Next: 24 Oct, Court Hall 21, item 14", or "No next date. Add it".
String nextLine(NextHearing? n) {
  if (n == null) return 'No next date. Add it';
  final hall = n.courtHall.trim();
  return [
    'Next: ${dayMonth(n.day)}',
    if (hall.isNotEmpty) RegExp(r'^\d+$').hasMatch(hall) ? 'Court Hall $hall' : hall,
    if (n.itemNo.trim().isNotEmpty) 'item ${n.itemNo.trim()}',
  ].join(', ');
}

/// A matter's journey, ready to show.
@immutable
class JourneyView {
  const JourneyView({this.next, this.upcoming = const [], this.past = const [], this.suggestions = 0});

  final NextHearing? next;

  /// Later days, and what is scheduled for today, soonest first.
  final List<MatterEvent> upcoming;

  /// What has happened (earlier days, and today's done events), latest first.
  final List<MatterEvent> past;

  /// How many events wait for the advocate to confirm or dismiss them.
  final int suggestions;
}

int _byDay(MatterEvent a, MatterEvent b) {
  final da = a.day, db = b.day;
  if (da == null && db == null) return 0;
  if (da == null) return 1;
  if (db == null) return -1;
  final c = da.compareTo(db);
  if (c != 0) return c;
  final ca = a.created, cb = b.created;
  if (ca != null && cb != null) return ca.compareTo(cb);
  return a.id.compareTo(b.id);
}

/// Still to come: a later day, or something scheduled for today (a listing,
/// a next date, a deadline). What already happened today is history.
bool _ahead(MatterEvent e, CalendarDay today) {
  final c = e.day!.compareTo(today);
  if (c != 0) return c > 0;
  return e.kind == MatterEventKind.hearingListed || e.kind == MatterEventKind.nextDate || e.kind == MatterEventKind.deadlineSet;
}

/// Builds the journey from the matter's events and its dates.
///
///  * Dismissed events are hidden; suggested ones stay, marked, until the
///    advocate confirms or dismisses them.
///  * The next date is the earliest date from today on among: confirmed
///    listings and next dates, the next date a confirmed hearing outcome gave,
///    and open hearings on the matter's dates that are not Lisa's guess. A
///    suggestion never becomes the next date.
JourneyView buildJourney({required List<MatterEvent> events, List<Deadline> deadlines = const [], required CalendarDay today}) {
  final shown = [for (final e in events) if (!e.dismissed && e.day != null) e];
  final upcoming = [for (final e in shown) if (_ahead(e, today)) e]..sort(_byDay);
  final past = [for (final e in shown) if (!_ahead(e, today)) e]..sort((a, b) => _byDay(b, a));

  final candidates = <NextHearing>[];
  for (final e in events) {
    if (e.status != MatterEventStatus.confirmed) continue;
    final d = e.day;
    if ((e.kind == MatterEventKind.hearingListed || e.kind == MatterEventKind.nextDate) && d != null && d.compareTo(today) >= 0) {
      candidates.add(NextHearing(day: d, courtHall: e.courtHall, itemNo: e.itemNo, eventId: e.id));
    }
    final n = e.nextDate;
    if (e.kind == MatterEventKind.hearingOutcome && n != null && n.compareTo(today) >= 0) {
      candidates.add(NextHearing(day: n, courtHall: e.courtHall, itemNo: e.itemNo, eventId: e.id));
    }
  }
  for (final d in deadlines) {
    final day = d.dueDay;
    if (d.kind != DeadlineKind.hearing || d.status != DeadlineStatus.open || d.unconfirmed || day == null || day.compareTo(today) < 0) continue;
    candidates.add(NextHearing(day: day, courtHall: d.courtHall, itemNo: d.itemNo, deadlineId: d.id));
  }
  NextHearing? next;
  for (final c in candidates) {
    if (next == null) {
      next = c;
      continue;
    }
    final cmp = c.day.compareTo(next.day);
    // The same day from two places: the one that says where wins.
    if (cmp < 0 || (cmp == 0 && c.hasPlace && !next.hasPlace)) next = c;
  }
  return JourneyView(next: next, upcoming: upcoming, past: past, suggestions: shown.where((e) => e.suggested).length);
}

/// The hearing outcomes the evening update offers, in order (spec section 6).
enum HearingOutcome {
  adjourned('adjourned', 'Adjourned'),
  partHeard('part_heard', 'Heard (part-heard)'),
  reserved('reserved', 'Reserved for orders'),
  interimGranted('interim_granted', 'Interim order granted'),
  interimRefused('interim_refused', 'Interim order refused'),
  noticeIssued('notice_issued', 'Notice issued'),
  counterFiled('counter_filed', 'Counter / reply filed'),
  finalHearing('final_hearing', 'Listed for final hearing'),
  disposed('disposed', 'Disposed / judgment'),
  notReached('not_reached', 'Not reached'),
  other('other', 'Other');

  const HearingOutcome(this.wire, this.label);

  final String wire;
  final String label;

  /// Reads a stored outcome: the wire value or the label (either side may
  /// have written either).
  static HearingOutcome? read(String raw) {
    final t = raw.trim().toLowerCase();
    for (final o in values) {
      if (o.wire == t || o.label.toLowerCase() == t) return o;
    }
    return null;
  }
}

/// Stored outcomes as the advocate reads them; unknown ones as they are.
String outcomeLabels(List<String> raw) => [for (final r in raw) HearingOutcome.read(r)?.label ?? r].join(', ');

/// What a journey row says under its title: where, the outcomes, the next date.
String eventDetailLine(MatterEvent e) {
  final hall = e.courtHall.trim();
  final parts = <String>[
    if (hall.isNotEmpty) RegExp(r'^\d+$').hasMatch(hall) ? 'Court Hall $hall' : hall,
    if (e.itemNo.isNotEmpty) 'item ${e.itemNo}',
    if (e.outcomes.isNotEmpty) outcomeLabels(e.outcomes),
    if (e.nextDate != null) 'next ${dayMonth(e.nextDate!)}',
  ];
  final detail = e.detail.trim();
  if (detail.isNotEmpty) parts.add(detail);
  return parts.join(' · ');
}
