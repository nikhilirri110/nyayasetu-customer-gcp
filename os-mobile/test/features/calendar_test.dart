import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/core/files/opener.dart';
import 'package:councilgpt_os/features/calendar/calendar_item_sheet.dart';

import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/calendar/calendar_data.dart';
import 'package:councilgpt_os/features/calendar/calendar_screen.dart';
import 'package:councilgpt_os/features/calendar/calendar_widgets.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/today/today_data.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../app/app_rig.dart';

/// A fixed "now": Sunday Oct 18 2026, 3 PM UTC (a weekday-safe mid-afternoon in any US zone).
final _now = DateTime.utc(2026, 10, 18, 15);
final _clock = todayClockProvider.overrideWithValue(() => _now);

DateTime Function(DateTime) _zone(Duration offset) => (utc) {
  final t = utc.toUtc().add(offset);
  return DateTime(t.year, t.month, t.day, t.hour, t.minute);
};

Map<String, dynamic> _item(
  String id,
  String kind,
  String title,
  String start, {
  String? end,
  bool allDay = false,
  String matter = 'm1',
  String matterName = 'Project Helsinki',
  String court = '',
  bool unconfirmed = false,
  String status = 'open',
  String? person,
  String? meetingUrl,
}) => {
  'id': id,
  'kind': kind,
  'title': title,
  'start': start,
  'end': ?end,
  'allDay': allDay,
  'matter': matter,
  'matterName': matterName,
  'court': court,
  'unconfirmed': unconfirmed,
  'status': status,
  'person': ?person,
  'meetingUrl': ?meetingUrl,
};

Map<String, dynamic> _payload(List<Map<String, dynamic>> items, {bool calendar = true, bool write = false, String status = 'active'}) => {
  'items': items,
  'clashes': <Object>[],
  'connected': {'calendar': calendar, 'status': status, 'write': write},
};

/// Answers `/api/os/calendar` with [items]; every other call with ok.
Future<(int, Object)> Function(http.Request) _api(List<Map<String, dynamic>> items, {bool calendar = true}) =>
    (req) async => req.url.path == '/api/os/calendar' ? (200, _payload(items, calendar: calendar)) : (200, {'ok': true, 'id': 'new1'});

Future<AppRig> _open(WidgetTester tester, {List<Map<String, dynamic>> items = const [], String role = 'partner', bool dark = false, double textScale = 1, bool calendarOn = true, Future<(int, Object)> Function(http.Request)? api}) async {
  final rig = await pumpApp(
    tester,
    role: role,
    dark: dark,
    textScale: textScale,
    matters: [matterJson('m1', 'Project Helsinki'), matterJson('m2', 'Project Carnation', number: '22-1020')],
    firmRecord: firmJson(calendar: calendarOn),
    api: api ?? _api(items),
    overrides: [_clock],
  );
  rig.router.go('/calendar');
  await tester.pumpAndSettle();
  return rig;
}

