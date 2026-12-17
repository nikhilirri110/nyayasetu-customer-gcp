import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/files/pickers.dart';
import 'package:councilgpt_os/core/files/temp_files.dart' show scratchRootsProvider;
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/documents/upload_controller.dart';
import 'package:councilgpt_os/features/lisa_thread/lisa_thread.dart';
import 'package:councilgpt_os/features/lisa_thread/lisa_thread_data.dart';
import 'package:councilgpt_os/features/lisa_thread/message_views.dart';
import 'package:councilgpt_os/features/matters/matter_controller.dart' show pendingObjectivesProvider;
import 'package:councilgpt_os/ui/nested_overlap.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app_fonts.dart';
import '../core/live_test.dart' show FakeConnectivity;
import '../core/pb_client_test.dart' show FakeSecrets, fakeJwt;
import '../ui/harness.dart';

Map<String, dynamic> _msg(
  String id, {
  String role = 'user',
  String content = 'Which documents mention assignment?',
  String status = 'complete',
  String user = 'u1',
  String created = '2026-10-17 09:00:00.000Z',
  List<Map<String, Object?>> attachments = const [],
  List<Map<String, Object?>> actions = const [],
  List<Map<String, Object?>> citations = const [],
}) => {
  'id': id,
  'collectionName': 'messages',
  'matter': 'm1',
  'role': role,
  'content': content,
  'status': status,
  'user': role == 'user' ? user : '',
  'created': created,
  'attachments': attachments,
  'actions': actions,
  'citations': citations,
};

Map<String, dynamic> _source(String id, {String status = 'indexed'}) => {
  'id': id,
  'collectionName': 'sources',
  'matter': 'm1',
  'kind': 'other',
  'status': status,
  'supersedes': '',
};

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

class _Rig {
  _Rig({this.messages = const [], this.sources = const [], this.api, this.messagesError, this.animate = false});

  /// Run animations as on a phone (Reduce Motion off).
  final bool animate;

  final List<Map<String, dynamic>> sources;

  /// The messages cannot be read: this is why.
  final Object? messagesError;
  final Future<(int, Object)> Function(http.BaseRequest req, String body)? api;

  /// The messages as the server has them now, newest first.
  List<Map<String, dynamic>> messages;
  final _updates = StreamController<List<RecordModel>>.broadcast();

  final requests = <(String, String)>[];
  final bodies = <String>[];
  final backend = _FakePickers();
  late ProviderContainer container;

  List<RecordModel> get _records => [for (final m in messages) RecordModel.fromJson(m)];

  /// What realtime would deliver: the list again, as it now stands.
  void push(List<Map<String, dynamic>> messages) {
    this.messages = messages;
    _updates.add(_records);
  }

  Stream<List<RecordModel>> _messagesStream() async* {
    yield _records;
    yield* _updates.stream;
  }

  /// Puts the thread inside a matter-like screen: a pinned bar over a scroll that folds away.
  bool inMatterScreen = false;
  final outer = ScrollController();

  /// The matter screen's frame: a header that scrolls away over a pinned bar
  /// whose overlap is absorbed and given back as a spacer over the tab.
  Widget get _thread => inMatterScreen
      ? NestedScrollView(
          controller: outer,
          headerSliverBuilder: (context, _) => [
            const SliverToBoxAdapter(child: SizedBox(height: 220, child: Text('Matter header'))),
            SliverOverlapAbsorber(
              handle: NestedScrollView.sliverOverlapAbsorberHandleFor(context),
              sliver: const SliverAppBar(pinned: true, toolbarHeight: 60, primary: false, title: Text('Pinned tabs')),
            ),
          ],
          body: const AbsorbedOverlapPadding(child: LisaThread(matterId: 'm1')),
        )
      : const LisaThread(matterId: 'm1');

