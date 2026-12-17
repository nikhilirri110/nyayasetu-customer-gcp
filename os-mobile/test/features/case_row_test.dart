import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/matters/case_row.dart';
import 'package:councilgpt_os/features/today/case_shortcuts.dart';
import 'package:councilgpt_os/ui/tone.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

Matter _m(String id, {String lisa = 'idle', String note = '', String status = 'active', Map<String, dynamic>? health}) => Matter.fromRecord(
  RecordModel.fromJson({'id': id, 'collectionName': 'matters', 'name': id, 'number': '1', 'status': status, 'lisa_state': lisa, 'lisa_note': note, 'health': ?health}),
);

void main() {
  const today = CalendarDay(2026, 10, 20);

  group('a case row says one thing on its right', () {
    test('what waits on the lawyer, in a word or two', () {
      expect(caseTrailing(_m('a', lisa: 'waiting', note: 'Plan ready for your review'), today)?.label, 'Plan ready');
      expect(caseTrailing(_m('a', lisa: 'waiting', note: 'Lisa has a question'), today)?.label, 'Your turn');
      expect(caseTrailing(_m('a', lisa: 'blocked'), today)?.tone, Tone.blocked);
      expect(caseTrailing(_m('a', lisa: 'running'), today)?.label, 'Working');
    });

    test('else the next date, in the site order, else the status, else nothing', () {
      final t = caseTrailing(_m('a', health: {'next_deadline': {'title': 'Hearing', 'due': '2026-11-05 12:00:00.000Z'}}), today);
      expect(t?.day, 'Nov 5');
      expect(caseTrailing(_m('a', status: 'on_hold'), today)?.label, 'On hold');
      expect(caseTrailing(_m('a'), today), isNull);
    });
  });

  test('Today offers the matters waiting on the lawyer first, then the most recent, four at most', () {
    final live = [_m('recent1'), _m('recent2'), _m('waits', lisa: 'waiting'), _m('recent3'), _m('blocked', lisa: 'blocked'), _m('recent4')];
    expect([for (final m in caseShortcuts(live, today)) m.id], ['waits', 'blocked', 'recent1', 'recent2']);
  });
}
