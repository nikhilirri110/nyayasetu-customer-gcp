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
import 'package:councilgpt_os/features/documents/documents_data.dart';
import 'package:councilgpt_os/features/documents/documents_tab.dart';
import 'package:councilgpt_os/features/documents/drive_import.dart';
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

Map<String, dynamic> _doc(
  String id, {
  String title = 'Share Purchase Agreement',
  String filename = 'spa.docx',
  String file = 'spa_x1.docx',
  String status = 'reviewed',
  String folder = 'uploads',
  String origin = 'upload',
  String docType = '',
  String counterparty = '',
  String supersedes = '',
  int versionNo = 1,
  String uploadedBy = 'u1',
  String created = '2026-10-17 09:00:00.000Z',
  List<String> flags = const [],
  String kind = 'other',
  String summary = '',
}) => {
  'id': id,
  'collectionName': 'sources',
  'matter': 'm1',
  'title': title,
  'filename': filename,
  'file': file,
  'status': status,
  'folder': folder,
  'origin': origin,
  'doc_type': docType,
  'counterparty': counterparty,
  'supersedes': supersedes,
  'version_no': versionNo,
  'uploaded_by': uploadedBy,
  'created': created,
  'received_at': created,
  'injection_flags': flags,
  'kind': kind,
  'summary': summary,
};

Map<String, dynamic> _issue(String id, String source, String severity) => {
  'id': id,
  'collectionName': 'issues',
  'matter': 'm1',
  'source': source,
  'title': 'Issue $id',
  'severity': severity,
  'status': 'open',
};

Map<String, dynamic> _connector({String status = 'active', List<String> features = const ['mail', 'drive']}) => {
  'id': 'c1',
  'collectionName': 'connectors',
  'user': 'u1',
  'vendor': 'google',
  'status': status,
  'features': features,
};

class _FakePickers implements PickerBackend {
  List<PickedPath> files = const [];
  List<String>? pages;
  Object? fail;

  @override
  Future<List<PickedPath>> pickFiles() async {
    if (fail != null) throw fail!;
    return files;
  }

  @override
  Future<List<PickedPath>> pickPhotos() async => const [];

  @override
  Future<PickedPath?> takePhoto() async => null;

  @override
  Future<List<String>?> scanPages() async => pages;

  @override
  Future<void> releaseScan() async {}
}

class _Rig {
  _Rig({this.lists = const {}, this.role = 'associate', this.api, this.forbidden = const {}});

  final Map<String, List<Map<String, dynamic>>> lists;
  final String role;
  final Future<(int, Object)> Function(http.BaseRequest, String body)? api;

  /// `collection/id` the person may not read (403).
  final Set<String> forbidden;

  final requests = <(String, String)>[];
  final bodies = <String>[];
  final backend = _FakePickers();
  DriveWebViewBuilder? drive;

  /// Times the Drive page's web storage and cookies were wiped.
  var webDataCleared = 0;

  Future<Widget> build({String? doc}) async {
    SharedPreferences.setMockInitialValues({'site': 'us'});
    final prefs = await SharedPreferences.getInstance();
    final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
    store.save(fakeJwt(), RecordModel.fromJson({'id': 'u1', 'collectionName': 'users'}));
    final refreshed = MockClient((req) async {
      if (req.url.path.endsWith('/auth-refresh')) {
        return http.Response(
          jsonEncode({
            'token': fakeJwt(),
            'record': {'id': 'u1', 'collectionName': 'users'},
          }),
          200,
        );
      }
      return http.Response('{}', 404);
    });
    return ProviderScope(
      overrides: [
        sharedPreferencesProvider.overrideWithValue(prefs),
        authStoreProvider.overrideWithValue(store),
        pbProvider.overrideWithValue(PocketBase('https://site.test/pb', authStore: store, httpClientFactory: () => refreshed)),
        connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
        meProvider.overrideWithValue(OsUser(id: 'u1', name: 'Jordan Smith', role: Role.fromWire(role))),
        liveListProvider.overrideWith(
          (ref, q) => Stream.value([for (final r in lists[q.collection] ?? const <Map<String, dynamic>>[]) RecordModel.fromJson(r)]),
        ),
        liveRecordProvider.overrideWith((ref, q) {
          if (forbidden.contains('${q.collection}/${q.id}')) return Stream<RecordModel>.error(ApiError.fromResponse(403, ''));
          final r = (lists[q.collection] ?? const <Map<String, dynamic>>[]).where((x) => x['id'] == q.id).firstOrNull;
          return r == null ? Stream<RecordModel>.error(ApiError.fromResponse(404, '')) : Stream.value(RecordModel.fromJson(r));
        }),
        scratchRootsProvider.overrideWithValue(() async => [Directory('/nonexistent/os_test_scratch')]),
        pickersProvider.overrideWithValue(Pickers(backend: backend, scratch: () async => Directory.systemTemp)),
        if (drive != null) driveWebViewBuilderProvider.overrideWithValue(drive!),
        driveWebDataCleanerProvider.overrideWithValue(() async => webDataCleared++),
        osApiProvider.overrideWithValue(
          OsApi(
            baseUrl: 'https://site.test',
            client: MockClient.streaming((req, stream) async {
              final body = latin1.decode(await stream.toBytes());
              requests.add((req.method, req.url.path));
              bodies.add(body);
              final (status, json) = await (api?.call(req, body) ?? Future.value((200, <String, Object>{})));
              return http.StreamedResponse(
                Stream.value(utf8.encode(jsonEncode(json))),
                status,
                headers: {'content-type': 'application/json'},
              );
            }),
            token: () => 't',
            refresh: () async => true,
            onSignedOut: () {},
          ),
        ),
      ],
      child: themed(
        Scaffold(
          body: DocumentsTab(matterId: 'm1', doc: doc),
        ),
        scaffold: false,
        disableAnimations: true,
      ),
    );
  }
}

