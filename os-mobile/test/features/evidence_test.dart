import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/app/platform_only_screen.dart' show webLauncherProvider;
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/files/opener.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/evidence/evidence_data.dart';
import 'package:councilgpt_os/features/evidence/evidence_sheet.dart';
import 'package:councilgpt_os/features/evidence/source_viewer.dart';
import 'package:councilgpt_os/ui/tone.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:scrollable_positioned_list/scrollable_positioned_list.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app_fonts.dart';
import '../core/live_test.dart' show FakeConnectivity;
import '../ui/harness.dart';

Map<String, dynamic> _evidence(
  String id, {
  String authority = 'client_document',
  bool verified = true,
  String match = 'exact',
  String quote = 'The Seller may not assign this Agreement without the Buyer’s prior written consent.',
  String locator = '§11.2(a)',
  String issue = '',
  String source = 's1',
  int start = 120,
  int end = 205,
  bool reviewed = false,
  String reviewedBy = '',
  String url = '',
  String citation = '',
  String court = '',
}) => {
  'id': id,
  'collectionName': 'evidence',
  'matter': 'm1',
  'issue': issue,
  'source': source,
  'locator': locator,
  'page': 14,
  'quote': quote,
  'start': start,
  'end': end,
  'match': match,
  'verified': verified,
  'authority_type': authority,
  'human_reviewed': reviewed,
  'reviewed_by': reviewedBy,
  'reviewed_at': reviewed ? '2026-10-17 09:30:00.000Z' : '',
  'url': url,
  'citation': citation,
  'court': court,
  'created': '2026-10-17 08:00:00.000Z',
};

Map<String, dynamic> _source(String id, {String file = 'agreement.docx', String status = 'reviewed'}) => {
  'id': id,
  'collectionName': 'sources',
  'matter': 'm1',
  'title': 'Share Purchase Agreement',
  'filename': 'spa.docx',
  'file': file,
  'status': status,
  'version': '2',
};

class _Rig {
  _Rig({this.records = const {}, this.lists = const {}, this.text, this.api, this.launched, this.forbidden = const {}});

  /// `collection/id` to record.
  final Map<String, Map<String, dynamic>> records;
  final Map<String, List<Map<String, dynamic>>> lists;
  final SourceText? text;
  final Future<(int, Object)> Function(http.Request)? api;
  final List<Uri>? launched;

  /// `collection/id` that the person may not read (403).
  final Set<String> forbidden;
  final requests = <(String, String)>[];

  late final SharedPreferences prefs;

  Future<Widget> app({String openId = 'e1'}) async {
    SharedPreferences.setMockInitialValues({'site': 'us'});
    prefs = await SharedPreferences.getInstance();
    return ProviderScope(
      overrides: [
        sharedPreferencesProvider.overrideWithValue(prefs),
        connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
        meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith')),
        webLauncherProvider.overrideWithValue((uri) async {
          launched?.add(uri);
          return true;
        }),
        liveRecordProvider.overrideWith((ref, q) {
          if (forbidden.contains('${q.collection}/${q.id}')) return Stream<RecordModel>.error(ApiError.fromResponse(403, ''));
          final r = records['${q.collection}/${q.id}'];
          return r == null ? Stream<RecordModel>.error(ApiError.fromResponse(404, '')) : Stream.value(RecordModel.fromJson(r));
        }),
        liveListProvider.overrideWith(
          (ref, q) => Stream.value([for (final r in lists[q.collection] ?? const <Map<String, dynamic>>[]) RecordModel.fromJson(r)]),
        ),
        sourceTextProvider.overrideWith((ref, id) async => text),
        osApiProvider.overrideWithValue(
          OsApi(
            baseUrl: 'https://site.test',
            client: MockClient((req) async {
              requests.add((req.method, req.url.path));
              final (status, body) = await (api?.call(req) ?? Future.value((404, <String, Object>{'error': 'no script'})));
              return http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});
            }),
            token: () => 't',
            refresh: () async => true,
            onSignedOut: () {},
          ),
        ),
      ],
      child: themed(
        Builder(
          builder: (context) => Center(
            child: FilledButton(onPressed: () => EvidenceSheet.show(context, openId), child: const Text('Show evidence')),
          ),
        ),
        scaffold: true,
      ),
    );
  }
}

