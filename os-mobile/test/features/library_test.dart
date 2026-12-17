import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/core/files/pickers.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/features/library/library_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show SystemChannels;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../app/app_rig.dart';
import '../core/live_test.dart' show FakeConnectivity;

class _FakePickers implements PickerBackend {
  List<PickedPath> files = const [];

  @override
  Future<List<PickedPath>> pickFiles() async => files;

  @override
  Future<List<PickedPath>> pickPhotos() async => const [];

  @override
  Future<PickedPath?> takePhoto() async => null;

  @override
  Future<List<String>?> scanPages() async => null;

  @override
  Future<void> releaseScan() async {}
}

final _playbook = {
  'id': 'p1',
  'collectionName': 'playbooks',
  'name': 'NDA playbook',
  'practice': 'Corporate',
  'content': 'Our NDA standards.',
  'positions': [
    {'topic': 'Term', 'preferred': 'Two years', 'fallback': 'Three years', 'escalate': 'Over five years', 'severity': 'high'},
    {'topic': 'Governing law', 'preferred': 'New York', 'fallback': 'Delaware', 'escalate': 'Any non-US law', 'severity': 'medium'},
  ],
  'updated': '2026-10-17 10:00:00.000Z',
};

final _clause = {
  'id': 'c1',
  'collectionName': 'clauses',
  'title': 'Governing law',
  'category': 'Boilerplate',
  'jurisdiction': 'New York',
  'position': 'balanced',
  'body': 'This Agreement is governed by the laws of the State of New York.',
  'guidance': 'Use New York law unless the client insists.',
  'variants': [
    {'label': 'Delaware', 'text': 'This Agreement is governed by the laws of the State of Delaware.'},
  ],
  'approved': false,
  'usage_count': 3,
};

final _doc = {
  'id': 'doc1',
  'collectionName': 'library_documents',
  'title': 'Supply agreement template',
  'kind': 'template',
  'practice': 'Commercial',
  'summary': 'A supplier-friendly supply agreement.',
  'text': 'THIS SUPPLY AGREEMENT is made between the Supplier and the Customer.',
  'chars': 70,
  'approved': true,
  'created': '2026-10-10 10:00:00.000Z',
};

final _memories = [
  {'id': 'mem1', 'collectionName': 'memories', 'scope': 'firm', 'status': 'suggested', 'kind': 'standard', 'origin': 'manual', 'text': 'Client letters are signed by the responsible partner.', 'created_by': 'u2', 'created': '2026-10-16 10:00:00.000Z'},
  {'id': 'mem2', 'collectionName': 'memories', 'scope': 'firm', 'status': 'active', 'kind': 'standard', 'origin': 'lisa', 'text': 'Cite the Restatement by section.', 'created_by': 'u3', 'created': '2026-10-15 10:00:00.000Z'},
];

Map<String, dynamic> _results(String q) => {
  'q': q,
  'clauses': [
    {'id': 'c1', 'title': 'Change of control', 'category': 'M&A', 'jurisdiction': 'General', 'position': 'favorable', 'snippet': 'on a change of control the Customer may terminate'},
  ],
  'positions': [
    {'playbook': 'p1', 'playbookName': 'NDA playbook', 'index': 0, 'topic': 'Change of control', 'severity': 'high', 'snippet': 'consent on a change of control'},
  ],
  'documents': <Object>[],
  'matterDocuments': [
    {'source': 's1', 'matter': 'm1', 'matterName': 'Project Helsinki', 'title': 'Merger agreement', 'docType': 'Agreement', 'snippet': '...upon a change of control of the Company...', 'start': 120, 'end': 137},
  ],
  'mattersSearched': 2,
};

Future<AppRig> _open(
  WidgetTester tester, {
  String role = 'partner',
  String tab = 'Playbooks',
  bool dark = false,
  double textScale = 1,
  Future<(int, Object)> Function(http.Request)? api,
  _FakePickers? pickers,
}) async {
  final rig = await pumpApp(
    tester,
    role: role,
    dark: dark,
    textScale: textScale,
    matters: [matterJson('m1', 'Project Helsinki'), matterJson('m2', 'Project Carnation', number: '22-1020')],
    lists: {
      'playbooks': [_playbook],
      'clauses': [_clause],
      'library_documents': [_doc],
      'memories': _memories,
    },
    api: api ?? (req) async => (200, {'ok': true}),
    overrides: [
      connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
      if (pickers != null) pickersProvider.overrideWithValue(Pickers(backend: pickers, scratch: () async => Directory.systemTemp)),
    ],
  );
  rig.router.push('/library');
  await tester.pumpAndSettle();
  if (tab != 'Playbooks') await _tab(tester, tab);
  return rig;
}

