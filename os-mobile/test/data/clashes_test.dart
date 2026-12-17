import 'package:councilgpt_os/data/clashes.dart';
import 'package:flutter_test/flutter_test.dart';

// The cases of `calendar clashes` in the web's __tests__/lawyer-workflow.test.ts,
// plus the rules it does not exercise.

ClashItem item({
  String id = 'x',
  ClashKind kind = ClashKind.event,
  String title = 'x',
  String start = '2026-10-14T05:00:00.000Z',
  String? end,
  bool allDay = false,
  String court = '',
  String person = '',
  String status = '',
}) => ClashItem(id: id, kind: kind, title: title, start: DateTime.parse(start), end: end == null ? null : DateTime.parse(end), allDay: allDay, court: court, person: person, status: status);

/// Asia/Kolkata: UTC+5:30, no daylight saving.
DateTime kolkata(DateTime utc) => utc.add(const Duration(hours: 5, minutes: 30));

DateTime utcZone(DateTime utc) => utc;

void main() {
  test('flags a hearing that overlaps a meeting', () {
    final h = item(id: 'h', kind: ClashKind.hearing, title: 'Hearing', court: 'Delhi HC');
    final e = item(id: 'e', title: 'Client call', start: '2026-10-14T06:00:00.000Z', end: '2026-10-14T06:30:00.000Z');
    expect(findClashes([h, e], inZone: utcZone), [const Clash('h', 'e', 'Hearing overlaps "Client call"')]);
  });

  test('flags two hearings in different courts the same morning', () {
    final a = item(id: 'a', kind: ClashKind.hearing, start: '2026-10-14T04:00:00.000Z', court: 'Delhi HC');
    final b = item(id: 'b', kind: ClashKind.hearing, start: '2026-10-14T06:30:00.000Z', court: 'Saket District Court');
    final r = findClashes([a, b], inZone: kolkata);
    expect(r.map((c) => c.reason), contains('Two hearings in different courts the same half day'));
  });

  test('flags a hearing on a weekend, and ignores other people in the firm view', () {
    expect(
      findClashes([item(id: 's', kind: ClashKind.filing, allDay: true, start: '2026-10-17T00:00:00.000Z')], inZone: utcZone).first.reason,
      'Filing deadline falls on a Saturday',
    );
    final h = item(id: 'h', kind: ClashKind.hearing, person: 'u1');
    final busy = item(id: 'b', kind: ClashKind.busy, person: 'u2');
    expect(findClashes([h, busy], inZone: utcZone), isEmpty);
  });

  test('two hearings in different courts at the same time say so, and overlap in the same court', () {
    final a = item(id: 'a', kind: ClashKind.hearing, court: 'Delhi HC');
    final b = item(id: 'b', kind: ClashKind.hearing, start: '2026-10-14T05:30:00.000Z', court: ' delhi hc ');
    final c = item(id: 'c', kind: ClashKind.hearing, start: '2026-10-14T06:00:00.000Z', court: 'Bombay HC');
    final r = findClashes([a, b, c], inZone: utcZone);
    expect(r.where((x) => x.reason == 'Two hearings overlap').map((x) => {x.a, x.b}), [
      {'a', 'b'},
    ]);
    expect(r.where((x) => x.reason == 'Two hearings in different courts at the same time'), isNotEmpty);
    // Each pair is named once whichever way round it is found.
    expect(r.where((x) => {x.a, x.b}.containsAll({'a', 'b'})).length, 1);
  });

  test('a hearing runs two hours by default, other items one, and a cancelled item never clashes', () {
    final h = item(id: 'h', kind: ClashKind.hearing);
    final late = item(id: 'late', start: '2026-10-14T07:00:00.000Z');
    final just = item(id: 'just', start: '2026-10-14T06:59:00.000Z');
    expect(findClashes([h, late], inZone: utcZone), isEmpty);
    expect(findClashes([h, just], inZone: utcZone).single.b, 'just');
    expect(findClashes([h, item(id: 'c', status: 'cancelled', start: '2026-10-14T05:30:00.000Z')], inZone: utcZone), isEmpty);
  });

  test('all-day items and tasks never overlap a hearing', () {
    final h = item(id: 'h', kind: ClashKind.hearing);
    expect(findClashes([h, item(id: 'a', allDay: true), item(id: 't', kind: ClashKind.task)], inZone: utcZone), isEmpty);
  });

  test('a timed weekend hearing is judged in the lawyer\'s zone, a date-only one by its stored date', () {
    // Friday 22:00 UTC is already Saturday in Kolkata.
    final h = item(id: 'h', kind: ClashKind.hearing, start: '2026-10-16T22:00:00.000Z');
    expect(findClashes([h], inZone: kolkata).single.reason, 'Hearing falls on a Saturday');
    expect(findClashes([h], inZone: utcZone), isEmpty);
    final sunday = item(id: 'f', kind: ClashKind.filing, allDay: true, start: '2026-10-18T12:00:00.000Z');
    expect(findClashes([sunday], inZone: kolkata).single.reason, 'Filing deadline falls on a Sunday');
  });

  test('clashIds names both sides, once', () {
    expect(clashIds(const [Clash('a', 'b', 'x'), Clash('c', 'c', 'y')]), {'a', 'b', 'c'});
  });
}
