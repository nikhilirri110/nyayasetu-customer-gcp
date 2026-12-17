import 'package:councilgpt_os/features/matter_tabs/activity_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/closure_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/court_tab.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../app/app_rig.dart' show firmJson;
import '../app_fonts.dart';
import 'matter_tabs_rig.dart';

Map<String, dynamic> _date(String id, String title, {String kind = 'hearing', String status = 'open', String due = '2026-10-21 10:30:00.000Z', bool allDay = false, String origin = 'manual', String court = ''}) => {
  'id': id,
  'collectionName': 'deadlines',
  'matter': 'm1',
  'title': title,
  'kind': kind,
  'status': status,
  'due': due,
  'all_day': allDay,
  'origin': origin,
  'court': court,
};

Map<String, dynamic> _event(String id, String type, String summary, {String actor = 'user', String label = 'Jordan Smith', String created = '2026-10-18 08:00:00.000Z', double cost = 0}) => {
  'id': id,
  'collectionName': 'events',
  'matter': 'm1',
  'type': type,
  'summary': summary,
  'actor_type': actor,
  'actor_label': label,
  'created': created,
  'cost_usd': cost,
  'hash': 'a1b2c3d4e5f6a7b8c9d0',
};

Map<String, dynamic> _firm({bool hearing = true, bool closure = true}) {
  final f = firmJson(calendar: true);
  final policy = (f['settings'] as Map)['model_policy'] as Map;
  policy['hearing_capture'] = hearing;
  policy['closure_workflow'] = closure;
  return f;
}

Map<String, Object?> _closure({Map<String, dynamic>? state, bool ready = false, bool openDates = true, bool billing = false}) => {
  'state': state,
  'checks': [
    {'key': 'deadlines', 'label': 'No open hearings or deadlines', 'auto': true, 'ok': !openDates, 'detail': openDates ? '1 date is still open: mark each met, missed or waived' : null},
    {'key': 'billing', 'label': 'Billing reconciled and final invoice issued', 'auto': false, 'ok': billing},
  ],
  'ready': ready,
  'can_close': true,
};

