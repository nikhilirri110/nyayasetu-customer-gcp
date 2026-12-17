import 'package:flutter/foundation.dart';

// Calendar clashes worth a lawyer's attention, ported from `findClashes` in
// lib/os/calendar.ts with the same rules and the same words:
//  - a hearing overlapping any other timed item of the same person,
//  - two hearings on the same morning or afternoon in different courts,
//  - a hearing or filing deadline on a weekend.

enum ClashKind { hearing, filing, deadline, task, event, busy }

/// What the clash rules need to know about one dated item.
@immutable
class ClashItem {
  const ClashItem({
    required this.id,
    required this.kind,
    required this.title,
    required this.start,
    this.end,
    this.allDay = false,
    this.court = '',
    this.person = '',
    this.status = '',
  });

  final String id;
  final ClashKind kind;
  final String title;

  /// The instant it starts (an all-day item holds its date at 12:00 UTC).
  final DateTime start;
  final DateTime? end;
  final bool allDay;
  final String court;

  /// Whose item (the firm view); empty for the person's own.
  final String person;
  final String status;
}

@immutable
class Clash {
  const Clash(this.a, this.b, this.reason);

  final String a;
  final String b;
  final String reason;

  @override
  bool operator ==(Object other) => other is Clash && other.a == a && other.b == b && other.reason == reason;

  @override
  int get hashCode => Object.hash(a, b, reason);

  @override
  String toString() => 'Clash($a, $b, $reason)';
}

DateTime _endOf(ClashItem i) =>
    i.end ?? (i.allDay ? i.start.add(const Duration(days: 1)) : i.start.add(Duration(hours: i.kind == ClashKind.hearing ? 2 : 1)));

/// Shifts a UTC instant into the zone the lawyer reads dates in. The phone's own
/// zone by default; tests pass a fixed offset.
DateTime _local(DateTime utc) => utc.toLocal();

/// The clashes among [items]. [inZone] gives an instant's wall-clock time in the
/// lawyer's zone (its `year`, `month`, `day`, `hour` and `weekday` are read), the
/// phone's own zone when omitted.
List<Clash> findClashes(List<ClashItem> items, {DateTime Function(DateTime utc)? inZone}) {
  final zone = inZone ?? _local;
  final out = <Clash>[];
  final seen = <String>{};
  void add(String a, String b, String reason) {
    final key = '${([a, b]..sort()).join('|')}$reason';
    if (seen.add(key)) out.add(Clash(a, b, reason));
  }

  bool differentCourts(ClashItem a, ClashItem b) =>
      a.court.isNotEmpty && b.court.isNotEmpty && a.court.trim().toLowerCase() != b.court.trim().toLowerCase();

  final timed = [for (final i in items) if (!i.allDay && i.kind != ClashKind.task && i.status != 'cancelled') i];
  final hearings = [for (final i in timed) if (i.kind == ClashKind.hearing) i];
  for (final h in hearings) {
    for (final o in timed) {
      if (o.id == h.id || o.person != h.person) continue;
      if (o.start.isBefore(_endOf(h)) && h.start.isBefore(_endOf(o))) {
        if (o.kind == ClashKind.hearing && differentCourts(h, o)) {
          add(h.id, o.id, 'Two hearings in different courts at the same time');
        } else {
          add(h.id, o.id, o.kind == ClashKind.hearing ? 'Two hearings overlap' : 'Hearing overlaps "${o.title}"');
        }
      }
    }
  }
  String half(DateTime t) {
    final z = zone(t.toUtc());
    return '${z.year}-${z.month}-${z.day}-${z.hour < 13 ? 'am' : 'pm'}';
  }

  for (var i = 0; i < hearings.length; i++) {
    for (var j = i + 1; j < hearings.length; j++) {
      final a = hearings[i], b = hearings[j];
      if (a.person != b.person || !differentCourts(a, b)) continue;
      if (half(a.start) == half(b.start)) add(a.id, b.id, 'Two hearings in different courts the same half day');
    }
  }
  for (final i in items) {
    if (i.kind != ClashKind.hearing && i.kind != ClashKind.filing) continue;
    // A date-only item is on its stored (UTC) date; a timed one on the day it falls in the zone.
    final wd = (i.allDay ? i.start.toUtc() : zone(i.start.toUtc())).weekday;
    if (wd == DateTime.saturday || wd == DateTime.sunday) {
      add(i.id, i.id, '${i.kind == ClashKind.hearing ? 'Hearing' : 'Filing deadline'} falls on a ${wd == DateTime.saturday ? 'Saturday' : 'Sunday'}');
    }
  }
  return out;
}

/// Ids of items that take part in a clash (a weekend clash names the item twice).
Set<String> clashIds(List<Clash> clashes) => {for (final c in clashes) ...[c.a, c.b]};
