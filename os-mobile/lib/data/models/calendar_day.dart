import 'package:flutter/foundation.dart';

/// A calendar date with no time and no zone.
///
/// All-day deadlines, tasks and events are stored at 12:00 UTC, and the web
/// shows the UTC date. Reading the date from the stored UTC instant (never
/// converting to the phone's zone) is what keeps "Oct 18" on Oct 18 everywhere.
@immutable
class CalendarDay implements Comparable<CalendarDay> {
  const CalendarDay(this.year, this.month, this.day);

  /// The UTC date of [instant]; null when [instant] is null.
  static CalendarDay? ofUtc(DateTime? instant) {
    if (instant == null) return null;
    final u = instant.toUtc();
    return CalendarDay(u.year, u.month, u.day);
  }

  /// Reads the date at the start of [raw] (`2026-10-18`, `2026-10-18 12:00:00.000Z`
  /// or `2026-10-18T12:00:00Z`) as written, with no zone conversion. Null when
  /// [raw] does not start with a real date. Use for text fields that hold a
  /// date, such as a brief's `for_date`.
  static CalendarDay? tryParse(Object? raw) {
    if (raw is! String) return null;
    final m = RegExp(r'^\s*(\d{4})-(\d{2})-(\d{2})(?!\d)').firstMatch(raw);
    if (m == null) return null;
    final y = int.parse(m[1]!), mo = int.parse(m[2]!), d = int.parse(m[3]!);
    // Rejects 2026-02-30 and 2026-13-01 instead of rolling them over.
    final check = DateTime.utc(y, mo, d);
    if (check.year != y || check.month != mo || check.day != d) return null;
    return CalendarDay(y, mo, d);
  }

  final int year;
  final int month;
  final int day;

  /// Midnight at the start of this day in the phone's zone, for building local
  /// calendar grids.
  DateTime toLocal() => DateTime(year, month, day);

  /// `2026-10-18`.
  String get iso => '${year.toString().padLeft(4, '0')}-${month.toString().padLeft(2, '0')}-${day.toString().padLeft(2, '0')}';

  @override
  int compareTo(CalendarDay other) => iso.compareTo(other.iso);

  @override
  bool operator ==(Object other) => other is CalendarDay && other.year == year && other.month == month && other.day == day;

  @override
  int get hashCode => Object.hash(year, month, day);

  @override
  String toString() => iso;
}

/// The date to show for a stamp: the UTC date when [allDay], else the phone's
/// local date.
CalendarDay? dayOf(DateTime? instant, {required bool allDay}) {
  if (instant == null) return null;
  if (allDay) return CalendarDay.ofUtc(instant);
  final l = instant.toLocal();
  return CalendarDay(l.year, l.month, l.day);
}