Future<_Rig> _open(WidgetTester tester, _Rig rig, {String id = 'e1'}) async {
  usePhone(tester);
  await tester.pumpWidget(await rig.app(openId: id));
  await tester.tap(find.text('Show evidence'));
  await tester.pumpAndSettle();
  return rig;
}

void main() {
  setUpAll(loadAppFonts);

  group('evidence sheet', () {
    testWidgets('unverified_evidence_is_labelled', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', verified: false, match: 'unverified', start: 0, end: 0),
            'sources/s1': _source('s1'),
          },
        ),
      );

      // Said twice, in words: on the quote and in the status.
      expect(find.text('Not found in source, excluded'), findsOneWidget);
      expect(find.text('Quote not found in source'), findsOneWidget);
      expect(find.textContaining('excluded from work product'), findsOneWidget);
      // And never claimed as verified.
      expect(find.textContaining('verified against source'), findsNothing);
      expect(find.text('Quote verified against source'), findsNothing);
    });

    testWidgets('a verified quote says how it was matched, with the quote, place and page', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {'evidence/e1': _evidence('e1'), 'sources/s1': _source('s1')},
        ),
      );

      expect(find.text('Verbatim · verified against source'), findsOneWidget);
      expect(find.text('Quote verified against source'), findsOneWidget);
      expect(find.textContaining('prior written consent'), findsWidgets);
      expect(find.text('§11.2(a)'), findsWidgets);
      expect(find.text('p. 14'), findsOneWidget);
      expect(find.text('Share Purchase Agreement'), findsWidgets);
      expect(find.text('Matter evidence'), findsOneWidget);
      // Not yet reviewed by a person, and the way to do it is there.
      expect(find.text('Attorney review pending'), findsOneWidget);
      expect(find.text('Mark reviewed'), findsOneWidget);
      expect(find.text('Open source'), findsOneWidget);
    });

    testWidgets('a near match is labelled as one', (tester) async {
      await _open(
        tester,
        _Rig(records: {'evidence/e1': _evidence('e1', match: 'fuzzy'), 'sources/s1': _source('s1')}),
      );
      expect(find.text('Quote matched to source, not word for word'), findsOneWidget);
      expect(find.text('Near-verbatim · verified against source'), findsOneWidget);
    });

    testWidgets('Lisa’s own analysis is not presented as a source', (tester) async {
      await _open(
        tester,
        _Rig(records: {'evidence/e1': _evidence('e1', authority: 'model_inference', source: '', locator: '', start: 0, end: 0)}),
      );
      expect(find.text('Lisa’s analysis, not authority. Verify before relying.'), findsOneWidget);
      expect(find.text('Not verified: Lisa’s analysis'), findsOneWidget);
      expect(find.text('Open source'), findsNothing);
    });

    testWidgets('an authority offers its service, and leaving the app asks first', (tester) async {
      final launched = <Uri>[];
      await _open(
        tester,
        _Rig(
          launched: launched,
          records: {
            'evidence/e1': _evidence(
              'e1',
              authority: 'primary_authority',
              source: '',
              url: 'https://www.courtlistener.com/opinion/1/x/',
              citation: 'Smith v. Jones, 12 F.4th 100 (2d Cir. 2021)',
              court: 'Second Circuit',
              verified: true,
              locator: '',
            ),
          },
        ),
      );
      expect(find.text('Primary authority'), findsOneWidget);
      expect(find.text('Citation retrieved from CourtListener'), findsOneWidget);
      expect(find.textContaining('Smith v. Jones'), findsWidgets);

      await tester.tap(find.text('Open on CourtListener'));
      await tester.pumpAndSettle();
      expect(find.text('Open this link?'), findsOneWidget);
      expect(launched, isEmpty);
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      expect(launched.single.host, 'www.courtlistener.com');
    });

    testWidgets('the human review is saved through the server and flips back', (tester) async {
      var reviewed = false;
      final rig = await _open(
        tester,
        _Rig(
          records: {'evidence/e1': _evidence('e1'), 'sources/s1': _source('s1')},
          api: (req) async {
            reviewed = !reviewed;
            return (200, {'ok': true, 'human_reviewed': reviewed});
          },
        ),
      );

      await tester.tap(find.text('Mark reviewed'));
      await tester.pumpAndSettle();

      expect(rig.requests, [('POST', '/api/os/evidence/e1')]);
      expect(find.text('Clear my review'), findsOneWidget);
      expect(find.text('Attorney review complete'), findsOneWidget);
      expect(find.textContaining('Marked reviewed by Jordan Smith'), findsOneWidget);

      await tester.tap(find.text('Clear my review'));
      await tester.pumpAndSettle();
      expect(rig.requests.length, 2);
      expect(find.text('Mark reviewed'), findsOneWidget);
      expect(find.text('Attorney review pending'), findsOneWidget);
    });

    testWidgets('a refused review shows the server’s words and changes nothing', (tester) async {
      final rig = await _open(
        tester,
        _Rig(
          records: {'evidence/e1': _evidence('e1'), 'sources/s1': _source('s1')},
          api: (req) async => (403, {'error': 'Only the matter team can review evidence'}),
        ),
      );
      await tester.tap(find.text('Mark reviewed'));
      await tester.pumpAndSettle();
      // The bar reports the failure it caught, then shows it.
      expect(tester.takeException(), isA<ApiError>());

      // The toast shows on the sheet (and the page under it).
      expect(find.text('Only the matter team can review evidence'), findsWidgets);
      expect(find.text('Mark reviewed'), findsOneWidget);
      expect(rig.requests.length, 1);
    });

    testWidgets('who reviewed it, and when, come from the record', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', reviewed: true, reviewedBy: 'u2'),
            'sources/s1': _source('s1'),
            'users/u2': {'id': 'u2', 'collectionName': 'users', 'name': 'Alex Rao'},
          },
        ),
      );
      expect(find.text('Attorney review complete'), findsOneWidget);
      expect(find.textContaining('Marked reviewed by Alex Rao, '), findsOneWidget);
      expect(find.text('Clear my review'), findsOneWidget);
    });

    testWidgets('all the support for an issue is listed, and opening one has a Back', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', issue: 'i1'),
            'evidence/e2': _evidence('e2', issue: 'i1', locator: '§4.1', quote: 'Another passage that supports the point.'),
            'sources/s1': _source('s1'),
            'issues/i1': {
              'id': 'i1',
              'collectionName': 'issues',
              'title': 'Assignment needs consent',
              'severity': 'high',
              'consent_required': 'yes',
              'description': 'The buyer must approve any assignment.',
              'council': {'verdict': 'disputed', 'note': 'The reviewers read section 4.1 differently.'},
            },
          },
          lists: {
            'evidence': [
              _evidence('e1', issue: 'i1'),
              _evidence('e2', issue: 'i1', locator: '§4.1', quote: 'Another passage that supports the point.'),
            ],
          },
        ),
      );

      expect(find.text('Assignment needs consent'), findsWidgets);
      expect(find.text('High'), findsOneWidget);
      expect(find.text('Consent: yes'), findsOneWidget);
      expect(find.text('Council disputed'), findsOneWidget);

      await tester.scrollUntilVisible(find.textContaining('Another passage'), 200, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('Another passage'));
      await tester.pumpAndSettle();

      expect(find.text('Back'), findsOneWidget);
      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Back'), findsNothing);
    });

    testWidgets('evidence the person may not read says so in place, with no way to review it', (tester) async {
      await _open(tester, _Rig(forbidden: {'evidence/e1'}));
      expect(find.text("You don't have access to this"), findsOneWidget);
      expect(find.text('Mark reviewed'), findsNothing);
      expect(find.text('Open source'), findsNothing);
      // The sheet can still be closed.
      await tester.tap(find.byTooltip('Close'));
      await tester.pumpAndSettle();
      expect(find.text("You don't have access to this"), findsNothing);
    });

    Map<String, dynamic> issueWith(Map<String, dynamic> extra) => {
      'id': 'i1',
      'collectionName': 'issues',
      'title': 'Assignment needs consent',
      'severity': 'high',
      'consent_required': 'yes',
      ...extra,
    };

    testWidgets('a split Council review is not shown as confirmed, and lists both reviewers', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', issue: 'i1'),
            'sources/s1': _source('s1'),
            'issues/i1': issueWith({
              'council': {
                'verdict': 'confirmed',
                'agree': false,
                'note': 'The reviewers read section 4.1 differently.',
                'panel': [
                  {'model': 'model-a', 'verdict': 'confirmed', 'consent_required': 'yes'},
                  {'model': 'model-b', 'verdict': 'disputed', 'consent_required': 'no'},
                ],
              },
            }),
          },
        ),
      );
      await tester.scrollUntilVisible(find.text('Council reviewers disagree'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Council reviewers disagree'), findsOneWidget);
      expect(find.text('Council confirmed'), findsNothing);
      expect(find.textContaining('Two independent council reviewers re-read the source and reached different conclusions'), findsOneWidget);
      expect(find.textContaining('This is a model\u2019s review, not a lawyer\u2019s.'), findsOneWidget);
      expect(find.text('The reviewers read section 4.1 differently.'), findsOneWidget);
      expect(find.textContaining(': confirmed, consent yes'), findsOneWidget);
      expect(find.textContaining(': disputed, consent no'), findsOneWidget);
      expect(find.textContaining('Reviewer 2'), findsOneWidget);
    });

    testWidgets('an agreed Council review keeps its verdict and names the one reviewer model', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', issue: 'i1'),
            'sources/s1': _source('s1'),
            'issues/i1': issueWith({
              'council': {'verdict': 'confirmed', 'agree': true, 'model': 'model-a'},
            }),
          },
        ),
      );
      await tester.scrollUntilVisible(find.text('Council confirmed'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Council confirmed'), findsOneWidget);
      expect(find.textContaining('An independent council reviewer re-read the source and reached the same conclusion as Lisa.'), findsOneWidget);
      expect(find.text('Reviewer model: model-a'), findsOneWidget);
      expect(find.text('Council reviewers disagree'), findsNothing);
    });

    testWidgets('the automated support check is shown as the web words it', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', issue: 'i1'),
            'sources/s1': _source('s1'),
            'issues/i1': issueWith({
              'checks': {
                'jev': {
                  'model': 'jev-1',
                  'supports': {
                    'choice': 'no',
                    'probabilities': {'yes': 0.21, 'no': 0.79},
                  },
                  'consent': {'choice': 'yes'},
                  'escalate': true,
                  'reason': 'passage does not support the conclusion',
                },
              },
            }),
          },
        ),
      );
      await tester.scrollUntilVisible(find.text('Automated support check'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text('Second review'.toUpperCase()), findsOneWidget);
      expect(find.text('Automated support check'), findsOneWidget);
      final plain = find.byWidgetPredicate((w) => w is RichText && w.text.toPlainText().startsWith('Does the quoted passage, on its own, support the conclusion?'));
      expect(
        tester.widget<RichText>(plain).text.toPlainText(),
        'Does the quoted passage, on its own, support the conclusion? Model answer: no (model probability for \u201Cyes\u201D: 21%). Consent reading: yes.',
      );
      expect(find.textContaining('Escalated to the Council: passage does not support the conclusion.'), findsOneWidget);
      expect(find.textContaining('A model\u2019s estimate of textual support, not legal confidence.'), findsOneWidget);
    });

    testWidgets('a support check that was not escalated says so, and one with no answer reads plainly', (tester) async {
      await _open(
        tester,
        _Rig(
          records: {
            'evidence/e1': _evidence('e1', issue: 'i1'),
            'sources/s1': _source('s1'),
            'issues/i1': issueWith({
              'checks': {
                'jev': {'model': 'jev-1', 'escalate': false, 'reason': ''},
              },
            }),
          },
        ),
      );
      await tester.scrollUntilVisible(find.text('Automated support check'), 200, scrollable: find.byType(Scrollable).first);
      expect(find.textContaining('Model answer: no answer.'), findsOneWidget);
      expect(find.textContaining('Not escalated: consistent with Lisa\u2019s conclusion.'), findsOneWidget);
    });

    testWidgets('evidence the person may not see, or that is gone, says so in place', (tester) async {
      await _open(tester, _Rig(records: {}));
      expect(find.text('This was removed'), findsOneWidget);
      expect(find.text('Mark reviewed'), findsNothing);
    });

    testWidgets('Open source goes to the document at the quoted place', (tester) async {
      const text = 'Preamble.\n\nThis Agreement is made on the first day.\n\nThe Seller may not assign this Agreement without the consent.\n\nGoverning law.';
      final start = text.indexOf('The Seller');
      final end = text.indexOf(' without');
      await _open(
        tester,
        _Rig(
          records: {'evidence/e1': _evidence('e1', start: start, end: end), 'sources/s1': _source('s1')},
          text: const SourceText(source: 's1', text: text),
        ),
      );
      await tester.tap(find.text('Open source'));
      await tester.pumpAndSettle();

      expect(find.byType(SourceViewer), findsOneWidget);
      final marked = _highlighted(tester);
      expect(marked, ['The Seller may not assign this Agreement']);
    });
  });

  group('source viewer', () {
    Future<void> pumpViewer(
      WidgetTester tester, {
      required String text,
      int start = -1,
      int end = -1,
      Map<String, Map<String, dynamic>>? records,
      Tone tone = Tone.ok,
      FileOpener? opener,
      Future<SourceText?> Function()? load,
    }) async {
      usePhone(tester);
      SharedPreferences.setMockInitialValues({'site': 'us'});
      final prefs = await SharedPreferences.getInstance();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            sharedPreferencesProvider.overrideWithValue(prefs),
            connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
            liveRecordProvider.overrideWith((ref, q) {
              final r = (records ?? {'sources/s1': _source('s1')})['${q.collection}/${q.id}'];
              return r == null ? Stream<RecordModel>.error(ApiError.fromResponse(404, '')) : Stream.value(RecordModel.fromJson(r));
            }),
            sourceTextProvider.overrideWith((ref, id) => load != null ? load() : Future.value(SourceText(source: id, text: text))),
            if (opener != null) fileOpenerProvider.overrideWithValue(opener),
          ],
          child: themed(
            SourceViewer(sourceId: 's1', start: start, end: end, label: '§11.2(a)', status: 'Quote verified against source', tone: tone),
            scaffold: false,
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('source_viewer_highlights_range', (tester) async {
      const text = 'Recitals.\n\nThe Seller may not assign this Agreement without the Buyer’s prior written consent.\n\nGoverning law is Delaware.';
      final start = text.indexOf('The Seller');
      final end = text.indexOf('consent.') + 'consent'.length;
      await pumpViewer(tester, text: text, start: start, end: end);

      expect(_highlighted(tester), ['The Seller may not assign this Agreement without the Buyer’s prior written consent']);
      // The words either side are in the same paragraph, unmarked.
      expect(find.textContaining('Recitals.'), findsOneWidget);
      expect(find.text('Share Purchase Agreement'), findsOneWidget);
      expect(find.text('§11.2(a)'), findsOneWidget);
      expect(find.text('Quote verified against source'), findsOneWidget);
      expect(find.text('${end - start} characters highlighted'), findsOneWidget);
    });

    testWidgets('the document text can be selected and copied', (tester) async {
      await pumpViewer(tester, text: 'First paragraph.\n\nSecond paragraph.');
      expect(find.descendant(of: find.byType(SourceViewer), matching: find.byType(SelectionArea)), findsOneWidget);
    });

    testWidgets('a long document opens at the passage without building the rest', (tester) async {
      final paragraphs = [for (var i = 0; i < 4000; i++) 'Clause $i. The parties agree to the terms set out in this clause and in the schedules.'];
      final text = paragraphs.join('\n');
      final target = paragraphs.take(3000).join('\n').length + 1;
      final end = target + paragraphs[3000].length;
      await pumpViewer(tester, text: text, start: target, end: end);

      // The cited clause is on screen and marked...
      expect(_highlighted(tester), [paragraphs[3000]]);
      // ...and only a screenful of the 4,000 paragraphs was ever built.
      final built = find.textContaining('Clause ').evaluate().length;
      expect(built, lessThan(60));
      expect(find.textContaining('Clause 0.'), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('scrolling away offers the way back to the passage', (tester) async {
      final paragraphs = [for (var i = 0; i < 400; i++) 'Clause $i. The parties agree to the terms set out in this clause.'];
      final text = paragraphs.join('\n');
      final target = paragraphs.take(200).join('\n').length + 1;
      await pumpViewer(tester, text: text, start: target, end: target + paragraphs[200].length);

      expect(find.text('Go to passage'), findsNothing);
      await tester.drag(find.byType(ScrollablePositionedList).first, const Offset(0, 2400));
      await tester.pumpAndSettle();
      expect(find.text('Go to passage'), findsOneWidget);

      await tester.tap(find.text('Go to passage'));
      await tester.pumpAndSettle();
      expect(_highlighted(tester), [paragraphs[200]]);
      expect(find.text('Go to passage'), findsNothing);
    });

    testWidgets('a passage that could not be placed opens at the top, with nothing marked', (tester) async {
      await pumpViewer(tester, text: 'First paragraph.\n\nSecond paragraph.', start: 0, end: 0);
      expect(_highlighted(tester), isEmpty);
      expect(find.textContaining('First paragraph.'), findsOneWidget);
      expect(find.textContaining('highlighted'), findsNothing);
    });

    testWidgets('a document with no text yet says so and still offers the original', (tester) async {
      await pumpViewer(tester, text: '', load: () async => null);
      expect(find.text('No text to show yet'), findsOneWidget);
      expect(find.text('Open original'), findsWidgets);
    });

    testWidgets('a failed read is shown with a way to try again', (tester) async {
      var calls = 0;
      await pumpViewer(
        tester,
        text: '',
        load: () async {
          calls++;
          if (calls == 1) throw ApiError.network();
          return const SourceText(source: 's1', text: 'Now it loads.');
        },
      );
      expect(find.text('Could not load the document'), findsOneWidget);
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Now it loads.'), findsOneWidget);
    });

    testWidgets('Open original asks the opener, and says when there is no file or no app', (tester) async {
      final opener = _FakeOpener();
      await pumpViewer(tester, text: 'Some text.', opener: opener);
      await tester.tap(find.text('Open original'));
      await tester.pumpAndSettle();
      expect(opener.opened, ['s1']);

      opener.next = OpenOutcome.noApp;
      await tester.tap(find.text('Open original'));
      await tester.pumpAndSettle();
      expect(find.text('Nothing on this phone can open that kind of file.'), findsOneWidget);
    });

    testWidgets('a document with no stored file has no Open original', (tester) async {
      await pumpViewer(tester, text: 'Some text.', records: {'sources/s1': _source('s1', file: '')});
      expect(find.text('Open original'), findsNothing);
    });
  });

  group('chunking', () {
    test('lines become chunks, blank runs become one gap, and offsets round-trip', () {
      const text = 'One.\r\nTwo.\n\n\n\nThree.\n';
      final chunks = chunkText(text);
      expect([for (final c in chunks) c.gap ? '<gap>' : text.substring(c.start, c.end)], ['One.', 'Two.', '<gap>', 'Three.']);
    });

    test('a very long line is cut at spaces and loses nothing', () {
      final words = [for (var i = 0; i < 900; i++) 'word$i'];
      final text = words.join(' ');
      final chunks = chunkText(text, maxChunk: 500);
      expect(chunks.length, greaterThan(5));
      for (final c in chunks) {
        expect(c.end - c.start, lessThanOrEqualTo(500));
      }
      expect(chunks.map((c) => text.substring(c.start, c.end)).join(' '), text);
    });

    test('chunkAt finds the paragraph holding a range, skipping gaps', () {
      const text = 'Alpha.\n\nBeta gamma delta.\n\nEpsilon.';
      final chunks = chunkText(text);
      final start = text.indexOf('gamma');
      expect(text.substring(chunks[chunkAt(chunks, start, start + 5)].start, chunks[chunkAt(chunks, start, start + 5)].end), 'Beta gamma delta.');
      expect(chunkAt(chunks, 500, 600), -1);
    });

    test('empty and blank-only text have no chunks', () {
      expect(chunkText(''), isEmpty);
      expect(chunkText('\n\n  \n'), isEmpty);
    });
  });

  group('words', () {
    test('services and the lawyer word follow the site', () {
      expect(serviceName('https://www.courtlistener.com/x'), 'CourtListener');
      expect(serviceName('https://indiankanoon.org/doc/1/'), 'Indian Kanoon');
      expect(serviceName('https://www.example.org/x'), 'example.org');
      expect(serviceName(''), 'Source');
      expect(lawyerWord(Site.us, capital: true), 'Attorney');
      expect(lawyerWord(Site.india), 'lawyer');
    });
  });

  group('file opener', () {
    test('downloads with a file token, keeps the name the document came in with and opens it', () async {
      final requests = <String>[];
      final client = MockClient((req) async {
        requests.add('${req.method} ${req.url.path}${req.url.hasQuery ? '?${req.url.query}' : ''}');
        if (req.url.path == '/pb/api/collections/sources/records/s1') {
          return http.Response(
            jsonEncode({'id': 's1', 'collectionId': 'csrc', 'collectionName': 'sources', 'file': 'spa_x9y8.docx', 'filename': 'Share Purchase Agreement.docx'}),
            200,
          );
        }
        if (req.url.path == '/pb/api/files/token') return http.Response(jsonEncode({'token': 'file-token'}), 200);
        if (req.url.path.startsWith('/pb/api/files/csrc/s1/')) return http.Response('DOCX-BYTES', 200);
        return http.Response('{}', 404);
      });
      final pb = PocketBase('https://site.test/pb', httpClientFactory: () => client);
      final api = OsApi(
        baseUrl: 'https://site.test',
        client: client,
        token: () => 't',
        refresh: () async => true,
        onSignedOut: () {},
        tempDir: () async => Directory.systemTemp.createTempSync('opener_test_'),
      );
      String? openedPath;
      final opener = OsFileOpener(
        pb: pb,
        api: api,
        open: (path) async {
          openedPath = path;
          return OpenOutcome.opened;
        },
      );

      expect(await opener.openSource('s1'), OpenOutcome.opened);

      addTearDown(() => File(openedPath!).parent.deleteSync(recursive: true));
      expect(openedPath!.endsWith('Share Purchase Agreement.docx'), isTrue);
      expect(File(openedPath!).readAsStringSync(), 'DOCX-BYTES');
      expect(requests.last, startsWith('GET /pb/api/files/csrc/s1/spa_x9y8.docx'));
      expect(requests.last, contains('token=file-token'));
    });

    test('a document with no stored file is reported, not downloaded', () async {
      final client = MockClient((req) async => http.Response(jsonEncode({'id': 's1', 'collectionId': 'csrc', 'collectionName': 'sources', 'file': ''}), 200));
      final opener = OsFileOpener(
        pb: PocketBase('https://site.test/pb', httpClientFactory: () => client),
        api: OsApi(baseUrl: 'https://site.test', client: client, token: () => 't', refresh: () async => true, onSignedOut: () {}),
        open: (_) async => fail('nothing to open'),
      );
      expect(await opener.openSource('s1'), OpenOutcome.noFile);
    });
  });
}

class _FakeOpener implements FileOpener {
  final opened = <String>[];
  OpenOutcome next = OpenOutcome.opened;

  @override
  Future<OpenOutcome> openSource(String sourceId) async {
    opened.add(sourceId);
    return next;
  }

  @override
  Future<OpenOutcome> openUrl(Uri url, {required String name}) async => next;
}

/// The words marked in the document, in order: the text of every span that has a highlight behind it.
List<String> _highlighted(WidgetTester tester) {
  final out = <String>[];
  for (final rich in tester.widgetList<RichText>(find.byType(RichText))) {
    rich.text.visitChildren((span) {
      if (span is TextSpan && span.style?.backgroundColor != null && (span.text ?? '').isNotEmpty) out.add(span.text!);
      return true;
    });
  }
  return out;
}