void main() {
  group('Dates', () {
    test('all_day_dates_never_shift_timezone', () {
      final noon = CalItem.fromJson(_item('d:a', 'deadline', 'Reply brief due', '2026-10-23T12:00:00.000Z', allDay: true));
      // Rows from before the noon backfill sit at midnight UTC.
      final midnight = CalItem.fromJson(_item('d:b', 'filing', 'File the answer', '2026-10-23T00:00:00.000Z', allDay: true));
      final timed = CalItem.fromJson(_item('d:c', 'hearing', 'Status conference', '2026-10-23T02:00:00.000Z'));
      for (final offset in [const Duration(hours: -10), const Duration(hours: -4), Duration.zero, const Duration(hours: 5, minutes: 30), const Duration(hours: 14)]) {
        final zone = _zone(offset);
        expect(noon.dayIn(zone), const CalendarDay(2026, 10, 23), reason: 'noon row at $offset');
        expect(midnight.dayIn(zone), const CalendarDay(2026, 10, 23), reason: 'midnight row at $offset');
      }
      // A timed item is on the day it falls where the lawyer is.
      expect(timed.dayIn(_zone(const Duration(hours: -4))), const CalendarDay(2026, 10, 22));
      expect(timed.dayIn(_zone(const Duration(hours: 5, minutes: 30))), const CalendarDay(2026, 10, 23));

      // Adding an all-day date sends the date itself, never an instant.
      expect(deadlineDue(const CalendarDay(2026, 10, 23)), '2026-10-23');
      // A device calendar entry for it is a whole-day entry on the same date.
      final ics = icsFor(noon, now: _now);
      expect(ics, contains('DTSTART;VALUE=DATE:20261023'));
      expect(ics, contains('DTEND;VALUE=DATE:20261024'));
      expect(icsFor(timed, now: _now), contains('DTSTART:20261023T020000Z'));
    });

    testWidgets('an all-day date sits on its own day in the agenda', (tester) async {
      await _open(tester, items: [
        _item('d:a', 'deadline', 'Reply brief due', '2026-10-23T00:00:00.000Z', allDay: true),
        _item('d:b', 'hearing', 'Status conference', '2026-10-20T15:00:00.000Z', court: 'SDNY'),
      ]);
      expect(find.byType(CalendarScreen), findsOneWidget);
      final brief = tester.getTopLeft(find.text('Reply brief due')).dy;
      expect(tester.getTopLeft(find.text('Fri, Oct 23')).dy, lessThan(brief));
      expect(tester.getTopLeft(find.text('Tue, Oct 20')).dy, lessThan(tester.getTopLeft(find.text('Status conference')).dy));
      expect(find.text('All day'), findsOneWidget);
    });
  });

  group('Clashes', () {
    testWidgets('clashes_are_flagged', (tester) async {
      await _open(tester, items: [
        _item('d:h1', 'hearing', 'Motion to compel', '2026-10-20T15:00:00.000Z', court: 'SDNY'),
        _item('e:e1', 'event', 'Client call', '2026-10-20T15:30:00.000Z', end: '2026-10-20T16:00:00.000Z', matter: '', matterName: ''),
        _item('d:f1', 'filing', 'File the answer', '2026-10-24T12:00:00.000Z', allDay: true),
        _item('d:ok', 'deadline', 'Board minutes', '2026-10-21T12:00:00.000Z', allDay: true),
        // A met deadline still counts (the web's calendar counts every date that is not waived).
        _item('d:met', 'filing', 'Old filing', '2026-10-25T12:00:00.000Z', allDay: true, status: 'met'),
      ]);
      expect(find.textContaining('Hearing overlaps "Client call"'), findsOneWidget);
      expect(find.textContaining('Filing deadline falls on a Saturday'), findsOneWidget);
      expect(find.textContaining('Filing deadline falls on a Sunday'), findsOneWidget);
      // Each item that takes part says so; one that does not, does not.
      expect(clashLabelled(tester, 'Board minutes'), isFalse);
      expect(clashLabelled(tester, 'Motion to compel'), isTrue);

      // A clash line opens the item, which names the clash.
      await tester.tap(find.textContaining('Hearing overlaps "Client call"'));
      await tester.pumpAndSettle();
      expect(find.text('Motion to compel'), findsWidgets);
      expect(find.text('Hearing overlaps "Client call"'), findsWidgets);
    });
  });

  group('Calendar', () {
    testWidgets('add a date posts it to the matter', (tester) async {
      final rig = await _open(tester, items: const []);
      await tester.tap(find.byTooltip('Add a hearing or date'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose a matter'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Project Carnation').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Filing deadline'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'What'), 'File rejoinder');
      await tester.tap(find.widgetWithText(FilledButton, 'Add'));
      await tester.pumpAndSettle();
      final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(post.$2, '/api/os/deadlines');
      final body = jsonDecode(post.$3! as String) as Map<String, dynamic>;
      expect(body['matter'], 'm2');
      expect(body['kind'], 'filing');
      expect(body['title'], 'File rejoinder');
      expect(body['all_day'], isTrue);
      expect(body['due'], matches(RegExp(r'^\d{4}-\d{2}-\d{2}$')), reason: 'a date, never an instant');
      expect(find.text('Date added'), findsOneWidget);
    });

    testWidgets('confirm an unconfirmed date, and mark one met', (tester) async {
      final rig = await _open(tester, items: [
        _item('d:x1', 'deadline', 'Respond to the notice', '2026-10-22T12:00:00.000Z', allDay: true, unconfirmed: true),
      ]);
      expect(find.text('Unconfirmed'), findsOneWidget);
      await tester.tap(find.text('Respond to the notice'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Lisa took this date'), findsOneWidget);
      await tester.tap(find.text('Confirm date'));
      await tester.pumpAndSettle();
      final patch = rig.requests.singleWhere((r) => r.$1 == 'PATCH');
      expect(patch.$2, '/api/os/deadlines/x1');
      expect(jsonDecode(patch.$3! as String), {'action': 'confirm'});
      expect(find.text('Date confirmed'), findsOneWidget);
      // The calendar loads again after a change.
      expect(rig.requests.where((r) => r.$2 == '/api/os/calendar').length, greaterThanOrEqualTo(2));
    });

    testWidgets('a change that lands after the sheet was swiped away still reloads the calendar', (tester) async {
      final gate = Completer<void>();
      final items = [_item('d:x1', 'deadline', 'Respond to the notice', '2026-10-22T12:00:00.000Z', allDay: true, unconfirmed: true)];
      var loads = 0;
      await _open(tester, api: (req) async {
        if (req.url.path == '/api/os/calendar') {
          loads++;
          return (200, _payload(items));
        }
        await gate.future;
        return (200, {'ok': true});
      });
      await tester.tap(find.text('Respond to the notice'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirm date'));
      await tester.pump();
      // Swiped away while the confirmation is on its way.
      await tester.tapAt(const Offset(20, 40));
      await tester.pumpAndSettle();
      final before = loads;
      gate.complete();
      await tester.pumpAndSettle();
      expect(loads, before + 1);
    });

    testWidgets('a date goes into the phone calendar as a whole-day entry', (tester) async {
      final files = <String, String>{};
      final opened = <String>[];
      final rig = await pumpApp(
        tester,
        matters: [matterJson('m1', 'Project Helsinki')],
        firmRecord: firmJson(calendar: true),
        api: _api([_item('d:x1', 'filing', 'File the answer', '2026-10-22T12:00:00.000Z', allDay: true)]),
        overrides: [
          _clock,
          calendarFileWriterProvider.overrideWithValue((name, content) async {
            files['/tmp/$name'] = content;
            return '/tmp/$name';
          }),
          deviceCalendarProvider.overrideWithValue((path) async {
            opened.add(path);
            return OpenOutcome.opened;
          }),
        ],
      );
      rig.router.go('/calendar');
      await tester.pumpAndSettle();
      await tester.tap(find.text('File the answer'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add to phone calendar'));
      await tester.pumpAndSettle();
      expect(opened, ['/tmp/x1.ics']);
      final ics = files[opened.single]!;
      expect(ics, contains('DTSTART;VALUE=DATE:20261022'));
      expect(ics, contains('SUMMARY:File the answer (Project Helsinki)'));
      expect(rig.requests.where((r) => r.$1 != 'GET'), isEmpty, reason: 'nothing is sent to the server');
    });

    test('calendar file lines are folded at 75 octets without splitting a character', () {
      final long = CalItem.fromJson(_item('d:z', 'hearing', 'Hearing on the motion to compel production of the São Paulo subsidiary’s board minutes and ledgers', '2026-10-23T14:00:00.000Z', court: 'Southern District of New York, Courtroom 17B, 500 Pearl Street'));
      final ics = icsFor(long, now: _now);
      for (final line in ics.split('\r\n')) {
        expect(utf8.encode(line).length, lessThanOrEqualTo(75), reason: line);
      }
      // Unfolding (drop CRLF + space) gives back the whole line.
      final unfolded = ics.replaceAll('\r\n ', '');
      expect(unfolded, contains('SUMMARY:Hearing on the motion to compel production of the São Paulo subsidiary’s board minutes and ledgers (Project Helsinki)'));
      expect(foldIcsLine('SHORT:line'), 'SHORT:line');
    });

    testWidgets('a one-character title is pointed out, not replaced', (tester) async {
      final rig = await _open(tester, items: const []);
      await tester.tap(find.byTooltip('Add a hearing or date'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose a matter'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Project Helsinki').last);
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'What'), 'X');
      await tester.pumpAndSettle();
      expect(find.textContaining('Use at least 2 characters'), findsOneWidget);
      expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Add')).onPressed, isNull);
      await tester.enterText(find.widgetWithText(TextField, 'What'), 'Xa');
      await tester.pumpAndSettle();
      expect(find.textContaining('Use at least 2 characters'), findsNothing);
      await tester.tap(find.widgetWithText(FilledButton, 'Add'));
      await tester.pumpAndSettle();
      expect((jsonDecode(rig.requests.singleWhere((r) => r.$1 == 'POST').$3! as String) as Map)['title'], 'Xa');
    });

    testWidgets('the event link from "Add to my calendar" asks before leaving the app', (tester) async {
      await _open(tester, api: (req) async => req.url.path == '/api/os/calendar'
          ? (200, {..._payload([_item('d:x1', 'hearing', 'Status conference', '2026-10-20T15:00:00.000Z', court: 'SDNY')]), 'connected': {'calendar': true, 'status': 'active', 'write': true}})
          : (200, {'id': 'g1', 'url': 'https://calendar.google.com/event?eid=g1'}));
      await tester.tap(find.text('Status conference'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add to my calendar'));
      await tester.pumpAndSettle();
      expect(find.text('Open this link?'), findsOneWidget);
      expect(find.textContaining('calendar.google.com'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(find.text('Added to your calendar'), findsOneWidget);
    });

    testWidgets('the minute reload runs only while the calendar is on screen', (tester) async {
      final rig = await _open(tester, items: const []);
      bool ticking() => (tester.state(find.byType(CalendarScreen, skipOffstage: false)) as dynamic).ticking as bool;
      expect(ticking(), isTrue);
      rig.router.go('/today');
      await tester.pumpAndSettle();
      expect(ticking(), isFalse, reason: 'another tab is showing');
      rig.router.go('/calendar');
      await tester.pumpAndSettle();
      expect(ticking(), isTrue);
    });

    testWidgets('coming back to the calendar loads it again at once, not at the next minute', (tester) async {
      var calls = 0;
      final rig = await _open(tester, api: (req) async {
        if (req.url.path == '/api/os/calendar') calls++;
        return (200, _payload(const []));
      });
      final first = calls;
      rig.router.go('/today');
      await tester.pumpAndSettle();
      expect(calls, first, reason: 'nothing while away');
      rig.router.go('/calendar');
      await tester.pumpAndSettle();
      expect(calls, first + 1);
    });

    testWidgets('partners can switch to the firm view; associates cannot', (tester) async {
      final calls = <Uri>[];
      final rig = await _open(tester, api: (req) async {
        calls.add(req.url);
        return (200, _payload(const []));
      });
      expect(calls.last.queryParameters['view'], 'mine');
      await tester.tap(find.text('Firm'));
      await tester.pumpAndSettle();
      expect(calls.last.queryParameters['view'], 'firm');
      expect(rig.location, startsWith('/calendar'));
    });

    testWidgets('associates see only their own calendar', (tester) async {
      await _open(tester, role: 'associate', items: const []);
      expect(find.text('Firm'), findsNothing);
      expect(find.textContaining('Nothing on the calendar'), findsOneWidget);
    });

    testWidgets('month view marks days and lists the day picked', (tester) async {
      await _open(tester, items: [
        _item('d:h1', 'hearing', 'Motion to compel', '2026-10-20T15:00:00.000Z', court: 'SDNY'),
      ]);
      await tester.tap(find.text('Month'));
      await tester.pumpAndSettle();
      expect(find.text('October 2026'), findsOneWidget);
      await tester.tap(labelled(RegExp(r'^Tue, Oct 20, 1 item')));
      await tester.pumpAndSettle();
      expect(find.text('Motion to compel'), findsOneWidget);
      await tester.tap(find.text('Motion to compel'));
      await tester.pumpAndSettle();
      expect(find.text('SDNY'), findsOneWidget);
      await tester.tap(find.text('Open matter'));
      await tester.pumpAndSettle();
      expect(find.byType(MatterScreen), findsOneWidget);
    });

    testWidgets('no connected calendar says how to add one', (tester) async {
      await _open(tester, api: _api(const [], calendar: false));
      expect(find.textContaining('Connect Google or Outlook'), findsOneWidget);
    });

    testWidgets('with the calendar off for the firm it explains itself', (tester) async {
      await _open(tester, calendarOn: false);
      expect(find.text('The calendar is off for your firm'), findsOneWidget);
    });

    testWidgets('a failed load says so in place', (tester) async {
      await _open(tester, api: (req) async => (500, {'error': 'Calendar is down'}));
      expect(find.text("Couldn't load the calendar"), findsOneWidget);
    });

    for (final dark in [false, true]) {
      testWidgets('lays out at twice the text size (${dark ? 'dark' : 'light'})', (tester) async {
        await _open(tester, dark: dark, textScale: 2, items: [
          _item('d:h1', 'hearing', 'Hearing on the motion to compel discovery responses', '2026-10-20T15:00:00.000Z', court: 'Southern District of New York'),
          _item('e:e1', 'event', 'Client call with the general counsel', '2026-10-20T15:30:00.000Z', end: '2026-10-20T16:00:00.000Z', matter: '', matterName: '', meetingUrl: 'https://meet.example.com/x'),
          _item('d:x1', 'deadline', 'Respond to the notice', '2026-10-22T12:00:00.000Z', allDay: true, unconfirmed: true),
        ]);
        await tester.tap(find.text('Hearing on the motion to compel discovery responses'));
        await tester.pumpAndSettle();
        await tester.tapAt(const Offset(20, 60));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Month'));
        await tester.pumpAndSettle();
        expect(find.text('October 2026'), findsOneWidget);
      });
    }
  });
}

/// Whether the agenda row titled [title] is marked as part of a clash.
bool clashLabelled(WidgetTester tester, String title) {
  final row = find.ancestor(of: find.text(title), matching: find.byType(CalendarRow));
  return tester.widget<CalendarRow>(row.first).clash;
}