  Future<Widget> build() async {
    SharedPreferences.setMockInitialValues({'site': 'us'});
    final prefs = await SharedPreferences.getInstance();
    final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
    store.save(fakeJwt(), RecordModel.fromJson({'id': 'u1', 'collectionName': 'users'}));
    final lists = <String, List<Map<String, dynamic>>>{
      'sources': sources,
    };
    final records = <String, Map<String, dynamic>>{
      'matters/m1': {'id': 'm1', 'collectionName': 'matters', 'name': 'Project Helsinki'},
      'users/u2': {'id': 'u2', 'collectionName': 'users', 'name': 'Anika Rao'},
    };
    return ProviderScope(
      overrides: [
        sharedPreferencesProvider.overrideWithValue(prefs),
        authStoreProvider.overrideWithValue(store),
        pbProvider.overrideWithValue(PocketBase('https://site.test/pb', authStore: store)),
        connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
        meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith')),
        liveListProvider.overrideWith((ref, q) {
          if (q.collection == 'messages') return messagesError != null ? Stream<List<RecordModel>>.error(messagesError!) : _messagesStream();
          return Stream.value([for (final r in lists[q.collection] ?? const <Map<String, dynamic>>[]) RecordModel.fromJson(r)]);
        }),
        liveRecordProvider.overrideWith((ref, q) {
          final r = records['${q.collection}/${q.id}'];
          return r == null ? Stream<RecordModel>.error(ApiError.fromResponse(404, '')) : Stream.value(RecordModel.fromJson(r));
        }),
        scratchRootsProvider.overrideWithValue(() async => [Directory('/nonexistent/os_test_scratch')]),
        pickersProvider.overrideWithValue(Pickers(backend: backend, scratch: () async => Directory.systemTemp)),
        osApiProvider.overrideWithValue(
          OsApi(
            baseUrl: 'https://site.test',
            client: MockClient.streaming((req, stream) async {
              final body = latin1.decode(await stream.toBytes());
              requests.add((req.method, req.url.path));
              bodies.add(body);
              final (status, json) = await (api?.call(req, body) ?? Future.value((200, <String, Object>{'id': 'new'})));
              return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode(json))), status, headers: {'content-type': 'application/json'});
            }),
            token: () => 't',
            refresh: () async => true,
            onSignedOut: () {},
          ),
        ),
      ],
      child: themed(Scaffold(body: _thread), scaffold: false, disableAnimations: animate == false),
    );
  }
}

Future<_Rig> _pump(WidgetTester tester, _Rig rig) async {
  usePhone(tester);
  await tester.pumpWidget(await rig.build());
  if (rig.animate) {
    // Lisa's mark breathes while she works: let time pass instead of settling.
    await tester.pump(const Duration(milliseconds: 500));
  } else {
    await tester.pumpAndSettle();
  }
  rig.container = ProviderScope.containerOf(tester.element(find.byType(LisaThread)));
  return rig;
}

/// Lets real file reads and uploads finish: the test clock does not run them.
/// Pumps frames rather than settling, as a spinner turns while files go.
Future<void> _settleIo(WidgetTester tester, {bool Function()? until}) async {
  for (var i = 0; i < 80; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 25)));
    await tester.pump(const Duration(milliseconds: 50));
    if (until != null && until()) break;
  }
  await tester.pump(const Duration(milliseconds: 50));
}

/// How many files a multipart request carried.
int _filesIn(String body) => 'filename="'.allMatches(body).length;

Finder get _send => find.byKey(const Key('lisa-send'));
/// Who is signed in, as a test changes it.
final _who = NotifierProvider<_Who, OsUser?>(_Who.new);

class _Who extends Notifier<OsUser?> {
  @override
  OsUser? build() => null;

  void set(OsUser? user) => state = user;
}

Finder get _field => find.byKey(const Key('lisa-composer'));

bool _sendEnabled(WidgetTester tester) => tester.widget<IconButton>(_send).onPressed != null;

