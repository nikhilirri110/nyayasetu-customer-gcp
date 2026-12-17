// Opt-in: talks to a real backend (see live_backend_test.dart for the flags).
//
//   flutter test test/core/live_realtime_backend_test.dart \
//     --dart-define=OS_LIVE_URL=http://localhost:3100 \
//     --dart-define=OS_LIVE_EMAIL=<seed user email> \
//     --dart-define=OS_LIVE_PASSWORD=<seed user password>
import 'dart:io';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/cache/query_cache.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import 'live_test.dart' show FakeConnectivity, until;
import 'pb_client_test.dart' show container;

const _url = String.fromEnvironment('OS_LIVE_URL');
const _email = String.fromEnvironment('OS_LIVE_EMAIL');
const _password = String.fromEnvironment('OS_LIVE_PASSWORD');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null; // flutter_test answers every request with 400 unless this is cleared
  final skip = (_url.isEmpty || _email.isEmpty || _password.isEmpty)
      ? 'Set OS_LIVE_URL, OS_LIVE_EMAIL and OS_LIVE_PASSWORD (see the top of this file)'
      : null;

  test('a live list loads from PocketBase, subscribes, and survives a resume', () async {
    final dir = await Directory.systemTemp.createTemp('os_live');
    addTearDown(() => dir.delete(recursive: true));
    final c = await container(prefs: {siteKey: _url}, overrides: [
      connectivitySourceProvider.overrideWithValue(FakeConnectivity()),
      queryCacheDirectoryProvider.overrideWithValue(() async => dir),
    ]);
    final res = await c.read(osApiProvider).post<Map<String, dynamic>>('/auth/login', {'action': 'password', 'email': _email, 'password': _password});
    c.read(authStoreProvider).save(res['token'] as String, RecordModel.fromJson(res['record'] as Map<String, dynamic>));

    final lifecycle = c.read(appLifecycleProvider);
    final seen = <AsyncValue<List<RecordModel>>>[];
    final sub = c.listen(liveListProvider(const LiveQuery('matters', perPage: 20)), (_, n) => seen.add(n), fireImmediately: true);
    addTearDown(sub.close);
    await until(() => seen.any((v) => v.hasValue), reason: 'matters loaded', within: const Duration(seconds: 15));
    expect(seen.last.hasError, isFalse);

    await lifecycle.resume();
    await until(() => seen.last.hasValue && !seen.last.isLoading, reason: 'reloaded after resume', within: const Duration(seconds: 15));
    expect(seen.last.hasError, isFalse);
    expect(c.read(authStoreProvider).token, isNotEmpty, reason: 'the refreshed session is kept');
  }, skip: skip);
}
