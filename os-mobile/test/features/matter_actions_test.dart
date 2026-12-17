import 'dart:async';

import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/features/matter_tabs/matter_actions.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:councilgpt_os/features/work/work_product_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';
import '../app_fonts.dart';
import 'matter_tabs_rig.dart';

/// The bar's actions and the archived banner, as the matter screen shows them.
const _header = Column(
  mainAxisSize: MainAxisSize.min,
  children: [
    Align(alignment: Alignment.topRight, child: MatterActionsButton(matterId: 'm1')),
    ArchivedBanner(matterId: 'm1'),
  ],
);

Future<List<String>> _offered(WidgetTester tester) async {
  await tester.tap(find.byTooltip('Matter actions'));
  await tester.pumpAndSettle();
  final labels = [
    for (final l in ['Export matter', 'Archive matter', 'Restore from the archive', 'Legal hold', 'Lift legal hold', 'Delete matter'])
      if (find.text(l).evaluate().isNotEmpty) l,
  ];
  await tester.tapAt(const Offset(10, 10));
  await tester.pumpAndSettle();
  return labels;
}

void main() {
  setUpAll(loadAppFonts);

  testWidgets('the matter actions are in the matter screen’s bar with the closure workflow off', (tester) async {
    final rig = await pumpApp(tester, matters: [matterRecord()], firmRecord: firmJson());
    rig.router.go('/matters/m1');
    await tester.pumpAndSettle();
    expect(find.byType(MatterScreen), findsOneWidget);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    expect(find.text('Export matter'), findsOneWidget);
    expect(find.text('Archive matter'), findsOneWidget);
    expect(find.text('Delete matter'), findsNothing, reason: 'deleting is for firm admins');
  });

  group('who is offered what', () {
    testWidgets('a partner: export and archive; no hold or delete', (tester) async {
      await pumpTab(tester, TabRig(), _header);
      expect(await _offered(tester), ['Export matter', 'Archive matter']);
    });

    testWidgets('a firm admin: everything', (tester) async {
      await pumpTab(tester, TabRig(role: 'admin'), _header);
      expect(await _offered(tester), ['Export matter', 'Archive matter', 'Legal hold', 'Delete matter']);
    });

    testWidgets('the responsible partner, whatever the role, may export and archive', (tester) async {
      await pumpTab(tester, TabRig(role: 'associate'), _header);
      expect(await _offered(tester), ['Export matter', 'Archive matter']);
    });

    testWidgets('an associate who is not the responsible partner has only Listen', (tester) async {
      final rig = TabRig(role: 'associate')..matter = matterRecord(partner: 'someone-else');
      await pumpTab(tester, rig, _header);
      await tester.tap(find.byTooltip('Matter actions'));
      await tester.pumpAndSettle();
      expect(find.text('Listen'), findsOneWidget);
      expect(find.text('Export matter'), findsNothing);
      expect(find.text('Delete matter'), findsNothing);
    });
  });

  testWidgets('archive asks first and says nothing is deleted', (tester) async {
    final rig = TabRig();
    await pumpTab(tester, rig, _header);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Archive matter'));
    await tester.pumpAndSettle();
    expect(find.text('Archive Project Helsinki?'), findsOneWidget);
    expect(find.textContaining('Nothing is deleted'), findsWidgets);
    expect(rig.writes, isEmpty);
    await tester.tap(find.widgetWithText(FilledButton, 'Archive matter'));
    await tester.pumpAndSettle();
    expect(rig.writes.single.method, 'PATCH');
    expect(rig.writes.single.path, '/api/os/matters/m1');
    expect(rig.writes.single.body, {'action': 'archive'});
  });

  testWidgets('an archived matter shows the banner, and Restore puts it back', (tester) async {
    final rig = TabRig()..matter = {...matterRecord(status: 'archived'), 'archived_at': '2026-10-01 09:00:00.000Z'};
    await pumpTab(tester, rig, _header);
    expect(find.text('Archived since Oct 1, 2026'), findsOneWidget);
    await tester.tap(find.text('Restore'));
    await tester.pumpAndSettle();
    expect(rig.writes.single.body, {'action': 'unarchive'});
    expect(find.text('Project Helsinki restored'), findsOneWidget);
  });

  testWidgets('someone who may not restore reads who can', (tester) async {
    final rig = TabRig(role: 'associate')..matter = matterRecord(status: 'archived', partner: 'someone-else');
    await pumpTab(tester, rig, _header);
    expect(find.textContaining('A partner or admin on the matter can restore it.'), findsOneWidget);
    expect(find.text('Restore'), findsNothing);
  });

  testWidgets('delete needs the matter’s name typed; on legal hold it is refused', (tester) async {
    final rig = TabRig(role: 'admin');
    await pumpTab(tester, rig, _header);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete matter'));
    await tester.pumpAndSettle();
    final confirm = find.widgetWithText(FilledButton, 'Delete matter');
    expect(tester.widget<FilledButton>(confirm).onPressed, isNull);
    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.autocorrect, isFalse, reason: 'the name is typed exactly');
    await tester.enterText(find.byType(TextField), 'project helsinki');
    await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(confirm).onPressed, isNotNull, reason: 'case and spacing do not matter');
    await tester.tap(confirm);
    await tester.pumpAndSettle();
    expect(rig.writes.single.path, '/api/os/data/matters/m1');
    expect(rig.writes.single.body, {'action': 'delete', 'confirm': 'project helsinki'});

    final held = TabRig(role: 'admin')..matter = matterRecord(hold: true);
    await pumpTab(tester, held, _header);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    expect(find.text('Lift legal hold'), findsOneWidget);
    await tester.tap(find.text('Delete matter'));
    await tester.pumpAndSettle();
    expect(find.text('This matter is on legal hold. Remove the hold first.'), findsOneWidget);
    expect(held.writes, isEmpty);
  });

  testWidgets('a deleted matter whose removal arrives before the reply still goes back to Matters, and says so', (tester) async {
    final live = StreamController<RecordModel>.broadcast();
    final reply = Completer<void>();
    final rig = await pumpApp(
      tester,
      role: 'admin',
      matters: [matterRecord()],
      api: (req) async {
        if (req.method == 'PATCH' && req.url.path == '/api/os/data/matters/m1') {
          // Realtime tells the screen first: the matter is gone.
          live.addError(ApiError.fromResponse(404, ''));
          await reply.future;
          return (200, {'ok': true});
        }
        return (404, {'error': 'no'});
      },
      liveRecordOverride: (q) => q.collection == 'matters' && q.id == 'm1'
          ? (() async* {
              yield RecordModel.fromJson(matterRecord());
              yield* live.stream;
            })()
          : null,
    );
    addTearDown(live.close);
    rig.router.go('/matters');
    await tester.pumpAndSettle();
    rig.router.push('/matters/m1');
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete matter'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Project Helsinki');
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Delete matter'));
    await tester.pumpAndSettle();
    // The screen already says the matter is gone; the actions button went with the old screen.
    expect(find.byTooltip('Matter actions'), findsNothing);
    reply.complete();
    await tester.pumpAndSettle();
    expect(rig.location, '/matters');
    expect(find.textContaining('Project Helsinki deleted.'), findsOneWidget);
  });

  testWidgets('legal hold takes an optional reason', (tester) async {
    final rig = TabRig(role: 'admin');
    await pumpTab(tester, rig, _header);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Legal hold'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Regulator request');
    await tester.tap(find.widgetWithText(FilledButton, 'Place hold'));
    await tester.pumpAndSettle();
    expect(rig.writes.single.body, {'action': 'hold', 'note': 'Regulator request'});
  });

  testWidgets('export starts from its sheet; a ready one downloads through a one-time link to the share sheet', (tester) async {
    final start = TabRig();
    await pumpTab(tester, start, _header);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Export matter'));
    await tester.pumpAndSettle();
    expect(find.textContaining('A zip with every document'), findsOneWidget);
    await tester.tap(find.text('Start export'));
    await tester.pumpAndSettle();
    expect(start.writes.single.path, '/api/os/data/exports');
    expect(start.writes.single.body, {'scope': 'matter', 'matter': 'm1'});

    final rig = TabRig(
      lists: {
        'data_exports': [
          {'id': 'x1', 'collectionName': 'data_exports', 'matter': 'm1', 'requested_by': 'u1', 'status': 'ready', 'size': 2048000, 'expires': '2026-10-20 12:00:00.000Z'},
        ],
      },
      api: (req) async {
        if (req.url.path.endsWith('/link')) return jsonResponse({'url': '/api/os/data/exports/x1/download?t=abc'});
        return http.Response('PK', 200, headers: {'content-type': 'application/zip', 'content-disposition': 'attachment; filename="23-0412-export.zip"'});
      },
    );
    await pumpTab(tester, rig, _header);
    await tester.tap(find.byTooltip('Matter actions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Export matter'));
    await tester.pumpAndSettle();
    expect(find.text('Start export'), findsNothing, reason: 'a ready export is downloaded, not started again');
    await tester.tap(find.textContaining('Download ('));
    await settleIo(tester, until: () => rig.shared.isNotEmpty);
    expect(rig.shared.single.$2, '23-0412-export.zip');
    expect(rig.sent.last.path, '/api/os/data/exports/x1/download');
    expect(rig.sent.last.query, {'t': 'abc'});
  });

  testWidgets('Back to the matter from its work product pops back to it, not a second copy', (tester) async {
    final rig = await pumpApp(
      tester,
      matters: [matterRecord()],
      lists: {
        'work_products': [
          {'id': 'w1', 'collectionName': 'work_products', 'matter': 'm1', 'kind': 'diligence_memo', 'title': 'Diligence memo', 'status': 'draft', 'version': 1, 'content': 'Text'},
        ],
      },
    );
    rig.router.go('/matters/m1?tab=work');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Diligence memo'));
    await tester.pumpAndSettle();
    expect(find.byType(WorkProductScreen), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Back to Project Helsinki'), 200, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.text('Back to Project Helsinki'));
    await tester.pumpAndSettle();
    expect(find.byType(WorkProductScreen), findsNothing);
    expect(find.byType(MatterScreen, skipOffstage: false), findsOneWidget);
    expect(rig.location, '/matters/m1?tab=work');
  });
}
