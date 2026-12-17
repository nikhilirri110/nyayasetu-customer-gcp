import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' show TimeOfDay;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/cache/query_cache.dart';
import '../../core/lifecycle.dart';
import '../../core/me.dart';
import '../../core/session.dart';
import '../../data/clashes.dart';
import '../../data/models.dart';

// The calendar as one list, as `GET /api/os/calendar` serves it to the web
// (lib/os/calendar-server.ts): hearings and deadlines on the lawyer's matters,
// their open tasks, their own Google or Outlook events and, in a partner's
// firm view, colleagues' busy time. Clashes are worked out on the phone with
// the shared port of the web's rules (lib/data/clashes.dart), in the phone's
// own time zone.

typedef CalKind = ClashKind;

CalKind _kind(Object? raw) => switch (raw) {
  'hearing' => CalKind.hearing,
  'filing' => CalKind.filing,
  'task' => CalKind.task,
  'event' => CalKind.event,
  'busy' => CalKind.busy,
  _ => CalKind.deadline,
};

const kindLabels = {
  CalKind.hearing: 'Hearing',
  CalKind.filing: 'Filing',
  CalKind.deadline: 'Deadline',
  CalKind.task: 'Task',
  CalKind.event: 'Event',
  CalKind.busy: 'Busy',
};

/// The wall-clock reading of a UTC instant where the lawyer is.
typedef InZone = DateTime Function(DateTime utc);

DateTime phoneZone(DateTime utc) => utc.toLocal();

/// One thing on the calendar (`CalItem` in lib/os/calendar.ts).
@immutable
class CalItem {
  const CalItem({
    required this.id,
    required this.kind,
    required this.title,
    required this.startText,
    required this.start,
    this.end,
    this.allDay = false,
    this.matter = '',
    this.matterName = '',
    this.court = '',
    this.location = '',
    this.meetingUrl = '',
    this.webLink = '',
    this.unconfirmed = false,
    this.person = '',
    this.personName = '',
    this.suggestedMatter = '',
    this.status = '',
  });

  factory CalItem.fromJson(Map<String, dynamic> j) {
    String s(String k) => j[k] is String ? j[k] as String : '';
    final startText = s('start');
    return CalItem(
      id: s('id'),
      kind: _kind(j['kind']),
      title: s('title'),
      startText: startText,
      start: DateTime.tryParse(startText.replaceFirst(' ', 'T'))?.toUtc() ?? DateTime.fromMillisecondsSinceEpoch(0, isUtc: true),
      end: s('end').isEmpty ? null : DateTime.tryParse(s('end').replaceFirst(' ', 'T'))?.toUtc(),
      allDay: j['allDay'] == true,
      matter: s('matter'),
      matterName: s('matterName'),
      court: s('court'),
      location: s('location'),
      meetingUrl: s('meetingUrl'),
      webLink: s('webLink'),
      unconfirmed: j['unconfirmed'] == true,
      person: s('person'),
      personName: s('personName'),
      suggestedMatter: s('suggestedMatter'),
      status: s('status'),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'kind': kind.name,
    'title': title,
    'start': startText,
    if (end != null) 'end': end!.toIso8601String(),
    'allDay': allDay,
    'matter': matter,
    'matterName': matterName,
    'court': court,
    'location': location,
    'meetingUrl': meetingUrl,
    'webLink': webLink,
    'unconfirmed': unconfirmed,
    'person': person,
    'personName': personName,
    'suggestedMatter': suggestedMatter,
    'status': status,
  };

  /// `d:abc`, `t:abc`, `e:abc` or `b:abc`.
  final String id;
  final CalKind kind;
  final String title;

  /// The start as the server wrote it (an all-day item's date is read from here).
  final String startText;
  final DateTime start;
  final DateTime? end;
  final bool allDay;
  final String matter;
  final String matterName;
  final String court;
  final String location;
  final String meetingUrl;
  final String webLink;

  /// A date Lisa took from a document, email or note, not yet confirmed.
  final bool unconfirmed;
  final String person;
  final String personName;
  final String suggestedMatter;
  final String status;

  /// The record behind the item (`d:abc` -> `abc`).
  String get recordId => id.length > 2 ? id.substring(2) : id;

  /// A hearing, filing or deadline: a `deadlines` row.
  bool get isDate => kind == CalKind.hearing || kind == CalKind.filing || kind == CalKind.deadline;

  /// Met, missed or waived.
  bool get closed => status == 'met' || status == 'missed' || status == 'waived';

  /// The day it is on. An all-day item is on its stored date whatever the zone
  /// (it sits at 12:00 UTC, or 00:00 UTC on older rows); a timed one on the day
  /// it falls where the lawyer is.
  CalendarDay dayIn(InZone zone) {
    if (allDay) {
      final d = CalendarDay.tryParse(startText);
      if (d != null) return d;
    }
    final z = zone(start);
    return CalendarDay(z.year, z.month, z.day);
  }

  ClashItem toClash() =>
      ClashItem(id: id, kind: kind, title: title, start: start, end: end, allDay: allDay, court: court, person: person, status: status);
}

/// What the calendar shows for a range.
@immutable
class CalendarData {
  const CalendarData({this.items = const [], this.clashes = const [], this.connectedCalendar = true, this.connectionStatus = '', this.canWrite = false});