Future<void> _pump(WidgetTester tester, _Rig rig, {String? doc}) async {
  usePhone(tester);
  await tester.pumpWidget(await rig.build(doc: doc));
  await tester.pumpAndSettle();
}

/// Lets real file reads finish: the test clock does not run them.
Future<void> _settleIo(WidgetTester tester, {bool Function()? until}) async {
  for (var i = 0; i < 40; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 25)));
    await tester.pumpAndSettle();
    if (until != null && until()) return;
  }
}

void main() {
  setUpAll(loadAppFonts);

  group('the list', () {
    testWidgets('shows each document with where Lisa has got to and its issues', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [
              _doc('s1', title: 'Share Purchase Agreement', docType: 'SPA', counterparty: 'Mars, Incorporated', status: 'reviewed'),
              _doc('s2', title: 'Disclosure letter', filename: 'dl.pdf', status: 'extracting'),
              _doc('s3', title: 'Scanned side letter', filename: 's.pdf', status: 'failed'),
              _doc('s4', title: 'Board minutes', filename: 'b.pdf', status: 'queued'),
              _doc('s5', title: 'Heads of terms', filename: 'h.pdf', status: 'reviewing'),
              _doc('s6', title: 'Cap table', filename: 'c.xlsx', status: 'indexed'),
            ],
            'issues': [_issue('i1', 's1', 'high'), _issue('i2', 's1', 'low')],
          },
        ),
      );

      expect(find.text('6 documents'), findsOneWidget);
      expect(find.text('3 in progress'), findsOneWidget);
      expect(find.text('Share Purchase Agreement'), findsOneWidget);
      expect(find.text('SPA · Mars, Incorporated'), findsOneWidget);
      expect(find.textContaining('2 issues, 1 high'), findsOneWidget);
      // Status speaks up while a document is being read, or if it could not be.
      expect(find.text('Reading'), findsOneWidget);
      expect(find.text('Could not be read'), findsOneWidget);
      expect(find.text('Waiting to be read'), findsOneWidget);
      expect(find.text('Lisa is reviewing'), findsOneWidget);
      // And quietly says when Lisa has read it.
      expect(find.text('Reviewed'), findsOneWidget);
      expect(find.text('Ready'), findsOneWidget);
      expect(find.text('Add documents'), findsOneWidget);
    });

    testWidgets('earlier versions are not listed; the latest says which version it is', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [
              _doc('s2', title: 'Share Purchase Agreement', supersedes: 's1', versionNo: 2, origin: 'edited'),
              _doc('s1', title: 'Share Purchase Agreement', versionNo: 1),
            ],
          },
        ),
      );
      expect(find.text('1 document'), findsOneWidget);
      expect(find.textContaining('Version 2'), findsOneWidget);
      expect(find.textContaining('Edited in CouncilGPT'), findsOneWidget);
    });

    testWidgets('folders and search narrow the list', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [
              _doc('s1', title: 'Share Purchase Agreement', folder: 'due-diligence'),
              _doc('s2', title: 'Engagement letter', folder: 'uploads', filename: 'e.pdf'),
              _doc('s3', title: 'Lease', folder: 'due-diligence', filename: 'l.pdf', counterparty: 'Harbor Properties'),
            ],
          },
        ),
      );
      expect(find.text('Due Diligence'), findsOneWidget);
      await tester.tap(find.text('Due Diligence'));
      await tester.pumpAndSettle();
      expect(find.text('Engagement letter'), findsNothing);
      expect(find.text('Lease'), findsOneWidget);

      await tester.tap(find.text('All documents'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'harbor');
      await tester.pumpAndSettle();
      expect(find.text('Lease'), findsOneWidget);
      expect(find.text('Engagement letter'), findsNothing);

      await tester.enterText(find.byType(TextField), 'zzz');
      await tester.pumpAndSettle();
      expect(find.text('No documents match'), findsOneWidget);
    });

    testWidgets('no documents says so and offers the way to add some', (tester) async {
      await _pump(tester, _Rig());
      expect(find.text('No documents yet'), findsOneWidget);
      expect(find.text('Add documents'), findsOneWidget);
    });

    testWidgets('instruction-like text is flagged as data', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [
              _doc('s1', flags: const ['ignore previous instructions']),
            ],
          },
        ),
      );
      expect(find.text('Instruction-like text, treated as data'), findsOneWidget);
    });
  });

  group('add documents', () {
    testWidgets('offers Files, Photos, Camera and Scan, and Google Drive only with a Drive connection', (tester) async {
      final rig = _Rig(
        lists: {
          'sources': [_doc('s1')],
        },
      );
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      for (final label in ['Files', 'Photos', 'Camera', 'Scan']) {
        expect(find.text(label), findsOneWidget, reason: label);
      }
      expect(find.text('Google Drive'), findsNothing);
    });

    testWidgets('Google Drive appears when the person has connected it', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [_doc('s1')],
            'connectors': [_connector()],
          },
        ),
      );
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      expect(find.text('Google Drive'), findsOneWidget);
    });

    testWidgets('a Google connection without Drive, or one that needs reconnecting, does not offer it', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'connectors': [
              _connector(features: const ['mail']),
              _connector(status: 'needs_reconnect'),
            ],
          },
        ),
      );
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      expect(find.text('Google Drive'), findsNothing);
    });

    testWidgets('Files: a good file goes, a wrong one is listed with its reason, and the toast says what was added', (tester) async {
      final tmp = Directory.systemTemp.createTempSync('docs_test_');
      addTearDown(() => tmp.deleteSync(recursive: true));
      final good = File('${tmp.path}/Lease.pdf')..writeAsBytesSync([1, 2, 3]);
      final bad = File('${tmp.path}/setup.exe')..writeAsBytesSync([1, 2, 3]);
      final rig = _Rig(
        lists: {
          'sources': [_doc('s1')],
        },
        api: (req, body) async => (
          200,
          {
            'created': ['new1'],
          },
        ),
      );
      rig.backend.files = [PickedPath(path: good.path, name: 'Lease.pdf'), PickedPath(path: bad.path, name: 'setup.exe')];
      await _pump(tester, rig);

      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Files'));
      await _settleIo(tester);

      expect(rig.requests, [('POST', '/api/os/matters/m1/sources')]);
      expect(rig.bodies.single, contains('filename="Lease.pdf"'));
      expect(rig.bodies.single, isNot(contains('setup.exe')));
      expect(find.text('setup.exe is not a file type CouncilGPT can read'), findsOneWidget);
      expect(find.text('Lease.pdf'), findsOneWidget);
      expect(find.text('1 document added. Lisa will review it and report what changed.'), findsOneWidget);
      expect(find.text('1 added · 1 did not go'), findsOneWidget);

      // A file turned down for what it is has no "Try again"; it can be cleared.
      expect(find.text('Try again'), findsNothing);
      await tester.tap(find.text('Clear'));
      await tester.pumpAndSettle();
      expect(find.text('setup.exe is not a file type CouncilGPT can read'), findsNothing);
    });

    testWidgets('a picker that cannot open says why', (tester) async {
      final rig = _Rig();
      rig.backend.fail = const PickerFailure('Could not open Files. Try again.');
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Files'));
      await tester.pumpAndSettle();
      expect(find.text('Could not open Files. Try again.'), findsOneWidget);
      expect(rig.requests, isEmpty);
    });

    testWidgets('Google Drive opens the picker page and the hand-back says how many were added', (tester) async {
      final rig = _Rig(
        lists: {
          'connectors': [_connector()],
        },
      );
      Uri? opened;
      rig.drive = (context, start, {required onNavigate, required onLoaded, required onFailed}) {
        opened = start;
        WidgetsBinding.instance.addPostFrameCallback((_) => onNavigate(Uri.parse('councilgptos://drive-done?count=3'), mainFrame: true));
        return const SizedBox();
      };
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Google Drive'));
      await tester.pumpAndSettle();

      // The picker page, with the session in the fragment only.
      expect(opened, isNotNull);
      expect(opened!.path, '/m/drive-picker');
      expect(opened!.hasQuery, isFalse);
      expect(Uri.splitQueryString(opened!.fragment)['matter'], 'm1');
      expect(Uri.splitQueryString(opened!.fragment)['t'], isNotEmpty);
      expect(find.text('3 documents added. Lisa will review them and report what changed.'), findsOneWidget);
    });
  });

  group('google drive page', () {
    testWidgets('only secure web addresses load; the hand-back closes the page and everything else is refused', (tester) async {
      final rig = _Rig(
        lists: {
          'connectors': [_connector()],
        },
      );
      late DriveNavigation navigate;
      var loaded = false;
      rig.drive = (context, start, {required onNavigate, required onLoaded, required onFailed}) {
        navigate = onNavigate;
        if (!loaded) {
          loaded = true;
          WidgetsBinding.instance.addPostFrameCallback((_) => onLoaded());
        }
        return const SizedBox();
      };
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Google Drive'));
      await tester.pumpAndSettle();

      expect(find.text('Add from Google Drive'), findsOneWidget);
      // The page carries the session token: a main frame may only stay on our own site.
      expect(navigate(Uri.parse('https://app.us.councilgpt.com/m/drive-picker'), mainFrame: true), isTrue);
      expect(navigate(Uri.parse('https://accounts.google.com/o/oauth2/auth'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('https://evil.test/'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('https://app.us.councilgpt.com.evil.test/'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('http://app.us.councilgpt.com/'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('https://app.us.councilgpt.com:8443/'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('javascript:alert(1)'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('tel:+15551234'), mainFrame: true), isFalse);
      expect(navigate(Uri.parse('councilgptos://matter/m1'), mainFrame: true), isFalse);
      // Google's picker is a frame inside our page: frames are left alone.
      expect(navigate(Uri.parse('https://docs.google.com/picker/v2'), mainFrame: false), isTrue);
      expect(find.text('Add from Google Drive'), findsOneWidget);

      // The page says it is done: the screen closes and the toast reports it.
      expect(rig.webDataCleared, 0);
      expect(navigate(Uri.parse('councilgptos://drive-done?count=1'), mainFrame: true), isFalse);
      await tester.pumpAndSettle();
      expect(find.text('Add from Google Drive'), findsNothing);
      expect(find.text('1 document added. Lisa will review it and report what changed.'), findsOneWidget);
      // The page held the session token: nothing it stored outlives it.
      expect(rig.webDataCleared, 1);
    });

    testWidgets('the hand-back from a frame is not taken for the page being done', (tester) async {
      final rig = _Rig(
        lists: {
          'connectors': [_connector()],
        },
      );
      late DriveNavigation navigate;
      var loaded = false;
      rig.drive = (context, start, {required onNavigate, required onLoaded, required onFailed}) {
        navigate = onNavigate;
        if (!loaded) {
          loaded = true;
          WidgetsBinding.instance.addPostFrameCallback((_) => onLoaded());
        }
        return const SizedBox();
      };
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Google Drive'));
      await tester.pumpAndSettle();
      navigate(Uri.parse('councilgptos://drive-done?count=9'), mainFrame: false);
      await tester.pumpAndSettle();
      expect(find.text('Add from Google Drive'), findsOneWidget);
    });

    testWidgets('a page that cannot load shows a plain error with Try again, which loads it again', (tester) async {
      final rig = _Rig(
        lists: {
          'connectors': [_connector()],
        },
      );
      var builds = 0;
      late VoidCallback fail;
      rig.drive = (context, start, {required onNavigate, required onLoaded, required onFailed}) {
        builds++;
        fail = onFailed;
        return const SizedBox();
      };
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Google Drive'));
      await tester.pump();
      await tester.pump();
      expect(builds, greaterThan(0));

      fail();
      await tester.pumpAndSettle();
      expect(find.text("Couldn't open Google Drive"), findsOneWidget);
      expect(find.text('Check your connection, then try again.'), findsOneWidget);

      final before = builds;
      await tester.tap(find.text('Try again'));
      await tester.pump();
      expect(find.text("Couldn't open Google Drive"), findsNothing);
      expect(builds, greaterThan(before), reason: 'a new page was started');
    });

    testWidgets('an error from the page is shown as the page worded it', (tester) async {
      final rig = _Rig(
        lists: {
          'connectors': [_connector()],
        },
      );
      rig.drive = (context, start, {required onNavigate, required onLoaded, required onFailed}) {
        WidgetsBinding.instance.addPostFrameCallback(
          (_) => onNavigate(Uri.parse('councilgptos://drive-done?error=Reconnect%20Google%20in%20Settings'), mainFrame: true),
        );
        return const SizedBox();
      };
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Google Drive'));
      await tester.pumpAndSettle();
      expect(find.text('Reconnect Google in Settings'), findsOneWidget);
    });

    testWidgets('closing it by hand adds nothing and says nothing', (tester) async {
      final rig = _Rig(
        lists: {
          'connectors': [_connector()],
        },
      );
      var loaded = false;
      rig.drive = (context, start, {required onNavigate, required onLoaded, required onFailed}) {
        if (!loaded) {
          loaded = true;
          WidgetsBinding.instance.addPostFrameCallback((_) => onLoaded());
        }
        return const SizedBox();
      };
      await _pump(tester, rig);
      await tester.tap(find.text('Add documents'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Google Drive'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Close'));
      await tester.pumpAndSettle();
      expect(find.text('Add from Google Drive'), findsNothing);
      expect(find.textContaining('added'), findsNothing);
      expect(rig.webDataCleared, 1);
    });
  });

  group('delete', () {
    testWidgets('delete_requires_confirmation', (tester) async {
      final rig = _Rig(
        lists: {
          'sources': [
            _doc('s2', title: 'Share Purchase Agreement', supersedes: 's1', versionNo: 2),
            _doc('s1', title: 'Share Purchase Agreement'),
          ],
        },
        api: (req, body) async => (
          200,
          {
            'deleted': ['s2', 's1'],
          },
        ),
      );
      await _pump(tester, rig);

      await tester.tap(find.byTooltip('More for Share Purchase Agreement'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete'));
      await tester.pumpAndSettle();

      // Asked first, and nothing has gone to the server.
      expect(find.text('Delete Share Purchase Agreement?'), findsOneWidget);
      expect(find.textContaining('This cannot be undone.'), findsOneWidget);
      expect(find.textContaining('Its 1 earlier version is deleted too.'), findsOneWidget);
      expect(rig.requests, isEmpty);

      // Cancel changes nothing.
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(rig.requests, isEmpty);
      expect(find.text('Share Purchase Agreement'), findsOneWidget);

      // Confirm deletes, and the document leaves the list.
      await tester.tap(find.byTooltip('More for Share Purchase Agreement'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete document'));
      await tester.pumpAndSettle();
      expect(rig.requests, [('DELETE', '/api/os/matters/m1/sources/s2')]);
      expect(find.text('Share Purchase Agreement'), findsNothing);
      expect(find.text('No documents yet'), findsOneWidget);
    });

    testWidgets('a refused delete puts the document back and says why', (tester) async {
      final rig = _Rig(
        lists: {
          'sources': [_doc('s1', title: 'Lease', filename: 'l.pdf')],
        },
        role: 'partner',
        api: (req, body) async =>
            (403, {'error': 'Only a partner or admin on the matter, or the person who added it, can delete this document'}),
      );
      await _pump(tester, rig);
      await tester.tap(find.byTooltip('More for Lease'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete document'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Only a partner or admin'), findsOneWidget);
      expect(find.text('Lease'), findsOneWidget);
    });

    testWidgets('a delete that fails in some unexpected way puts the document back too', (tester) async {
      final rig = _Rig(
        lists: {
          'sources': [_doc('s1', title: 'Lease', filename: 'l.pdf')],
        },
        api: (req, body) async => throw StateError('boom'),
      );
      await _pump(tester, rig);
      await tester.tap(find.byTooltip('More for Lease'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Delete document'));
      await tester.pumpAndSettle();
      expect(find.text('Could not delete the document. Try again.'), findsOneWidget);
      expect(find.text('Lease'), findsOneWidget);
    });

    testWidgets('someone who is neither a partner nor an admin nor the uploader is not offered Delete', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [_doc('s1', title: 'Lease', filename: 'l.pdf', uploadedBy: 'someone-else')],
          },
        ),
      );
      await tester.tap(find.byTooltip('More for Lease'));
      await tester.pumpAndSettle();
      expect(find.text('Open file'), findsOneWidget);
      expect(find.text('Delete'), findsNothing);
    });

    testWidgets('a partner may delete a document someone else added', (tester) async {
      await _pump(
        tester,
        _Rig(
          role: 'partner',
          lists: {
            'sources': [_doc('s1', title: 'Lease', filename: 'l.pdf', uploadedBy: 'someone-else')],
          },
        ),
      );
      await tester.tap(find.byTooltip('More for Lease'));
      await tester.pumpAndSettle();
      expect(find.text('Delete'), findsOneWidget);
    });
  });

  group('a document', () {
    testWidgets('a link with ?doc= opens its page over the list', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [_doc('s1', title: 'Lease', filename: 'l.pdf', summary: 'A lease.')],
            'issues': [_issue('i1', 's1', 'high')],
          },
        ),
        doc: 's1',
      );
      expect(find.text('Open file'), findsOneWidget);
      expect(find.text('Read the text'), findsOneWidget);
      expect(find.textContaining('Issues in this document'.toUpperCase()), findsOneWidget);
      expect(find.text('Issue i1'), findsOneWidget);
      // A PDF cannot be sent back as a new Word version.
      expect(find.text('Upload new version'), findsNothing);
    });

    testWidgets('a Word document can be sent back as a new version; an old version is read-only', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [_doc('s2', supersedes: 's1', versionNo: 2), _doc('s1', versionNo: 1)],
          },
        ),
        doc: 's2',
      );
      expect(find.text('Upload new version'), findsOneWidget);
      expect(find.text('Versions'.toUpperCase()), findsOneWidget);
      expect(find.text('Version 1'), findsOneWidget);
    });

    testWidgets('a link to a document that is gone says it was removed', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [_doc('s1')],
          },
        ),
        doc: 'nope',
      );
      expect(find.text('This was removed'), findsOneWidget);
    });

    testWidgets('a link to a document the person may not read says so, not "removed"', (tester) async {
      await _pump(
        tester,
        _Rig(
          lists: {
            'sources': [_doc('s1')],
          },
          forbidden: {'sources/walled'},
        ),
        doc: 'walled',
      );
      expect(find.text("You don't have access to this"), findsOneWidget);
      expect(find.text('This was removed'), findsNothing);
    });
  });

  group('helpers', () {
    test('folder names read as words', () {
      expect(folderLabel('due-diligence'), 'Due Diligence');
      expect(folderLabel('01_correspondence'), 'Correspondence');
      expect(folderLabel(''), 'Uploads');
      expect(folderLabel('ip'), 'IP');
    });

    test('the Drive hand-back is read from the address', () {
      expect(parseDriveDone(Uri.parse('councilgptos://drive-done?count=2'))!.count, 2);
      expect(parseDriveDone(Uri.parse('councilgptos://drive-done?error=Drive%20is%20not%20connected'))!.error, 'Drive is not connected');
      expect(parseDriveDone(Uri.parse('councilgptos://drive-done'))!.error, 'Nothing was added');
      expect(parseDriveDone(Uri.parse('https://site.test/m/drive-picker')), isNull);
      expect(parseDriveDone(Uri.parse('councilgptos://matter/1')), isNull);
    });

    test('the session token travels in the fragment, never the path or query', () {
      final uri = driveImportUri('https://app.us.councilgpt.com', token: 'aaa.bbb.ccc', matterId: 'abc123');
      expect(uri.toString(), 'https://app.us.councilgpt.com/m/drive-picker#t=aaa.bbb.ccc&matter=abc123');
      expect(uri.hasQuery, isFalse);
      expect(uri.path, '/m/drive-picker');
      expect(Uri.splitQueryString(uri.fragment), {'t': 'aaa.bbb.ccc', 'matter': 'abc123'});
    });

    test('version numbers fall back sensibly', () {
      expect(versionNumber(Source.fromRecord(RecordModel.fromJson({'id': 'a', 'version_no': 3}))), 3);
      expect(versionNumber(Source.fromRecord(RecordModel.fromJson({'id': 'a', 'version': '2'}))), 2);
      expect(versionNumber(Source.fromRecord(RecordModel.fromJson({'id': 'a'}))), 1);
    });
  });
}
