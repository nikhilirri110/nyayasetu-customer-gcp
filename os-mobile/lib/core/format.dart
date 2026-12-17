// Dates, times and money, written the way lib/os/format.ts writes them so a
// number reads the same on the phone and on the web.

import '../data/models/calendar_day.dart';

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// A PocketBase timestamp (`2026-10-18 15:45:00.000Z`) as a [DateTime]; null when empty or unreadable.
DateTime? pbDate(String? s) {
  if (s == null || s.isEmpty) return null;
  return DateTime.tryParse(s.replaceFirst(' ', 'T'));
}

String _mdy(DateTime d) => '${_months[d.month - 1]} ${d.day}, ${d.year}';

/// "just now", "5 mins ago", "2 hours ago", "3 days ago", "in 5 mins", then a date after 30 days.
String relTime(String? s, {DateTime? now}) => relTimeAt(pbDate(s), now: now);

/// [relTime] for a time already read.
String relTimeAt(DateTime? d, {DateTime? now}) {
  if (d == null) return '';
  final diff = ((now ?? DateTime.now()).millisecondsSinceEpoch - d.millisecondsSinceEpoch) / 1000;
  final abs = diff.abs();
  final fut = diff < 0;
  String f(int n, String u) => '${fut ? 'in ' : ''}$n $u${n == 1 ? '' : 's'}${fut ? '' : ' ago'}';
  if (abs < 45) return fut ? 'in a moment' : 'just now';
  if (abs < 3600) return f((abs / 60).round(), 'min');
  if (abs < 86400) return f((abs / 3600).round(), 'hour');
  if (abs < 86400 * 30) return f((abs / 86400).round(), 'day');
  return _mdy(d.toLocal());
}

/// For something that already happened: a server clock a little ahead of the phone must not read "in a moment".
String ago(String? s, {DateTime? now}) => agoAt(pbDate(s), now: now);

/// [ago] for a time already read.
String agoAt(DateTime? d, {DateTime? now}) {
  final r = relTimeAt(d, now: now);
  return r.startsWith('in ') ? 'just now' : r;
}

/// The short time in a list's trailing column: "now", "8 m", "8 h", "3 d",
/// then the day: "18 Oct" with [dayFirst] (the India site's en-IN order),
/// "Oct 18" otherwise, and the year too when it is not this year. A time a
/// little in the future (the server's clock ahead of the phone's) is "now".
String compactAgo(DateTime? d, {DateTime? now, bool dayFirst = false}) {
  if (d == null) return '';
  final at = now ?? DateTime.now();
  final secs = at.difference(d).inSeconds;
  if (secs < 60) return 'now';
  if (secs < 3600) return '${secs ~/ 60} m';
  if (secs < 86400) return '${secs ~/ 3600} h';
  if (secs < 86400 * 7) return '${secs ~/ 86400} d';
  return dayMonth(d.toLocal(), dayFirst: dayFirst, year: d.toLocal().year != at.toLocal().year);
}

/// "18 Oct" ([dayFirst], en-IN) or "Oct 18" (en-US); with [year], "18 Oct 2025" or "Oct 18, 2025".
String dayMonth(DateTime d, {bool dayFirst = false, bool year = false}) {
  final m = _months[d.month - 1];
  if (dayFirst) return year ? '${d.day} $m ${d.year}' : '${d.day} $m';
  return year ? '$m ${d.day}, ${d.year}' : '$m ${d.day}';
}

/// "Oct 18, 2026" (the UTC date, as on the web).
String shortDate(String? s) {
  final d = pbDate(s);
  return d == null ? '' : _mdy(d.toUtc());
}

/// [shortDate] for a time already read.
String shortDateAt(DateTime? d) => d == null ? '' : _mdy(d.toUtc());

/// "Oct 18, 3:45 PM" in the phone's time zone.
String dateTime(String? s) {
  final d = pbDate(s)?.toLocal();
  if (d == null) return '';
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  final m = d.minute.toString().padLeft(2, '0');
  return '${_months[d.month - 1]} ${d.day}, $h:$m ${d.hour < 12 ? 'AM' : 'PM'}';
}

/// "$0.042" under a dollar, "$12.50" above.
String usd(num? n) {
  final v = (n == null || n.isNaN) ? 0.0 : n.toDouble();
  return v < 1 ? '\$${v.toStringAsFixed(3)}' : '\$${v.toStringAsFixed(2)}';
}

/// "512 B", "340 KB", "2.4 MB", "48 MB".
String fileSize(int? n) {
  final v = n ?? 0;
  if (v < 1024) return '$v B';
  if (v < 1024 * 1024) return '${(v / 1024).round()} KB';
  return '${(v / (1024 * 1024)).toStringAsFixed(v < 10 * 1024 * 1024 ? 1 : 0)} MB';
}

const _monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const _weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/// "3:45 PM" in the phone's time zone.
String clockTime(DateTime t) {
  final d = t.toLocal();
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  return '$h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

/// "Sunday, October 18": the long date under a greeting.
String longDay(DateTime t) {
  final d = t.toLocal();
  return '${_weekdayNames[d.weekday - 1]}, ${_monthNames[d.month - 1]} ${d.day}';
}

/// "Sun, Oct 18" for a calendar day (no zone involved).
String shortDay(CalendarDay d) {
  final w = DateTime.utc(d.year, d.month, d.day).weekday;
  return '${_weekdayNames[w - 1].substring(0, 3)}, ${_months[d.month - 1]} ${d.day}';
}

/// "Oct 18, 2026" for a calendar day (no zone involved).
String calendarDayLabel(CalendarDay d) => '${_months[d.month - 1]} ${d.day}, ${d.year}';

/// "Oct" and "18" for a calendar day, for a date tile.
String monthAbbrev(CalendarDay d) => _months[d.month - 1];

/// "Mon 9:30 AM" in the phone's time zone.
String weekdayTime(DateTime t) => '${_weekdayNames[t.toLocal().weekday - 1].substring(0, 3)} ${clockTime(t)}';
