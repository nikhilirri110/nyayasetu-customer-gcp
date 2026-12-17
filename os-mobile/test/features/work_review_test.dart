import 'package:councilgpt_os/features/matter_tabs/graph_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/review_tab.dart';
import 'package:councilgpt_os/features/matter_tabs/work_tab.dart';
import 'package:councilgpt_os/features/work/work_product_screen.dart';
import 'package:councilgpt_os/features/work/work_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../app_fonts.dart';
import 'matter_tabs_rig.dart';

Map<String, dynamic> _work(String id, String title, {String kind = 'diligence_memo', String status = 'draft', int version = 1, String content = '', Map<String, dynamic>? data, int total = 0, int verified = 0}) => {
  'id': id,
  'collectionName': 'work_products',
  'matter': 'm1',
  'kind': kind,
  'title': title,
  'status': status,
  'version': version,
  'content': content,
  'data': ?data,
  'citations_total': total,
  'citations_verified': verified,
  'author': 'lisa',
  'created': '2026-10-17 09:00:00.000Z',
  'updated': '2026-10-17 10:00:00.000Z',
};

final _grid = {
  'columns': [
    {'key': 'coc', 'question': 'Change of control triggers?', 'type': 'yes_no'},
    {'key': 'law', 'question': 'Governing law', 'type': 'text'},
  ],
  'rows': [
    {
      'source': 's1',
      'document': 'Supply Agreement',
      'counterparty': 'Nordvik AB',
      'cells': {
        'coc': {'answer': 'yes', 'evidence': 'e1', 'verified': true, 'locator': '§11.2'},
        'law': {'answer': 'England and Wales', 'evidence': 'e2', 'verified': false},
      },
    },
  ],
};

final _graph = {
  'id': 'g1',
  'collectionName': 'matter_graphs',
  'matter': 'm1',
  'status': 'ready',
  'built_at': '2026-10-17 09:00:00.000Z',
  'graph': {
    'headline': 'Nordvik sits at the centre of the consent chain.',
    'nodes': [
      {'id': 'o:nordvik', 'type': 'organization', 'label': 'Nordvik AB', 'summary': 'The target.', 'sources': ['s1'], 'centrality': 0.9},
      {'id': 'p:smith', 'type': 'person', 'label': 'Anna Lund', 'summary': 'Signed the supply agreement.', 'sources': ['s1'], 'centrality': 0.4},
    ],
    'edges': [
      {
        'id': 'x1',
        'source': 'p:smith',
        'target': 'o:nordvik',
        'kind': 'signed_for',
        'label': 'signed for',
        'weight': 1,
        'evidence': [
          {'source': 's1', 'quote': 'Signed by Anna Lund for Nordvik AB', 'start': 10, 'end': 40, 'verified': true},
        ],
      },
    ],
    'insights': [
      {'id': 'n1', 'kind': 'contradiction', 'title': 'Two signing dates', 'detail': 'The schedule and the cover page disagree.', 'nodes': ['o:nordvik'], 'weight': 'high'},
    ],
    'stats': {'entities': 2, 'relations': 1, 'documents': 1, 'verified_pct': 100},
  },
};