void main() {
  setUpAll(loadAppFonts);

  group('Court', () {
    testWidgets('hearings show where Lisa got them; the bundle and the date actions go to the server', (tester) async {
      final rig = TabRig(
        firm: _firm(),
        lists: {
          'deadlines': [
            _date('d1', 'Arguments on interim relief', court: 'Court 4', origin: 'hearing_note'),
            _date('d2', 'File the reply', kind: 'filing', due: '2026-10-25 12:00:00.000Z', allDay: true),
            _date('d0', 'First hearing', status: 'met', due: '2026-09-01 10:00:00.000Z'),
          ],
        },
      );
      await pumpTab(tester, rig, const CourtTab(matterId: 'm1'));
      expect(find.text('Arguments on interim relief'), findsOneWidget);
      expect(find.text('Unconfirmed'), findsOneWidget);
      expect(find.textContaining('Court 4'), findsOneWidget);
      expect(find.textContaining('Sun, Oct 25, 2026'), findsOneWidget, reason: 'an all-day date shows its own day');
      expect(find.text('First hearing'), findsNothing, reason: 'past dates are folded away');

      await tester.tap(find.text('Prepare hearing bundle'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.path, '/api/os/matters/m1/hearing-prep');
      expect(rig.writes.last.body, {'hearing': 'd1'});

      await tester.tap(find.byTooltip('More for Arguments on interim relief'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirm the date'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.method, 'PATCH');
      expect(rig.writes.last.path, '/api/os/deadlines/d1');
      expect(rig.writes.last.body, {'action': 'confirm'});

      await tester.tap(find.text('Show past and closed (1)'));
      await tester.pumpAndSettle();
      expect(find.text('First hearing'), findsOneWidget);
    });

    testWidgets('a bundle Lisa finished opens; one still being prepared says so', (tester) async {
      await pumpTab(
        tester,
        TabRig(
          firm: _firm(),
          lists: {
            'deadlines': [_date('d1', 'Arguments on interim relief'), _date('d2', 'Final hearing', due: '2026-10-30 10:00:00.000Z')],
            'lisa_jobs': [
              {'id': 'j1', 'collectionName': 'lisa_jobs', 'matter': 'm1', 'kind': 'hearing_prep', 'ref': 'd1', 'status': 'done', 'output': {'work_product': 'w5'}},
              {'id': 'j2', 'collectionName': 'lisa_jobs', 'matter': 'm1', 'kind': 'hearing_prep', 'ref': 'd2', 'status': 'running'},
            ],
          },
        ),
        const CourtTab(matterId: 'm1'),
      );
      expect(find.text('Bundle ready'), findsOneWidget);
      expect(find.text('Lisa is preparing the bundle'), findsOneWidget);
      // As the web: a finished bundle can be prepared again; one in progress cannot.
      expect(find.text('Prepare the bundle again'), findsOneWidget);
      expect(find.text('Prepare hearing bundle'), findsNothing);
    });

    testWidgets('hearing notes save the text, the day and the hearing', (tester) async {
      final rig = TabRig(
        firm: _firm(),
        lists: {
          'deadlines': [_date('d1', 'Arguments on interim relief')],
          'hearing_notes': [
            {
              'id': 'n1',
              'collectionName': 'hearing_notes',
              'matter': 'm1',
              'text': 'Adjourned to 4 November.',
              'held_on': '2026-10-10 12:00:00.000Z',
              'status': 'extracted',
              'extracted': {
                'outcome': 'Adjourned; reply due in a week.',
                'proposals': 2,
                'directions': [
                  {'text': 'File the reply by 17 October'},
                ],
              },
            },
          ],
        },
      );
      await pumpTab(tester, rig, const CourtTab(matterId: 'm1'));
      expect(find.text('Adjourned; reply due in a week.'), findsOneWidget);
      expect(find.text('2 proposed updates'), findsOneWidget);
      expect(find.text('File the reply by 17 October'), findsOneWidget);

      final save = find.widgetWithText(FilledButton, 'Save and extract');
      await tester.enterText(find.byType(TextField), 'Too short');
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(save).onPressed, isNull, reason: 'ten characters at least');
      await tester.enterText(find.byType(TextField), 'Interim relief granted. Next date 4 November.');
      await tester.pumpAndSettle();
      await reveal(tester, save);
      expect(rig.writes.single.path, '/api/os/matters/m1/hearing-notes');
      expect(rig.writes.single.body, {'text': 'Interim relief granted. Next date 4 November.', 'held_on': '2026-10-18', 'hearing': '', 'origin': 'typed'});
    });

    testWidgets('without the hearing notes switch there is no composer', (tester) async {
      await pumpTab(tester, TabRig(firm: _firm(hearing: false)), const CourtTab(matterId: 'm1'));
      expect(find.text('No upcoming hearings or dates.'), findsOneWidget);
      expect(find.text('Save and extract'), findsNothing);
    });
  });

  testWidgets('a bundle job that finished with no document says so plainly', (tester) async {
    await pumpTab(
      tester,
      TabRig(
        firm: _firm(),
        lists: {
          'deadlines': [_date('d1', 'Arguments on interim relief')],
          'lisa_jobs': [
            {'id': 'j1', 'collectionName': 'lisa_jobs', 'matter': 'm1', 'kind': 'hearing_prep', 'ref': 'd1', 'status': 'done', 'output': <String, Object>{}},
          ],
        },
      ),
      const CourtTab(matterId: 'm1'),
    );
    expect(find.text('Bundle ready'), findsNothing);
    expect(find.text('Lisa finished, but no bundle came of it. Prepare it again.'), findsOneWidget);
    expect(find.text('Prepare the bundle again'), findsOneWidget);
  });

  group('Activity', () {
    final events = [
      _event('e1', 'plan.approved', 'Approved Lisa’s plan'),
      _event('e2', 'model.call', 'Read the supply agreement · anthropic/claude-x', actor: 'lisa', label: 'Lisa', cost: 0.02),
      _event('e3', 'source.added', 'Added 3 documents', actor: 'lisa', label: 'Lisa'),
    ];

    testWidgets('a partner sees the firm chain verified, filters, and the trail exported to the share sheet', (tester) async {
      final rig = TabRig(
        lists: {'events': events},
        api: (req) async {
          if (req.url.path == '/api/os/audit-verify') return jsonResponse({'events': 1204, 'tampered': 0, 'orphaned': 0, 'ok': true});
          return http.Response('at,actor\n', 200, headers: {'content-type': 'text/csv', 'content-disposition': 'attachment; filename="23-0412-audit-trail.csv"'});
        },
      );
      await pumpTab(tester, rig, const ActivityTab(matterId: 'm1'));
      expect(find.text('Chain verified · 1,204 firm events'), findsOneWidget);
      expect(find.text('Read the supply agreement'), findsNothing, reason: 'the model name is left out of the line');
      expect(find.textContaining('Read the supply agreement'), findsOneWidget);
      expect(find.text('a1b2c3d4e5'), findsNWidgets(3));

      await tester.tap(find.text('Policy and approvals 1'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Approved Lisa’s plan'), findsOneWidget);
      expect(find.textContaining('Added 3 documents'), findsNothing);

      await tester.tap(find.text('Export CSV'));
      await settleIo(tester, until: () => rig.shared.isNotEmpty);
      expect(rig.shared.single.$2, '23-0412-audit-trail.csv');
      expect(rig.sent.last.path, '/api/os/matters/m1/audit');
      expect(rig.sent.last.query, {'format': 'csv'});
    });

    testWidgets('a summary that already names its actor does not name them twice', (tester) async {
      await pumpTab(
        tester,
        TabRig(lists: {'events': [_event('e9', 'judgment.reopened', 'Jordan Smith reopened “R-01”')]}, api: (req) async => jsonResponse({'ok': true, 'events': 1})),
        const ActivityTab(matterId: 'm1'),
      );
      expect(find.textContaining('Jordan Smith reopened “R-01”'), findsOneWidget);
      expect(find.textContaining('Jordan Smith Jordan Smith'), findsNothing);
    });

    testWidgets('a long trail is built as it scrolls, not all at once', (tester) async {
      final many = [for (var i = 0; i < 500; i++) _event('e$i', 'source.added', 'Event number $i', created: '2026-10-18 08:00:00.000Z')];
      await pumpTab(tester, TabRig(lists: {'events': many}, api: (req) async => jsonResponse({'ok': true, 'events': 500})), const ActivityTab(matterId: 'm1'));
      final built = find.textContaining('Event number', skipOffstage: false).evaluate().length;
      expect(built, greaterThan(0));
      expect(built, lessThan(60), reason: 'only the rows near the screen exist');
    });

    testWidgets('an associate checks this matter’s chain; a broken chain says so', (tester) async {
      final rig = TabRig(
        role: 'associate',
        lists: {'events': events},
        api: (req) async => jsonResponse({'events': 3, 'integrity': '1 event(s) failed verification'}),
      );
      await pumpTab(tester, rig, const ActivityTab(matterId: 'm1'));
      expect(rig.sent.first.path, '/api/os/matters/m1/audit');
      expect(rig.sent.first.query, {'format': 'json'});
      expect(find.text('1 event(s) failed verification'), findsOneWidget);
    });
  });

  group('Closure', () {
    testWidgets('the checklist ticks through the server, and closing asks first', (tester) async {
      final rig = TabRig(
        firm: _firm(),
        api: (req) async => req.method == 'GET' ? jsonResponse(_closure(state: {'status': 'checklist', 'checks': {}}, ready: true, openDates: false)) : jsonResponse({'ok': true}),
      );
      await pumpTab(tester, rig, const ClosureTab(matterId: 'm1'));
      expect(find.text('Billing reconciled and final invoice issued'), findsOneWidget);
      await tester.tap(find.text('Billing reconciled and final invoice issued'));
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {
        'action': 'check',
        'checks': {'billing': true},
      });

      await reveal(tester, find.widgetWithText(FilledButton, 'Close matter'));
      expect(find.text('Close Project Helsinki?'), findsOneWidget);
      expect(rig.writes.where((w) => (w.body as Map)['action'] == 'close'), isEmpty, reason: 'nothing closes before the confirmation');
      await tester.tap(find.widgetWithText(FilledButton, 'Close matter').last);
      await tester.pumpAndSettle();
      expect(rig.writes.last.body, {'action': 'close', 'waive': false, 'note': ''});
    });

    testWidgets('open items can be waived only with a reason', (tester) async {
      final rig = TabRig(firm: _firm(), api: (req) async => req.method == 'GET' ? jsonResponse(_closure(state: {'status': 'checklist'}, billing: true)) : jsonResponse({'ok': true}));
      await pumpTab(tester, rig, const ClosureTab(matterId: 'm1'));
      final close = find.widgetWithText(FilledButton, 'Close matter');
      expect(tester.widget<FilledButton>(close).onPressed, isNull);
      await reveal(tester, find.text('Close with open items (say why below)'));
      expect(tester.widget<FilledButton>(close).onPressed, isNull, reason: 'a waiver needs its reason');
      await tester.enterText(find.widgetWithText(TextField, 'Why these items can stay open'), 'The hearing date is the client’s to manage.');
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(close).onPressed, isNotNull);
    });

    testWidgets('an associate who is not the responsible partner cannot close', (tester) async {
      final rig = TabRig(role: 'associate', firm: _firm(), api: (req) async => jsonResponse({..._closure(), 'can_close': false}));
      rig.matter = matterRecord(partner: 'someone-else');
      await pumpTab(tester, rig, const ClosureTab(matterId: 'm1'));
      expect(find.text('Start closing'), findsNothing);
      expect(find.text('A partner or admin on the matter can close it.'), findsOneWidget);
    });

  });
}