/// Switches the Library to [tab] (the row scrolls on a narrow phone).
Future<void> _tab(WidgetTester tester, String tab) async {
  await tester.ensureVisible(find.text(tab).first);
  await tester.pumpAndSettle();
  await tester.tap(find.text(tab).first);
  await tester.pumpAndSettle();
}

/// What the app put on the clipboard.
final _clipboard = <String>[];

void _mockClipboard(WidgetTester tester) {
  _clipboard.clear();
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
    if (call.method == 'Clipboard.setData') _clipboard.add((call.arguments as Map)['text'] as String);
    return null;
  });
  addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
}

/// Lets real file reads finish: the test clock does not run them.
Future<void> _settleIo(WidgetTester tester, bool Function() until) async {
  for (var i = 0; i < 40 && !until(); i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 25)));
    // A spinner turns while the file is read, so the screen never settles: pump frames instead.
    await tester.pump(const Duration(milliseconds: 50));
  }
}

Map<String, dynamic> _json(String? body) => jsonDecode(body!) as Map<String, dynamic>;

void main() {
  group('Search', () {
    testWidgets('search_debounces_and_shows_results', (tester) async {
      final rig = await _open(tester, tab: 'Search', api: (req) async => (200, _results(req.url.queryParameters['q'] ?? '')));
      final field = find.byType(TextField);

      await tester.enterText(field, 'c');
      await tester.pump(const Duration(milliseconds: 600));
      expect(rig.requests.where((r) => r.$2 == '/api/os/library/search'), isEmpty, reason: 'one letter is not searched');

      // Typing quickly: one search, for what was typed last.
      for (final q in ['ch', 'cha', 'chan', 'change of control']) {
        await tester.enterText(field, q);
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(rig.requests.where((r) => r.$2 == '/api/os/library/search'), isEmpty, reason: 'still typing');
      await tester.pump(const Duration(milliseconds: 500));
      await tester.pumpAndSettle();
      final searches = rig.requests.where((r) => r.$2 == '/api/os/library/search').toList();
      expect(searches, hasLength(1));

      expect(find.text('CLAUSES'), findsOneWidget);
      expect(find.text('PLAYBOOK POSITIONS'), findsOneWidget);
      expect(find.text('YOUR MATTERS'), findsOneWidget);
      expect(find.text('Merger agreement'), findsOneWidget);
      expect(find.textContaining('2 matters searched'), findsOneWidget);
      expect(find.text('Change of control'), findsNWidgets(2));

      // A playbook position opens its playbook.
      await tester.tap(find.text('NDA playbook'));
      await tester.pumpAndSettle();
      expect(find.text('Two years'), findsOneWidget);
    });

    testWidgets('cutting the words short clears old results and drops a late answer', (tester) async {
      final reply = Completer<(int, Object)>();
      var calls = 0;
      await _open(tester, tab: 'Search', api: (req) async {
        calls++;
        return calls == 1 ? (200, _results('change of control')) : reply.future;
      });
      final field = find.byType(TextField);
      await tester.enterText(field, 'change of control');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      expect(find.text('Merger agreement'), findsOneWidget);

      // Shortened to one letter: the old results go at once.
      await tester.enterText(field, 'c');
      await tester.pump();
      expect(find.text('Merger agreement'), findsNothing);
      expect(find.textContaining('Try "change of control"'), findsOneWidget);

      // A search whose answer arrives after the box was cleared is not shown.
      await tester.enterText(field, 'non-solicit');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pump();
      await tester.enterText(field, '');
      await tester.pump();
      reply.complete((200, _results('non-solicit')));
      await tester.pumpAndSettle();
      expect(find.text('Merger agreement'), findsNothing);
      expect(find.textContaining('Try "change of control"'), findsOneWidget);
    });

    testWidgets('the match is marked whatever its case', (tester) async {
      // Non-ASCII letters before the match: the mark must still land on the matching words.
      final results = _results('CHANGE OF CONTROL');
      (results['matterDocuments'] as List).first['snippet'] = 'İstanbul İzmir office: on a change of control the lease ends';
      await _open(tester, tab: 'Search', api: (req) async => (200, results));
      await tester.enterText(find.byType(TextField), 'CHANGE OF CONTROL');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      final spans = <TextSpan>[];
      for (final rt in tester.widgetList<RichText>(find.byType(RichText))) {
        rt.text.visitChildren((s) {
          if (s is TextSpan && s.style?.backgroundColor != null) spans.add(s);
          return true;
        });
      }
      expect(spans, hasLength(3), reason: 'one mark in each snippet');
      expect(spans.map((s) => s.text), everyElement('change of control'), reason: 'exactly the matching words, in the snippet\'s own case');
    });

    testWidgets('nothing found says what was searched', (tester) async {
      await _open(tester, tab: 'Search', api: (req) async => (200, {'q': 'zzz', 'clauses': [], 'positions': [], 'documents': [], 'matterDocuments': [], 'mattersSearched': 1}));
      await tester.enterText(find.byType(TextField), 'zzz');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      expect(find.textContaining('Nothing for'), findsOneWidget);
      expect(find.textContaining('1 matter you are on'), findsOneWidget);
    });
  });

  group('Templates and precedents', () {
    testWidgets('draft_from_template_requires_matter', (tester) async {
      final rig = await _open(
        tester,
        tab: 'Templates',
        api: (req) async => (200, {'title': 'Supply agreement for Acme', 'text': 'THIS SUPPLY AGREEMENT is made between Acme and the Customer.', 'notes': ['Check the payment terms.']}),
      );
      await tester.tap(find.text('Supply agreement template'));
      await tester.pumpAndSettle();
      expect(find.text('A supplier-friendly supply agreement.'), findsOneWidget);

      await tester.enterText(find.widgetWithText(TextField, 'What should Lisa draft?'), 'Adapt for Acme, New York law');
      await tester.pumpAndSettle();
      FilledButton draft() => tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Draft'));
      expect(draft().onPressed, isNull, reason: 'a matter must be chosen first');
      expect(find.text('Choose the matter it is for.'), findsOneWidget);

      await tester.tap(find.text('Choose a matter'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Project Carnation').last);
      await tester.pumpAndSettle();
      expect(draft().onPressed, isNotNull);
      await tester.ensureVisible(find.widgetWithText(FilledButton, 'Draft'));
      await tester.tap(find.widgetWithText(FilledButton, 'Draft'));
      await tester.pumpAndSettle();

      final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(post.$2, '/api/os/library/documents/doc1/draft');
      expect(_json(post.$3 as String?), {'instruction': 'Adapt for Acme, New York law', 'matter': 'm2'});
      expect(find.text('Supply agreement for Acme'), findsOneWidget);
      expect(find.textContaining('Check the payment terms.'), findsOneWidget);
    });

    testWidgets('upload turns away a wrong file before sending and adds the rest', (tester) async {
      final tmp = Directory.systemTemp.createTempSync('library_test_');
      addTearDown(() => tmp.deleteSync(recursive: true));
      final good = File('${tmp.path}/NDA.docx')..writeAsStringSync('nda');
      final bad = File('${tmp.path}/photo.jpg')..writeAsStringSync('jpg');
      final pickers = _FakePickers()..files = [PickedPath(path: good.path, name: 'NDA.docx'), PickedPath(path: bad.path, name: 'photo.jpg')];
      final rig = await _open(tester, tab: 'Templates', pickers: pickers, api: (req) async => (200, {'created': [{'id': 'd9', 'title': 'NDA', 'summarized': true}]}));

      await tester.tap(find.text('Upload'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose files'));
      await _settleIo(tester, () => find.text('NDA.docx').evaluate().isNotEmpty);
      expect(find.text('photo.jpg: use .docx, .pdf, .txt or .md'), findsOneWidget);
      await tester.tap(find.text('Precedent'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Add 1'));
      await _settleIo(tester, () => rig.requests.any((r) => r.$1 == 'POST'));
      await tester.pumpAndSettle();

      final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(post.$2, '/api/os/library/documents');
      final body = post.$3! as String;
      expect(body, contains('filename="NDA.docx"'));
      expect(body, isNot(contains('photo.jpg')));
      expect(body, contains('precedent'));
      expect(find.text('Added 1 document'), findsOneWidget);
    });
  });

  group('Playbooks', () {
    testWidgets('list, detail with positions, and curators import from a document', (tester) async {
      final tmp = Directory.systemTemp.createTempSync('library_test_');
      addTearDown(() => tmp.deleteSync(recursive: true));
      final policy = File('${tmp.path}/Policy.txt')..writeAsStringSync('policy text');
      final pickers = _FakePickers()..files = [PickedPath(path: policy.path, name: 'Policy.txt')];
      final rig = await _open(
        tester,
        pickers: pickers,
        api: (req) async => req.url.path.endsWith('/import')
            ? (200, {'name': 'Lease policy', 'practice': 'Real estate', 'content': 'policy text', 'positions': [{'topic': 'Rent review', 'preferred': 'Annual CPI', 'fallback': 'Fixed 3%', 'escalate': 'Open market', 'severity': 'medium'}]})
            : (200, {'id': 'p2'}),
      );
      expect(find.text('NDA playbook'), findsOneWidget);
      expect(find.textContaining('2 positions'), findsOneWidget);

      await tester.tap(find.text('NDA playbook'));
      await tester.pumpAndSettle();
      expect(find.text('Term'), findsOneWidget);
      expect(find.text('Two years'), findsOneWidget);
      expect(find.text('Over five years'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();

      await tester.tap(find.text('Import from a document'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose a file'));
      await _settleIo(tester, () => find.text('Rent review').evaluate().isNotEmpty);
      expect(find.text('Rent review'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilledButton, 'Save playbook'));
      await tester.pumpAndSettle();
      final save = rig.requests.lastWhere((r) => r.$1 == 'POST');
      expect(save.$2, '/api/os/library/playbooks');
      final body = _json(save.$3 as String?);
      expect(body['name'], 'Lease policy');
      expect((body['positions'] as List).single['topic'], 'Rent review');
    });

    testWidgets('associates read playbooks but cannot import', (tester) async {
      await _open(tester, role: 'associate');
      expect(find.text('NDA playbook'), findsOneWidget);
      expect(find.text('Import from a document'), findsNothing);
    });
  });

  group('Clauses', () {
    testWidgets('filter, read, copy and approve', (tester) async {
      _mockClipboard(tester);
      final rig = await _open(tester, tab: 'Clauses');
      expect(find.text('Governing law'), findsOneWidget);
      expect(find.text('Pending approval'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'indemnity');
      await tester.pumpAndSettle();
      expect(find.text('No clauses match'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'governed');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Governing law'));
      await tester.pumpAndSettle();
      expect(find.text('Use New York law unless the client insists.'), findsOneWidget);
      expect(find.text('Delaware'), findsOneWidget);

      await tester.tap(find.text('Copy').first);
      await tester.pumpAndSettle();
      expect(_clipboard, ['This Agreement is governed by the laws of the State of New York.']);
      final used = rig.requests.firstWhere((r) => r.$1 == 'POST');
      expect(used.$2, '/api/os/library/clauses/c1');
      expect(_json(used.$3 as String?), {'action': 'used'});

      await tester.tap(find.text('Approve'));
      await tester.pumpAndSettle();
      final approve = rig.requests.lastWhere((r) => r.$1 == 'POST');
      expect(_json(approve.$3 as String?), {'action': 'approve'});
    });
  });

  group('Firm memory', () {
    testWidgets('a curator adopts a suggestion and adds a standard', (tester) async {
      final rig = await _open(tester, tab: 'Memory', api: (req) async => (200, {'id': 'new', 'status': 'active'}));
      expect(find.text('Client letters are signed by the responsible partner.'), findsOneWidget);
      expect(find.text('Cite the Restatement by section.'), findsOneWidget);
      await tester.tap(find.text('Adopt'));
      await tester.pumpAndSettle();
      final adopt = rig.requests.singleWhere((r) => r.$1 == 'POST');
      expect(adopt.$2, '/api/os/memory/mem1');
      expect(_json(adopt.$3 as String?), {'action': 'approve'});

      await tester.enterText(find.widgetWithText(TextField, 'A firm standard'), 'Use defined terms consistently.');
      await tester.pump();
      await tester.tap(find.widgetWithText(FilledButton, 'Add'));
      await tester.pumpAndSettle();
      final add = rig.requests.lastWhere((r) => r.$1 == 'POST');
      expect(add.$2, '/api/os/memory');
      expect(_json(add.$3 as String?), {'scope': 'firm', 'text': 'Use defined terms consistently.'});
    });

    testWidgets('anyone else suggests, and is told a curator reviews it', (tester) async {
      final rig = await _open(tester, role: 'associate', tab: 'Memory', api: (req) async => (200, {'id': 'new', 'status': 'suggested'}));
      expect(find.text('Adopt'), findsNothing);
      await tester.enterText(find.widgetWithText(TextField, 'A firm standard'), 'Use defined terms consistently.');
      await tester.pump();
      await tester.tap(find.widgetWithText(FilledButton, 'Suggest'));
      await tester.pumpAndSettle();
      expect(rig.requests.singleWhere((r) => r.$1 == 'POST').$2, '/api/os/memory');
      expect(find.textContaining('A partner, admin or knowledge lead can adopt it'), findsOneWidget);
    });
  });

  group('Layout', () {
    for (final dark in [false, true]) {
      testWidgets('every tab lays out at twice the text size (${dark ? 'dark' : 'light'})', (tester) async {
        await _open(tester, dark: dark, textScale: 2);
        expect(find.byType(LibraryScreen), findsOneWidget);
        await tester.tap(find.text('NDA playbook'));
        await tester.pumpAndSettle();
        await tester.pageBack();
        await tester.pumpAndSettle();
        for (final tab in ['Clauses', 'Templates', 'Memory', 'Search']) {
          await _tab(tester, tab);
        }
        await _tab(tester, 'Templates');
        await tester.tap(find.text('Supply agreement template'));
        await tester.pumpAndSettle();
      });
    }
  });
}
