import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/app/platform_only_screen.dart' show webLauncherProvider;
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/today/today_data.dart' show todayClockProvider;
import 'package:councilgpt_os/features/work/work_export.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app/app_rig.dart' show firmJson;
import '../core/live_test.dart' show FakeConnectivity;
import '../ui/harness.dart';

/// One request the screen sent through `/api/os`.
class Sent {
  const Sent(this.method, this.path, this.query, this.body);

  final String method;
  final String path;
  final Map<String, String> query;
  final Object? body;

  @override
  String toString() => '$method $path${query.isEmpty ? '' : '?$query'} $body';
}

final fixedNow = DateTime.utc(2026, 10, 18, 9);

/// The matter every tab test is about.
Map<String, dynamic> matterRecord({String status = 'active', bool hold = false, String partner = 'u1'}) => {
  'id': 'm1',
  'collectionName': 'matters',
  'name': 'Project Helsinki',
  'number': '23-0412',
  'status': status,
  'lisa_state': 'idle',
  'team': ['u1', 'u2'],
  'responsible_partner': partner,
  'legal_hold': hold,
  'classification': 'privileged_confidential',
  'health': {'sources_total': 9, 'cost_usd': 4.2},
};

/// A tab (or any widget) with everything it reads answered from memory, and
/// every write recorded and answered by [api].
class TabRig {
  TabRig({
    this.lists = const {},
    this.records = const {},
    this.role = 'partner',
    this.api,
    this.firm,
    this.forbidden = const {},
    this.extra = const [],
  });

  /// More overrides, after the rig's own (a fake microphone for dictation).
  final List<Override> extra;

  /// Collection to records; filters of the form `field = "value"` are applied.
  final Map<String, List<Map<String, dynamic>>> lists;

  /// `collection/id` to record (the matter is always there).
  final Map<String, Map<String, dynamic>> records;
  final String role;
  final Future<http.Response> Function(http.Request req)? api;
  final Map<String, dynamic>? firm;
  final Set<String> forbidden;

  final sent = <Sent>[];
  final shared = <(String, String)>[];
  final launched = <Uri>[];

  Map<String, dynamic> _matter = matterRecord();

  set matter(Map<String, dynamic> m) => _matter = m;

  static bool _matches(Map<String, dynamic> r, String filter) {
    for (final m in RegExp(r'(\w+) (=|!=) "([^"]*)"').allMatches(filter)) {
      final field = m[1]!;
      if (!r.containsKey(field)) {
        if (m[2] == '=' && m[3]!.isNotEmpty) return false;
        continue;
      }
      final v = '${r[field]}';
      if (m[2] == '=' ? v != m[3] : v == m[3]) return false;
    }
    return true;
  }

  Future<Widget> build(Widget child, {bool dark = false, double textScale = 1}) async {
    SharedPreferences.setMockInitialValues({'site': 'us'});
    final prefs = await SharedPreferences.getInstance();
    final me = OsUser(id: 'u1', name: 'Jordan Smith', role: Role.fromWire(role), firm: 'f1');
    return ProviderScope(
      // A fresh scope each time: a second rig in one test must not reuse the first's.
      key: UniqueKey(),
      overrides: [
        connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
        meProvider.overrideWithValue(me),
        sharedPreferencesProvider.overrideWithValue(prefs),
        todayClockProvider.overrideWithValue(() => fixedNow),
        webLauncherProvider.overrideWithValue((uri) async {
          launched.add(uri);
          return true;
        }),
        shareFileProvider.overrideWithValue((path, name, {origin}) async => shared.add((path, name))),
        liveRecordProvider.overrideWith((ref, q) {
          if (forbidden.contains('${q.collection}/${q.id}')) return Stream<RecordModel>.error(ApiError.fromResponse(403, ''));
          if (q.collection == 'firms') return Stream.value(RecordModel.fromJson(firm ?? firmJson()));
          if (q.collection == 'matters' && q.id == 'm1') return Stream.value(RecordModel.fromJson(_matter));
          if (q.collection == 'users' && !records.containsKey('users/${q.id}')) return Stream.value(RecordModel.fromJson({'id': q.id, 'collectionName': 'users', 'name': q.id == 'u2' ? 'Asha Rao' : 'Jordan Smith'}));
          final r = records['${q.collection}/${q.id}'] ??
              (lists[q.collection] ?? const <Map<String, dynamic>>[]).where((x) => x['id'] == q.id).firstOrNull;
          return r == null ? Stream<RecordModel>.error(ApiError.fromResponse(404, '')) : Stream.value(RecordModel.fromJson(r));
        }),
        liveListProvider.overrideWith(
          (ref, q) => Stream.value([
            for (final r in lists[q.collection] ?? const <Map<String, dynamic>>[])
              if (_matches(r, q.filter)) RecordModel.fromJson(r),
          ]),
        ),
        osApiProvider.overrideWithValue(
          OsApi(
            baseUrl: 'https://site.test',
            client: MockClient((req) async {
              // Multipart uploads (a dictation) are not JSON.
              final json = (req.headers['content-type'] ?? '').contains('json');
              final body = req.body.isEmpty || !json ? null : jsonDecode(req.body);
              sent.add(Sent(req.method, req.url.path, req.url.queryParameters, body));
              return api?.call(req) ?? http.Response(jsonEncode({'ok': true}), 200, headers: {'content-type': 'application/json'});
            }),
            token: () => 't',
            refresh: () async => true,
            onSignedOut: () {},
            tempDir: () async => Directory.systemTemp.createTemp('m13'),
          ),
        ),
        ...extra,
      ],
      child: themed(Scaffold(body: child), scaffold: false, disableAnimations: true, dark: dark, textScale: textScale),
    );
  }

  /// Writes only (reads go through PocketBase).
  List<Sent> get writes => [for (final s in sent) if (s.method != 'GET') s];
}

http.Response jsonResponse(Object body, [int status = 200]) => http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});

Future<void> pumpTab(WidgetTester tester, TabRig rig, Widget tab, {bool dark = false, double textScale = 1, Size size = const Size(390, 844)}) async {
  usePhone(tester, width: size.width, height: size.height);
  await tester.pumpWidget(await rig.build(tab, dark: dark, textScale: textScale));
  await tester.pumpAndSettle();
}

/// Lets real file and network work finish: the test clock does not run it.
Future<void> settleIo(WidgetTester tester, {bool Function()? until}) async {
  for (var i = 0; i < 40; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
    // A spinner may be turning while the work runs, so no settling here.
    await tester.pump(const Duration(milliseconds: 50));
    if (until != null && until()) break;
  }
  await tester.pumpAndSettle();
}

/// Scrolls [finder] into view clear of a bar pinned at the foot, then taps it.
Future<void> reveal(WidgetTester tester, Finder finder, {bool tap = true}) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  final height = tester.view.physicalSize.height / tester.view.devicePixelRatio;
  if (tester.getCenter(finder).dy > height - 170) {
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -200));
    await tester.pumpAndSettle();
  }
  if (tap) {
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }
}