void main() {
  setUpAll(loadAppFonts);

  group('Work', () {
    testWidgets('the matter’s work product, current first, earlier versions under it', (tester) async {
      await pumpTab(
        tester,
        TabRig(
          lists: {
            'work_products': [
              _work('w2', 'Diligence memo', version: 2, total: 14, verified: 14),
              _work('w1', 'Diligence memo', status: 'superseded'),
            ],
          },
        ),
        const WorkTab(matterId: 'm1'),
      );
      expect(find.text('14/14 verified'), findsOneWidget);
      expect(find.textContaining(RegExp('earlier versions', caseSensitive: false)), findsOneWidget);
      expect(find.text('Diligence memo'), findsNWidgets(2));
    });

    testWidgets('no work product yet reads plainly', (tester) async {
      await pumpTab(tester, TabRig(), const WorkTab(matterId: 'm1'));
      expect(find.text('No work product yet'), findsOneWidget);
    });

    testWidgets('export_shares_file_with_server_name', (tester) async {
      final rig = TabRig(
        lists: {
          'work_products': [_work('w1', 'Diligence memo', content: '# Diligence memo\n\nThe supply agreement needs consent.')],
        },
        api: (req) async => http.Response(
          '%PDF-1.7 fake',
          200,
          headers: {'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="23-0412-Diligence-memo-v1.pdf"'},
        ),
      );
      await pumpTab(tester, rig, const WorkProductScreen(id: 'w1'));
      expect(find.text('The supply agreement needs consent.'), findsOneWidget);
      expect(find.text('Privileged & confidential'), findsOneWidget);

      await tester.tap(find.byTooltip('Export'));
      await tester.pumpAndSettle();
      // No table: no Excel or CSV.
      expect(find.text('Excel'), findsNothing);
      expect(find.text('Plain CSV'), findsNothing);
      await tester.tap(find.text('PDF'));
      await settleIo(tester, until: () => rig.shared.isNotEmpty);

      expect(rig.sent.single.path, '/api/os/work-products/w1');
      expect(rig.sent.single.query, {'format': 'pdf'});
      expect(rig.shared.single.$2, '23-0412-Diligence-memo-v1.pdf', reason: 'the file keeps the name the server gave it');
      expect(rig.shared.single.$1, endsWith('23-0412-Diligence-memo-v1.pdf'));
    });

    testWidgets('a refused export says why in the server\'s words and shares nothing', (tester) async {
      final rig = TabRig(
        lists: {
          'work_products': [_work('w1', 'Diligence memo', content: 'Text')],
        },
        api: (req) async => jsonResponse({'error': 'You are not on this matter team'}, 403),
      );
      await pumpTab(tester, rig, const WorkProductScreen(id: 'w1'));
      await tester.tap(find.byTooltip('Export'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Word'));
      await settleIo(tester, until: () => find.textContaining('matter team').evaluate().isNotEmpty);
      expect(rig.shared, isEmpty);
      expect(find.text('You are not on this matter team'), findsOneWidget);
    });

    for (final status in [503, 502, 500]) {
      testWidgets('PDF that the site cannot make ($status) says so plainly, never the server\'s technical text', (tester) async {
        final rig = TabRig(
          lists: {
            'work_products': [_work('w1', 'Diligence memo', content: 'Text')],
          },
          api: (req) async => jsonResponse({'error': 'PDF export needs the document converter. Start it with: docker compose -f docker-compose.v5.yml up -d gotenberg'}, status),
        );
        await pumpTab(tester, rig, const WorkProductScreen(id: 'w1'));
        await tester.tap(find.byTooltip('Export'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('PDF'));
        await settleIo(tester, until: () => find.textContaining('Try Word').evaluate().isNotEmpty);
        expect(rig.shared, isEmpty);
        expect(find.text("PDF export isn't available on this site right now. Try Word."), findsOneWidget);
        expect(find.textContaining('docker'), findsNothing);
      });
    }

    testWidgets('another format the site cannot make says try again, without the server\'s text', (tester) async {
      final rig = TabRig(
        lists: {
          'work_products': [_work('w1', 'Diligence memo', content: 'Text')],
        },
        api: (req) async => jsonResponse({'error': 'TypeError: cannot read properties of undefined'}, 500),
      );
      await pumpTab(tester, rig, const WorkProductScreen(id: 'w1'));
      await tester.tap(find.byTooltip('Export'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Word'));
      await settleIo(tester, until: () => find.textContaining('Could not export').evaluate().isNotEmpty);
      expect(find.text('Could not export this. Try again.'), findsOneWidget);
      expect(find.textContaining('TypeError'), findsNothing);
    });

    testWidgets('a work product with a table opens as cards and offers Excel and CSV; versions are listed', (tester) async {
      final rig = TabRig(
        lists: {
          'work_products': [
            _work('w2', 'Change-of-control sweep', kind: 'tabular_review', version: 2, data: _grid, total: 2, verified: 1),
            _work('w1', 'Change-of-control sweep', kind: 'tabular_review', status: 'superseded', data: _grid),
          ],
        },
      );
      await pumpTab(tester, rig, const WorkProductScreen(id: 'w2'));
      expect(find.byType(GridDocumentCard), findsOneWidget);
      expect(find.text('Yes'), findsOneWidget);
      expect(find.textContaining('1 of 2'), findsOneWidget);
      await tester.tap(find.byTooltip('Export'));
      await tester.pumpAndSettle();
      expect(find.text('Excel'), findsOneWidget);
      expect(find.text('Plain CSV'), findsOneWidget);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('v1'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Showing'), findsOneWidget);
    });

    testWidgets('a work product the person may not see says so', (tester) async {
      await pumpTab(tester, TabRig(forbidden: {'work_products/w9'}), const WorkProductScreen(id: 'w9'));
      expect(find.text("You don't have access to this"), findsOneWidget);
    });

    testWidgets('the firm’s Work list searches across matters', (tester) async {
      await pumpTab(
        tester,
        TabRig(
          lists: {
            'work_products': [_work('w1', 'Diligence memo'), _work('w3', 'Consent matrix', kind: 'consent_matrix')],
            'matters': [matterRecord()],
          },
        ),
        const WorkScreen(),
      );
      expect(find.text('Diligence memo'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'consent');
      await tester.pumpAndSettle();
      expect(find.text('Diligence memo'), findsNothing);
      expect(find.text('Consent matrix'), findsOneWidget);
    });
  });

  group('Review and Graph', () {
    testWidgets('graph_and_review_are_read_only', (tester) async {
      final review = TabRig(
        lists: {
          'work_products': [_work('w2', 'Change-of-control sweep', kind: 'tabular_review', data: _grid, total: 2, verified: 1)],
        },
      );
      await pumpTab(tester, review, const ReviewTab(matterId: 'm1'));
      expect(find.byType(GridDocumentCard), findsOneWidget);
      expect(find.text('England and Wales'), findsOneWidget);
      expect(find.textContaining('Verified · §11.2'), findsOneWidget);
      expect(find.text('Not verified'), findsOneWidget);
      // Answers are read, never edited, on the phone.
      expect(find.byType(TextField), findsNothing);
      expect(find.byType(EditableText), findsNothing);

      final graph = TabRig(
        lists: {
          'matter_graphs': [_graph],
          'sources': [
            {'id': 's1', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Supply Agreement', 'status': 'reviewed'},
          ],
        },
      );
      await pumpTab(tester, graph, const GraphTab(matterId: 'm1'));
      expect(find.text('Nordvik sits at the centre of the consent chain.'), findsOneWidget);
      expect(find.text('Two signing dates'), findsOneWidget);
      expect(find.text('Open the map on the web'), findsOneWidget);
      expect(find.textContaining('needs a larger screen'), findsOneWidget);
      expect(find.byType(EditableText), findsNothing);
      await tester.scrollUntilVisible(find.text('Anna Lund'), 200, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Anna Lund'));
      await tester.pumpAndSettle();
      expect(find.textContaining('signed for'), findsOneWidget);
      expect(find.textContaining('Signed by Anna Lund for Nordvik AB'), findsOneWidget);
      expect(find.byType(EditableText), findsNothing, reason: 'the entity sheet is read-only too');
      expect(graph.writes, isEmpty);
      expect(review.writes, isEmpty);
    });

    testWidgets('a review grid starts from a template with its questions', (tester) async {
      final rig = TabRig(api: (req) async => jsonResponse({'plan': 'p9'}));
      await pumpTab(tester, rig, const ReviewTab(matterId: 'm1'));
      expect(find.text('Ask every document the same questions'), findsOneWidget);
      await tester.tap(find.text('New review grid'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Employment CoC'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Start the review'));
      await tester.pumpAndSettle();
      final body = rig.writes.single.body! as Map;
      expect(rig.writes.single.path, '/api/os/matters/m1/tabular');
      expect(body['title'], 'Employment change-of-control');
      expect(body['columns'], [
        {'key': 'single_or_double_trigger', 'question': 'Single or double trigger', 'type': 'text'},
        {'key': 'severance_multiple', 'question': 'Severance multiple', 'type': 'text'},
        {'key': 'q_280g_gross_up', 'question': '280G gross-up?', 'type': 'yes_no'},
        {'key': 'retention_payments_amount', 'question': 'Retention payments amount', 'type': 'amount'},
      ]);
    });

    testWidgets('a grid Lisa is still filling shows progress and the documents to come', (tester) async {
      await pumpTab(
        tester,
        TabRig(
          lists: {
            'plan_steps': [
              {
                'id': 'st1',
                'collectionName': 'plan_steps',
                'matter': 'm1',
                'plan': 'p9',
                'title': 'Fill the grid: Lease review',
                'capability': 'tabular.review',
                'status': 'running',
                'progress': 30,
                'progress_note': 'Reading 1 of 2 documents',
                'params': {
                  'title': 'Lease review',
                  'columns': [
                    {'key': 'brk', 'question': 'Break clause?', 'type': 'yes_no'},
                  ],
                  'source_ids': ['s1', 's2'],
                },
              },
            ],
            'sources': [
              {'id': 's1', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Lease one', 'status': 'reviewed'},
              {'id': 's2', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Lease two', 'status': 'reviewed'},
            ],
          },
        ),
        const ReviewTab(matterId: 'm1'),
      );
      expect(find.text('Lease review'), findsOneWidget);
      expect(find.text('Lisa is filling the grid'), findsOneWidget);
      expect(find.text('Reading 1 of 2 documents'), findsOneWidget);
      expect(find.text('Lisa has not reached this document yet.'), findsNWidgets(2));
    });

    testWidgets('no graph yet: build it, or add documents first', (tester) async {
      final none = TabRig();
      await pumpTab(tester, none, const GraphTab(matterId: 'm1'));
      expect(find.text('Add documents to the matter first.'), findsOneWidget);
      expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Build the knowledge graph')).onPressed, isNull);

      final rig = TabRig(
        lists: {
          'sources': [
            {'id': 's1', 'collectionName': 'sources', 'matter': 'm1', 'title': 'Supply Agreement', 'status': 'reviewed'},
          ],
        },
      );
      await pumpTab(tester, rig, const GraphTab(matterId: 'm1'));
      expect(find.textContaining('across the one document.'), findsOneWidget, reason: 'not "all 1 document"');
      await tester.tap(find.text('Build the knowledge graph'));
      await tester.pumpAndSettle();
      expect(rig.writes.single.path, '/api/os/matters/m1/graph');
    });
  });
}