  final List<CalItem> items;
  final List<Clash> clashes;

  /// A Google or Outlook calendar is connected.
  final bool connectedCalendar;
  final String connectionStatus;

  /// The connection may add events ("Add to my calendar").
  final bool canWrite;

  Set<String> get clashing => clashIds(clashes);

  List<Clash> clashesOf(String id) => [for (final c in clashes) if (c.a == id || c.b == id) c];

  CalItem? byId(String id) {
    for (final i in items) {
      if (i.id == id) return i;
    }
    return null;
  }
}

/// Which calendar to load.
@immutable
class CalendarQuery {
  const CalendarQuery({required this.from, required this.days, this.firm = false, this.matter = ''});

  /// The first day shown (in the phone's zone).
  final CalendarDay from;
  final int days;

  /// The partner's firm view.
  final bool firm;

  /// One matter only; empty for all.
  final String matter;

  @override
  bool operator ==(Object other) => other is CalendarQuery && other.from == from && other.days == days && other.firm == firm && other.matter == matter;

  @override
  int get hashCode => Object.hash(from, days, firm, matter);
}

/// The clashes the calendar flags, by the web's rules: in the firm view only
/// the person's own items (and those with no person) are compared.
List<Clash> calendarClashes(List<CalItem> items, {required bool firm, required String me, InZone? inZone}) => findClashes(
  [
    for (final i in items)
      if (!firm || i.person.isEmpty || i.person == me) i.toClash(),
  ],
  inZone: inZone,
);

/// Days in order with what is on each, for [from] and the [days] after it.
List<(CalendarDay, List<CalItem>)> groupByDay(List<CalItem> items, {required CalendarDay from, required int days, InZone inZone = phoneZone}) {
  final last = _addDays(from, days - 1);
  final by = <CalendarDay, List<CalItem>>{};
  for (final i in items) {
    final d = i.dayIn(inZone);
    if (d.compareTo(from) < 0 || d.compareTo(last) > 0) continue;
    by.putIfAbsent(d, () => []).add(i);
  }
  final keys = by.keys.toList()..sort();
  return [
    for (final k in keys) (k, by[k]!..sort(byStart)),
  ];
}

/// All-day items first, then by start.
int byStart(CalItem a, CalItem b) {
  if (a.allDay != b.allDay) return a.allDay ? -1 : 1;
  return a.start.compareTo(b.start);
}

CalendarDay _addDays(CalendarDay d, int n) {
  final t = DateTime.utc(d.year, d.month, d.day + n);
  return CalendarDay(t.year, t.month, t.day);
}

CalendarDay addDays(CalendarDay d, int n) => _addDays(d, n);

/// Monday of the week [d] is in.
CalendarDay startOfWeek(CalendarDay d) => _addDays(d, -(DateTime.utc(d.year, d.month, d.day).weekday - 1));

/// The six weeks a month grid shows, starting on the Monday on or before the 1st.
CalendarDay monthGridStart(int year, int month) => startOfWeek(CalendarDay(year, month, 1));

/// The `due` to send for a new or moved date: the date itself for an all-day
/// one (the server stores it at 12:00 UTC), else the instant of [time] on [day]
/// where the lawyer is.
String deadlineDue(CalendarDay day, {TimeOfDay? time}) {
  if (time == null) return day.iso;
  return DateTime(day.year, day.month, day.day, time.hour, time.minute).toUtc().toIso8601String();
}

String _icsStamp(DateTime t) {
  final u = t.toUtc();
  String p(int n, [int w = 2]) => n.toString().padLeft(w, '0');
  return '${p(u.year, 4)}${p(u.month)}${p(u.day)}T${p(u.hour)}${p(u.minute)}${p(u.second)}Z';
}

String _icsDate(CalendarDay d) => d.iso.replaceAll('-', '');

String _icsText(String s) => s.replaceAll(r'\', r'\\').replaceAll(';', r'\;').replaceAll(',', r'\,').replaceAll(RegExp(r'\r?\n'), r'\n');

/// A one-event calendar file for [item], for the phone's own calendar. An
/// all-day date is a whole-day entry on its stored date (never shifted by the
/// zone); a timed one keeps its instant (an hour, two for a hearing, when it
/// has no end).
String icsFor(CalItem item, {required DateTime now}) {
  final lines = <String>[
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CouncilGPT//OS mobile//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:${item.id.replaceAll(':', '-')}@councilgpt',
    'DTSTAMP:${_icsStamp(now)}',
  ];
  if (item.allDay) {
    final day = CalendarDay.tryParse(item.startText) ?? CalendarDay.ofUtc(item.start)!;
    lines
      ..add('DTSTART;VALUE=DATE:${_icsDate(day)}')
      ..add('DTEND;VALUE=DATE:${_icsDate(_addDays(day, 1))}');
  } else {
    final end = item.end ?? item.start.add(Duration(hours: item.kind == CalKind.hearing ? 2 : 1));
    lines
      ..add('DTSTART:${_icsStamp(item.start)}')
      ..add('DTEND:${_icsStamp(end)}');
  }
  final title = item.matterName.isEmpty ? item.title : '${item.title} (${item.matterName})';
  lines.add('SUMMARY:${_icsText(title)}');
  final where = [item.court, item.location].where((s) => s.isNotEmpty).join(', ');
  if (where.isNotEmpty) lines.add('LOCATION:${_icsText(where)}');
  lines
    ..add('END:VEVENT')
    ..add('END:VCALENDAR');
  return '${lines.map(foldIcsLine).join('\r\n')}\r\n';
}

/// Folds a calendar line longer than 75 octets (RFC 5545 section 3.1): CRLF and
/// a space before each further piece, never splitting a UTF-8 character.
String foldIcsLine(String line) {
  if (utf8.encode(line).length <= 75) return line;
  final out = StringBuffer();
  var used = 0;
  var limit = 75;
  for (final rune in line.runes) {
    final ch = String.fromCharCode(rune);
    final n = utf8.encode(ch).length;
    if (used + n > limit) {
      out.write('\r\n ');
      used = 0;
      // The leading space counts toward the next line's 75.
      limit = 74;
    }
    out.write(ch);
    used += n;
  }
  return out.toString();
}

/// The calendar for one query: cache first (so it opens offline), then the
/// server. A refetch that fails keeps what is on screen; the connection banner
/// says why. Reloads when the app comes back to the front.
final calendarProvider = FutureProvider.autoDispose.family<CalendarData, CalendarQuery>((ref, q) async {
  ref.watch(liveRefreshProvider);
  final api = ref.watch(osApiProvider);
  final me = ref.watch(meProvider.select((u) => u?.id ?? ''));
  final from = q.from.toLocal();
  final to = DateTime(q.from.year, q.from.month, q.from.day + q.days);
  final query = {
    'from': from.toUtc().toIso8601String(),
    'to': to.toUtc().toIso8601String(),
    'view': q.firm ? 'firm' : 'mine',
    // The server widens all-day rows by a day either side of the range; the
    // phone keeps only the days it shows, by date (see `groupByDay`).
    'tz': 'UTC',
    if (q.matter.isNotEmpty) 'matter': q.matter,
  };
  final cacheKey = jsonEncode(['calendar', api.baseUrl, me, query['from'], query['to'], query['view'], q.matter]);
  CalendarData parse(Map<String, dynamic> json) {
    final items = [
      for (final i in (json['items'] is List ? json['items'] as List : const []))
        if (i is Map<String, dynamic>) CalItem.fromJson(i),
    ];
    final connected = json['connected'] is Map ? json['connected'] as Map : const {};
    return CalendarData(
      items: items,
      clashes: calendarClashes(items, firm: q.firm, me: me),
      connectedCalendar: connected['calendar'] != false,
      connectionStatus: connected['status'] is String ? connected['status'] as String : '',
      canWrite: connected['write'] == true,
    );
  }

  final mark = ref.read(connectivityProvider.notifier).mark;
  try {
    final json = await api.get<Map<String, dynamic>>('/calendar', query: query);
    ref.read(connectivityProvider.notifier).reportReachable(true);
    unawaited(_cacheWrite(ref, cacheKey, json));
    return parse(json);
  } on ApiError catch (e) {
    if (e.isNetwork) {
      ref.read(connectivityProvider.notifier).reportReachable(false, since: mark);
      final saved = await _cacheRead(ref, cacheKey);
      if (saved != null) return parse(saved);
    }
    rethrow;
  }
  // No automatic retry: coming back online, returning to the app, pull to
  // refresh, the minute tick and "Try again" each load it again.
}, retry: (_, _) => null);

Future<void> _cacheWrite(Ref ref, String key, Map<String, dynamic> json) async {
  try {
    final cache = ref.read(queryCacheProvider);
    if (ref.read(sessionProvider).isUsable) await cache.write(key, [json], epoch: cache.epoch);
  } catch (_) {
    // A phone that cannot save just has nothing for offline next time.
  }
}

Future<Map<String, dynamic>?> _cacheRead(Ref ref, String key) async {
  try {
    final rows = await ref.read(queryCacheProvider).read(key);
    return rows == null || rows.isEmpty ? null : rows.first;
  } catch (_) {
    return null;
  }
}

/// The writes the calendar makes, through `/api/os/*`.
final calendarActionsProvider = Provider<CalendarActions>((ref) => CalendarActions(ref.read(osApiProvider)));

class CalendarActions {
  CalendarActions(this._api);

  final OsApi _api;

  /// `POST /api/os/deadlines`: a hearing or date added by the lawyer (confirmed from the start).
  Future<void> addDate({required String matter, required String kind, required String title, required String due, required bool allDay, String court = ''}) =>
      _api.post<Object?>('/deadlines', {'matter': matter, 'kind': kind, 'title': title, 'due': due, 'court': court, 'all_day': allDay});

  /// `PATCH /api/os/deadlines/:id`: confirm, met, missed, reopen, or edit with a new `due`.
  Future<void> deadline(String id, String action, {String? due}) =>
      _api.patch<Object?>('/deadlines/${Uri.encodeComponent(id)}', {'action': action, 'due': ?due});

  /// `POST /api/os/deadlines/:id/calendar`: into the lawyer's connected Google or Outlook calendar.
  Future<String> addToConnectedCalendar(String id) async {
    final r = await _api.post<Object?>('/deadlines/${Uri.encodeComponent(id)}/calendar', const <String, Object>{});
    return r is Map && r['url'] is String ? r['url'] as String : '';
  }

  Future<void> taskDone(String id) => _api.patch<Object?>('/tasks/${Uri.encodeComponent(id)}', {'status': 'done'});

  Future<void> approveProposal(String id) => _api.post<Object?>('/proposals/${Uri.encodeComponent(id)}', {'action': 'approve'});
}