void main() {
  setUpAll(loadAppFonts);

  group('the thread', () {
    testWidgets('questions on the right, Lisa answers with passage chips, newest at the bottom', (tester) async {
      await _pump(
        tester,
        _Rig(
          messages: [
            _msg(
              'r1',
              role: 'lisa',
              content: 'Clause 14.2 requires consent before any assignment [P1].',
              created: '2026-10-17 09:01:00.000Z',
              citations: [
                {'key': 'P1', 'source': 's1', 'label': 'SPA, clause 14.2', 'start': 10, 'end': 40},
              ],
              actions: [
                {'kind': 'verification', 'status': 'verified', 'label': 'Accuracy check: 1 statement confirmed against the cited sources'},
              ],
            ),
            _msg('q1', attachments: [
              {'source': 's9', 'name': 'Side letter.pdf', 'size': 2048},
            ]),
            _msg('q0', user: 'u2', content: 'Is there a change of control clause?', created: '2026-10-17 08:00:00.000Z'),
          ],
        ),
      );
      expect(find.text('Which documents mention assignment?'), findsOneWidget);
      expect(find.text('Side letter.pdf'), findsOneWidget);
      // A colleague's question carries their name; your own does not.
      expect(find.text('Anika Rao'), findsOneWidget);
      expect(find.text('Jordan Smith'), findsNothing);
      expect(find.textContaining('Clause 14.2 requires consent'), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('citation P1|SPA, clause 14.2')), findsWidgets);
      expect(find.text('Accuracy check: 1 statement confirmed against the cited sources'), findsOneWidget);
      expect(find.textContaining('Answers come from the Project Helsinki record only'), findsOneWidget);
      // Newest at the bottom: the answer sits below the question.
      expect(tester.getTopLeft(find.textContaining('Clause 14.2')).dy, greaterThan(tester.getTopLeft(find.text('Which documents mention assignment?')).dy));
    });

    testWidgets('running_then_complete_updates_in_place', (tester) async {
      final rig = await _pump(
        tester,
        _Rig(
          sources: [_source('s1'), _source('s2', status: 'reviewed'), _source('s3', status: 'queued')],
          messages: [
            _msg('r1', role: 'lisa', content: '', status: 'running', created: '2026-10-17 09:01:00.000Z'),
            _msg('q1', status: 'running'),
          ],
        ),
      );
      // What she is doing, in plain words: the documents she has read, not the queued one.
      expect(find.text('Lisa is reading 2 documents in the matter record'), findsOneWidget);
      expect(find.byType(LisaReplyView), findsOneWidget);
      final before = tester.element(find.byKey(const ValueKey('r1')));

      rig.push([
        _msg(
          'r1',
          role: 'lisa',
          content: 'Two documents mention assignment: the SPA [P1] and the lease.',
          created: '2026-10-17 09:01:00.000Z',
          citations: [
            {'key': 'P1', 'source': 's1', 'label': 'SPA, clause 14.2'},
          ],
          actions: [
            {'kind': 'ask', 'label': 'Does the lease need landlord consent?'},
          ],
        ),
        _msg('q1'),
      ]);
      await tester.pumpAndSettle();

      expect(find.text('Lisa is reading 2 documents in the matter record'), findsNothing);
      expect(find.textContaining('Two documents mention assignment'), findsOneWidget);
      expect(find.text('Does the lease need landlord consent?'), findsOneWidget);
      // The same row, updated: not a second answer under the first.
      expect(find.byType(LisaReplyView), findsOneWidget);
      expect(tester.element(find.byKey(const ValueKey('r1'))), same(before));
    });

    testWidgets('a long answer that lands while you watch opens at its start', (tester) async {
      final rig = await _pump(
        tester,
        _Rig(
          animate: true,
          messages: [
            _msg('r1', role: 'lisa', content: '', status: 'running', created: '2026-10-17 09:01:00.000Z'),
            _msg('q1', status: 'running'),
          ],
        ),
      );
      rig.push([
        _msg(
          'r1',
          role: 'lisa',
          content: ['First paragraph of a long answer.', for (var i = 0; i < 30; i++) 'Paragraph $i of the analysis, which runs on for a while.'].join('\n\n'),
          created: '2026-10-17 09:01:00.000Z',
        ),
        _msg('q1'),
      ]);
      await tester.pumpAndSettle();
      final list = tester.getRect(find.byType(ListView));
      final start = tester.getRect(find.textContaining('First paragraph of a long answer.'));
      expect(start.top, greaterThanOrEqualTo(list.top));
      expect(start.top, lessThan(list.top + 80));
    });

    testWidgets('under the matter screen pinned bar the oldest rows still come fully into view', (tester) async {
      final rig = _Rig(
        messages: [
          for (var i = 12; i >= 1; i--) ...[
            _msg('r$i', role: 'lisa', content: 'Answer $i.\n\nMore.', created: '2026-10-17 09:${i.toString().padLeft(2, '0')}:30.000Z'),
            _msg('q$i', content: 'Question $i', created: '2026-10-17 09:${i.toString().padLeft(2, '0')}:00.000Z'),
          ],
        ],
      )..inMatterScreen = true;
      await _pump(tester, rig);
      // The header folds away, as it does while writing.
      rig.outer.jumpTo(rig.outer.position.maxScrollExtent);
      await tester.pumpAndSettle();
      final thread = tester.widget<ListView>(find.descendant(of: find.byType(LisaThread), matching: find.byType(ListView)));
      thread.controller!.jumpTo(thread.controller!.position.maxScrollExtent);
      await tester.pumpAndSettle();
      final bar = tester.getRect(find.ancestor(of: find.text('Pinned tabs'), matching: find.byType(AppBar)).first);
      final note = tester.getRect(find.textContaining('Answers come from the Project Helsinki record only'));
      expect(note.top, greaterThanOrEqualTo(bar.bottom), reason: 'the top of the thread is not under the pinned bar');
    });

    testWidgets('a question Lisa has not picked up shows her starting on its files', (tester) async {
      await _pump(
        tester,
        _Rig(
          messages: [
            _msg('q1', status: 'pending', attachments: [
              {'source': 's8', 'name': 'a.pdf', 'size': 10},
              {'source': 's9', 'name': 'b.pdf', 'size': 10},
            ]),
          ],
        ),
      );
      expect(find.text('Lisa is reading the 2 attached files'), findsOneWidget);
    });

    testWidgets('failed_reply_offers_retry', (tester) async {
      final gate = Completer<void>();
      final rig = await _pump(
        tester,
        _Rig(
          api: (req, body) async {
            await gate.future;
            return (200, {'id': 'q2'});
          },
          messages: [
            _msg(
              'r1',
              role: 'lisa',
              status: 'failed',
              content: 'I could not complete that answer. The error has been logged; please try again.',
              created: '2026-10-17 09:01:00.000Z',
            ),
            _msg('q1', attachments: [
              {'source': 's9', 'name': 'Side letter.pdf', 'size': 2048, 'mime': 'application/pdf'},
            ]),
          ],
        ),
      );
      expect(find.text('I could not complete that answer. The error has been logged; please try again.'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);

      // Asked again once, with the same words and files, however often it is tapped.
      await tester.tap(find.text('Try again'));
      await tester.pump();
      await tester.tap(find.text('Try again'));
      await tester.pump();
      expect(rig.requests, [('POST', '/api/os/matters/m1/messages')]);
      final body = jsonDecode(rig.bodies.single) as Map<String, dynamic>;
      expect(body['content'], 'Which documents mention assignment?');
      expect(body['attachments'], [
        {'source': 's9', 'name': 'Side letter.pdf', 'size': 2048, 'mime': 'application/pdf'},
      ]);
      gate.complete();
      await tester.pumpAndSettle();
      expect(rig.requests, hasLength(1));
    });

    testWidgets('a failed reply that is no longer the newest offers nothing; Edit question puts it back in the composer', (tester) async {
      await _pump(
        tester,
        _Rig(
          messages: [
            _msg('r2', role: 'lisa', status: 'failed', content: '', created: '2026-10-17 10:01:00.000Z'),
            _msg('q2', content: 'Second try', created: '2026-10-17 10:00:00.000Z'),
            _msg('r1', role: 'lisa', status: 'failed', content: '', created: '2026-10-17 09:01:00.000Z'),
            _msg('q1', content: 'First try'),
          ],
        ),
      );
      expect(find.text('Lisa could not answer this.'), findsNWidgets(2));
      expect(find.text('Try again'), findsOneWidget);
      await tester.tap(find.text('Edit question'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'Second try');
    });

    testWidgets('a retry the server refuses says why', (tester) async {
      await _pump(
        tester,
        _Rig(
          api: (req, body) async => (402, <String, Object>{}),
          messages: [
            _msg('r1', role: 'lisa', status: 'failed', content: '', created: '2026-10-17 09:01:00.000Z'),
            _msg('q1'),
          ],
        ),
      );
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.text(ApiError.paymentMessage), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });

    testWidgets('a follow-up goes into the composer, not straight to Lisa', (tester) async {
      final rig = await _pump(
        tester,
        _Rig(
          messages: [
            _msg(
              'r1',
              role: 'lisa',
              content: 'The SPA needs consent.',
              created: '2026-10-17 09:01:00.000Z',
              actions: [
                {'kind': 'ask', 'label': 'Who must consent?'},
              ],
            ),
            _msg('q1'),
          ],
        ),
      );
      await tester.tap(find.text('Who must consent?'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'Who must consent?');
      expect(rig.requests, isEmpty);
      expect(_sendEnabled(tester), isTrue);
    });

    testWidgets('follow-ups show only under the newest answer', (tester) async {
      await _pump(
        tester,
        _Rig(
          messages: [
            _msg('q2', content: 'And the lease?', created: '2026-10-17 10:00:00.000Z', status: 'pending'),
            _msg(
              'r1',
              role: 'lisa',
              content: 'The SPA needs consent.',
              created: '2026-10-17 09:01:00.000Z',
              actions: [
                {'kind': 'ask', 'label': 'Who must consent?'},
              ],
            ),
            _msg('q1'),
          ],
        ),
      );
      expect(find.text('Who must consent?'), findsNothing);
    });

    testWidgets('Run this as a plan asks first, then gives Lisa the objective', (tester) async {
      final rig = await _pump(
        tester,
        _Rig(
          api: (req, body) async => (200, {'plan': 'p9'}),
          messages: [
            _msg(
              'r1',
              role: 'lisa',
              content: 'You will need consents from three counterparties.',
              created: '2026-10-17 09:01:00.000Z',
              actions: [
                {'kind': 'objective', 'label': 'Run this as a plan', 'objective': 'Obtain the three counterparty consents before signing'},
              ],
            ),
            _msg('q1'),
          ],
        ),
      );
      await tester.tap(find.text('Run this as a plan'));
      await tester.pumpAndSettle();
      expect(find.text('Obtain the three counterparty consents before signing'), findsOneWidget);
      expect(rig.requests, isEmpty, reason: 'nothing is sent until confirmed');

      await tester.tap(find.text('Plan it'));
      await tester.pumpAndSettle();
      expect(rig.requests, [('POST', '/api/os/matters/m1/objective')]);
      expect(jsonDecode(rig.bodies.single), {'objective': 'Obtain the three counterparty consents before signing'});
      expect(find.text('Lisa is drafting a plan. You approve it before anything runs.'), findsOneWidget);
      expect(rig.container.read(pendingObjectivesProvider)['m1']?.planId, 'p9');
    });

    testWidgets('Cancel gives Lisa nothing', (tester) async {
      final rig = await _pump(
        tester,
        _Rig(
          messages: [
            _msg(
              'r1',
              role: 'lisa',
              content: 'Consents needed.',
              created: '2026-10-17 09:01:00.000Z',
              actions: [
                {'kind': 'objective', 'label': 'Run this as a plan', 'objective': 'Obtain the consents'},
              ],
            ),
            _msg('q1'),
          ],
        ),
      );
      await tester.tap(find.text('Run this as a plan'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(rig.requests, isEmpty);
    });

    testWidgets('a suggested question never silently replaces a question in progress', (tester) async {
      final rig = await _pump(tester, _Rig());
      await tester.enterText(_field, 'Half a thought');
      await tester.pump();
      await tester.tap(find.text('Which deadlines are coming up?'));
      await tester.pumpAndSettle();
      expect(find.text('You have a question in progress'), findsOneWidget);

      // Dismissed: what was written stays.
      await tester.tapAt(const Offset(20, 40));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'Half a thought');

      await tester.tap(find.text('Which deadlines are coming up?'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add this after what you wrote'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'Half a thought\n\nWhich deadlines are coming up?');

      await tester.tap(find.text('What is blocking progress?'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Replace it with this one'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'What is blocking progress?');
      expect(rig.requests, isEmpty);
    });

    test('the question being written is cleared when the person signs out or changes', () {
      final c = ProviderContainer(overrides: [meProvider.overrideWith((ref) => ref.watch(_who))]);
      addTearDown(c.dispose);
      c.read(_who.notifier).set(const OsUser(id: 'u1', name: 'Jordan Smith'));
      c.listen(lisaDraftProvider('m1'), (_, _) {});
      c.read(lisaDraftProvider('m1').notifier).setText('Privileged: what does the client admit?');
      expect(c.read(lisaDraftProvider('m1')).text, isNotEmpty);
      c.read(_who.notifier).set(null); // signed out
      expect(c.read(lisaDraftProvider('m1')).text, isEmpty);
      c.read(lisaDraftProvider('m1').notifier).setText('Mine');
      c.read(_who.notifier).set(const OsUser(id: 'u2', name: 'Anika Rao')); // someone else signs in
      expect(c.read(lisaDraftProvider('m1')).text, isEmpty);
    });

    testWidgets('the plan sheet stays up while the objective is on its way', (tester) async {
      final gate = Completer<void>();
      final rig = await _pump(
        tester,
        _Rig(
          api: (req, body) async {
            await gate.future;
            return (200, {'plan': 'p9'});
          },
          messages: [
            _msg(
              'r1',
              role: 'lisa',
              content: 'Consents needed.',
              created: '2026-10-17 09:01:00.000Z',
              actions: [
                {'kind': 'objective', 'label': 'Run this as a plan', 'objective': 'Obtain the consents'},
              ],
            ),
            _msg('q1'),
          ],
        ),
      );
      await tester.tap(find.text('Run this as a plan'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Plan it'));
      await tester.pump();
      // A tap outside and a swipe down while it goes: the sheet stays.
      await tester.tapAt(const Offset(20, 40));
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.text('Obtain the consents'), findsOneWidget, reason: 'tap outside');
      await tester.fling(find.text('Obtain the consents'), const Offset(0, 500), 2000);
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.text('Obtain the consents'), findsOneWidget);
      gate.complete();
      await tester.pumpAndSettle();
      expect(find.text('Obtain the consents'), findsNothing);
      expect(rig.container.read(pendingObjectivesProvider)['m1']?.planId, 'p9');
    });

    testWidgets('an empty thread suggests questions, which go into the composer', (tester) async {
      final rig = await _pump(tester, _Rig());
      expect(find.text('Ask Lisa about this matter.'), findsOneWidget);
      await tester.tap(find.text('Which deadlines are coming up?'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'Which deadlines are coming up?');
      expect(rig.requests, isEmpty);
    });

    testWidgets('scrolled up, "Jump to latest" brings the newest back; a new reply says so', (tester) async {
      final messages = [
        for (var i = 30; i >= 1; i--) ...[
          _msg('r$i', role: 'lisa', content: 'Answer number $i.\n\nIt has a second paragraph.', created: '2026-10-17 09:${i.toString().padLeft(2, '0')}:30.000Z'),
          _msg('q$i', content: 'Question $i', created: '2026-10-17 09:${i.toString().padLeft(2, '0')}:00.000Z'),
        ],
      ];
      final rig = await _pump(tester, _Rig(messages: messages));
      expect(find.text('Jump to latest'), findsOneWidget);
      expect(tester.widget<AnimatedOpacity>(find.ancestor(of: find.text('Jump to latest'), matching: find.byType(AnimatedOpacity))).opacity, 0);

      await tester.drag(find.byType(ListView).first, const Offset(0, 900));
      await tester.pumpAndSettle();
      expect(tester.widget<AnimatedOpacity>(find.ancestor(of: find.text('Jump to latest'), matching: find.byType(AnimatedOpacity))).opacity, 1);

      rig.push([
        _msg('r31', role: 'lisa', content: 'A late answer.', created: '2026-10-17 10:00:30.000Z'),
        ...messages,
      ]);
      await tester.pumpAndSettle();
      expect(find.text('New reply'), findsOneWidget);

      await tester.tap(find.text('New reply'));
      await tester.pumpAndSettle();
      expect(find.text('A late answer.'), findsOneWidget);
      expect(tester.widget<AnimatedOpacity>(find.ancestor(of: find.text('Jump to latest'), matching: find.byType(AnimatedOpacity))).opacity, 0);
    });

    testWidgets('a thread that cannot load says so; one walled off says no access', (tester) async {
      await _pump(tester, _Rig(messagesError: ApiError.fromResponse(500, '')));
      expect(find.text("Couldn't load the conversation"), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      await _pump(tester, _Rig(messagesError: ApiError.fromResponse(403, '')));
      expect(find.text(ApiError.forbiddenMessage), findsOneWidget);
    });
  });

  group('the composer', () {
    testWidgets('send is off while empty and while the question is on its way; the field grows to six lines', (tester) async {
      final gate = Completer<void>();
      final rig = await _pump(
        tester,
        _Rig(
          api: (req, body) async {
            await gate.future;
            return (200, {'id': 'q1'});
          },
        ),
      );
      final field = tester.widget<TextField>(_field);
      expect([field.minLines, field.maxLines], [1, 6]);
      expect(_sendEnabled(tester), isFalse);

      await tester.enterText(_field, '   ');
      await tester.pump();
      expect(_sendEnabled(tester), isFalse, reason: 'spaces are not a question');

      await tester.enterText(_field, 'Which documents mention assignment?');
      await tester.pump();
      expect(_sendEnabled(tester), isTrue);

      await tester.tap(_send);
      await tester.pump();
      expect(_sendEnabled(tester), isFalse);
      await tester.tap(_send, warnIfMissed: false);
      await tester.pump();
      expect(rig.requests, [('POST', '/api/os/matters/m1/messages')]);
      expect(jsonDecode(rig.bodies.single), {'content': 'Which documents mention assignment?'});

      gate.complete();
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, isEmpty);
      expect(_sendEnabled(tester), isFalse);
    });

    testWidgets('a question the server refuses keeps its words and says why', (tester) async {
      await _pump(tester, _Rig(api: (req, body) async => (403, <String, Object>{})));
      await tester.enterText(_field, 'Status?');
      await tester.pump();
      await tester.tap(_send);
      await tester.pumpAndSettle();
      expect(find.text(ApiError.forbiddenMessage), findsOneWidget);
      expect(tester.widget<TextField>(_field).controller!.text, 'Status?');
      expect(_sendEnabled(tester), isTrue);
    });

    testWidgets('attachments_upload_before_send_and_cap_at_10', (tester) async {
      final tmp = Directory.systemTemp.createTempSync('lisa_test_');
      addTearDown(() => tmp.deleteSync(recursive: true));
      var made = 0;
      final rig = _Rig(
        api: (req, body) async {
          if (req.url.path.endsWith('/sources')) {
            return (200, {'created': [for (var i = 0; i < _filesIn(body); i++) 'src${++made}']});
          }
          return (200, {'id': 'q1'});
        },
      );
      rig.backend.files = [
        for (var i = 1; i <= 12; i++) PickedPath(path: (File('${tmp.path}/Exhibit $i.pdf')..writeAsBytesSync(List.filled(i, 7))).path, name: 'Exhibit $i.pdf'),
      ];
      await _pump(tester, rig);

      await tester.tap(find.byTooltip('Attach files'));
      await tester.pumpAndSettle();
      expect(find.text('Attach to your question'), findsOneWidget);
      await tester.tap(find.text('Files'));
      await _settleIo(tester, until: () => rig.container.read(lisaDraftProvider('m1')).files.isNotEmpty);

      final files = rig.container.read(lisaDraftProvider('m1')).files;
      expect(files.map((f) => f.name), [for (var i = 1; i <= 10; i++) 'Exhibit $i.pdf']);
      expect(find.text('Up to 10 files per question. 2 files were not attached.'), findsOneWidget);
      expect(tester.widget<IconButton>(find.widgetWithIcon(IconButton, Icons.attach_file_rounded)).onPressed, isNull, reason: 'ten is the most');
      expect(rig.requests, isEmpty, reason: 'nothing goes until Send');
      // Files alone are enough to ask about.
      expect(_sendEnabled(tester), isTrue);

      await tester.enterText(_field, 'Which of these mention assignment?');
      await tester.pump();
      await tester.tap(_send);
      await _settleIo(tester, until: () => rig.requests.any((r) => r.$2.endsWith('/messages')));

      // The files go into the matter record first (in batches of five), then the question with them.
      expect(rig.requests, [
        ('POST', '/api/os/matters/m1/sources'),
        ('POST', '/api/os/matters/m1/sources'),
        ('POST', '/api/os/matters/m1/messages'),
      ]);
      expect(rig.bodies[0], contains('name="origin"\r\n\r\nchat'));
      expect(rig.bodies[0], contains('name="folder"\r\n\r\nlisa-chat'));
      expect(_filesIn(rig.bodies[0]) + _filesIn(rig.bodies[1]), 10);
      final sent = jsonDecode(rig.bodies[2]) as Map<String, dynamic>;
      expect(sent['content'], 'Which of these mention assignment?');
      expect(sent['attachments'], [
        for (var i = 1; i <= 10; i++) {'source': 'src$i', 'name': 'Exhibit $i.pdf', 'size': i},
      ]);
      expect(rig.container.read(lisaDraftProvider('m1')).files, isEmpty);
      // Chat files show in the composer, not as rows in the Documents tab.
      expect(rig.container.read(matterUploadsProvider('m1')), isEmpty);
    });

    testWidgets('a file that does not go stops the question; sending again adds only that file', (tester) async {
      final tmp = Directory.systemTemp.createTempSync('lisa_test_');
      addTearDown(() => tmp.deleteSync(recursive: true));
      var fail = true;
      final rig = _Rig(
        api: (req, body) async {
          if (req.url.path.endsWith('/sources')) {
            if (fail && body.contains('B.pdf')) return (422, {'error': 'B.pdf could not be added'});
            return (200, {'created': body.contains('A.pdf') ? ['srcA'] : ['srcB']});
          }
          return (200, {'id': 'q1'});
        },
      );
      rig.backend.files = [
        for (final n in ['A.pdf', 'B.pdf']) PickedPath(path: (File('${tmp.path}/$n')..writeAsBytesSync([1, 2, 3])).path, name: n),
      ];
      await _pump(tester, rig);
      await tester.tap(find.byTooltip('Attach files'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Files'));
      await _settleIo(tester, until: () => rig.container.read(lisaDraftProvider('m1')).files.length == 2);

      rig.requests.clear();
      await tester.enterText(_field, 'Compare these');
      await tester.pump();
      await tester.tap(_send);
      await _settleIo(tester, until: () => !rig.container.read(lisaDraftProvider('m1')).busy);
      expect(rig.requests.where((r) => r.$2.endsWith('/messages')), isEmpty);
      expect(find.text('B.pdf could not be added'), findsOneWidget);
      expect(tester.widget<TextField>(_field).controller!.text, 'Compare these');

      fail = false;
      final before = rig.requests.length;
      await tester.tap(_send);
      await _settleIo(tester, until: () => rig.requests.any((r) => r.$2.endsWith('/messages')));
      final after = rig.bodies.sublist(before);
      expect(after.where((b) => b.contains('A.pdf') && b.contains('filename=')), isEmpty, reason: 'A is in the matter already');
      final sent = jsonDecode(after.last) as Map<String, dynamic>;
      expect((sent['attachments'] as List).map((a) => (a as Map)['source']), unorderedEquals(['srcA', 'srcB']));
    });

    testWidgets('a file of the wrong kind is turned down with its reason and never attached', (tester) async {
      final tmp = Directory.systemTemp.createTempSync('lisa_test_');
      addTearDown(() => tmp.deleteSync(recursive: true));
      final rig = _Rig();
      rig.backend.files = [
        PickedPath(path: (File('${tmp.path}/setup.exe')..writeAsBytesSync([1])).path, name: 'setup.exe'),
        PickedPath(path: (File('${tmp.path}/empty.pdf')..writeAsBytesSync([])).path, name: 'empty.pdf'),
        PickedPath(path: (File('${tmp.path}/Lease.pdf')..writeAsBytesSync([1, 2])).path, name: 'Lease.pdf'),
      ];
      await _pump(tester, rig);
      await tester.tap(find.byTooltip('Attach files'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Files'));
      await _settleIo(tester, until: () => rig.container.read(lisaDraftProvider('m1')).files.isNotEmpty);
      expect(rig.container.read(lisaDraftProvider('m1')).files.map((f) => f.name), ['Lease.pdf']);
      expect(find.textContaining('setup.exe is not a file type CouncilGPT can read'), findsOneWidget);
      expect(find.textContaining('empty.pdf'), findsOneWidget);
      expect(find.text('Ask about the attached files'), findsOneWidget);

      await tester.tap(find.byTooltip('Remove Lease.pdf'));
      await _settleIo(tester, until: () => rig.container.read(lisaDraftProvider('m1')).files.isEmpty);
      expect(rig.container.read(lisaDraftProvider('m1')).files, isEmpty);
      expect(rig.requests, isEmpty);
    });

    testWidgets('the draft is kept when the tab is left and opened again', (tester) async {
      usePhone(tester);
      final rig = _Rig();
      final app = await rig.build();
      final show = ValueNotifier(true);
      await tester.pumpWidget(
        ProviderScope(
          overrides: (app as ProviderScope).overrides,
          child: themed(
            Scaffold(
              body: ValueListenableBuilder<bool>(
                valueListenable: show,
                builder: (_, on, _) => on ? const LisaThread(matterId: 'm1') : const Text('Documents'),
              ),
            ),
            scaffold: false,
            disableAnimations: true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(_field, 'Half a question');
      show.value = false;
      await tester.pumpAndSettle();
      show.value = true;
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(_field).controller!.text, 'Half a question');
    });
  });

  group('helpers', () {
    Message m(Map<String, dynamic> json) => Message.fromRecord(RecordModel.fromJson(json));

    test('a question in flight gets a reply row in front of it', () {
      final entries = threadEntries([m(_msg('q1', status: 'pending'))]);
      expect(entries.map((e) => e.key), ['awaiting-q1', 'q1']);
      expect(threadEntries([m(_msg('r1', role: 'lisa', status: 'running')), m(_msg('q1', status: 'running'))]).map((e) => e.key), ['r1', 'q1']);
      expect(threadEntries([m(_msg('q1'))]).map((e) => e.key), ['q1']);
    });

    test('what Lisa is reading', () {
      final q = m(_msg('q1', attachments: [
        {'source': 's', 'name': 'a.pdf', 'size': 1},
      ]));
      expect(readingLabel(q, 9), 'Lisa is reading the attached file');
      expect(readingLabel(m(_msg('q1')), 0), 'Lisa is reading the matter record');
      expect(readingLabel(null, 1), 'Lisa is reading the 1 document in the matter record');
      expect(readingLabel(null, 14), 'Lisa is reading 14 documents in the matter record');
    });

    test('copied text has no citation marks', () {
      expect(plainMessageText('Consent is needed [[E:abc123]] under 14.2 [P1] for [I:iss1] the sale.'), 'Consent is needed under 14.2 for the sale.');
    });

    test('actions sort into notes, plan buttons and follow-ups', () {
      final a = ReplyActions.of(
        m(_msg('r1', role: 'lisa', actions: [
          {'kind': 'verification', 'status': 'partly_verified', 'label': 'Accuracy check: 1 statement could not be confirmed'},
          {'kind': 'objective', 'label': 'Run this as a plan', 'objective': 'Get consents'},
          {'kind': 'ask', 'label': 'Who?'},
          {'kind': 'remembered', 'label': 'Client prefers email', 'scope': 'matter'},
          {'kind': 'graph', 'label': 'Followed 3 links'},
        ])),
      );
      expect(verificationPassed(a.verification!), isFalse);
      expect(a.objectives.single.objective, 'Get consents');
      expect(a.followUps.single.label, 'Who?');
      expect(a.remembered.single.label, 'Client prefers email');
      expect(a.graph?.label, 'Followed 3 links');
    });
  });
}
