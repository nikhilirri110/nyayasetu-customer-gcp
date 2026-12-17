import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/cache/query_cache.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/session.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderListenable;
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import 'fake_pb_server.dart';
import 'pb_client_test.dart' show container, fakeJwt, user;

class NoProtection implements FileProtector {
  final paths = <String>[];
  @override
  Future<void> protect(String path) async => paths.add(path);
}

/// A network check whose first answer arrives only when the test says.
class _SlowFirstCheck implements ConnectivitySource {
  final first = Completer<bool>();
  final changes2 = StreamController<bool>.broadcast();

  @override
  Future<bool> isUp() => first.future;

  @override
  Stream<bool> get changes => changes2.stream;
}

class FakeConnectivity implements ConnectivitySource {
  bool up = true;
  final _changes = StreamController<bool>.broadcast();

  @override
  Future<bool> isUp() async => up;

  @override
  Stream<bool> get changes => _changes.stream;

  void set(bool value) {
    up = value;
    _changes.add(value);
  }
}

/// Polls until [cond] holds; fails the test after [within].
Future<void> until(bool Function() cond, {String? reason, Duration within = const Duration(seconds: 3)}) async {
  final end = DateTime.now().add(within);
  while (!cond()) {
    if (DateTime.now().isAfter(end)) fail('Timed out waiting for: ${reason ?? 'condition'}');
    await Future<void>.delayed(const Duration(milliseconds: 10));
  }
}

Future<void> settle([int ms = 150]) => Future<void>.delayed(Duration(milliseconds: ms));

String jwtIn(Duration d) => fakeJwt(exp: DateTime.now().add(d).millisecondsSinceEpoch ~/ 1000);

const matters = LiveQuery('matters', sort: 'title');

class Rig {
  Rig(this.c, this.server, this.cache, this.dir, this.connectivity);
  final ProviderContainer c;
  final FakePbServer server;
  final QueryCache cache;
  final Directory dir;
  final FakeConnectivity connectivity;

  List<String> ids(AsyncValue<List<RecordModel>> v) => [for (final r in v.requireValue) r.id];
}

/// A container wired to a fake PocketBase, a cache in a temp folder and a fake
/// network. Signed in as `u1` with [token] (a fresh hour-long one by default),
/// unless [signedIn] is false.
Future<Rig> boot({FakePbServer? server, Directory? dir, String? token, bool signedIn = true, String userId = 'u1'}) async {
  server ??= FakePbServer();
  dir ??= await Directory.systemTemp.createTemp('os_cache_test');
  final connectivity = FakeConnectivity();
  final cacheDir = dir;
  final c = await container(
    prefs: {siteKey: 'us'},
    overrides: [
      pbInnerClientProvider.overrideWithValue(server.client),
      connectivitySourceProvider.overrideWithValue(connectivity),
      liveDebounceProvider.overrideWithValue(const Duration(milliseconds: 40)),
      liveRetryDelaysProvider.overrideWithValue(const [Duration(milliseconds: 60), Duration(milliseconds: 150)]),
      pbRequestTimeoutProvider.overrideWithValue(const Duration(milliseconds: 400)),
      queryCacheDirectoryProvider.overrideWithValue(() async => cacheDir),
    ],
  );
  if (signedIn) c.read(authStoreProvider).save(token ?? fakeJwt(), user(userId));
  addTearDown(() async {
    if (cacheDir.existsSync()) await cacheDir.delete(recursive: true).catchError((Object _) => cacheDir);
  });
  return Rig(c, server, QueryCache(directory: () async => cacheDir, protector: NoProtection()), cacheDir, connectivity);
}

List<AsyncValue<T>> watch<T>(ProviderContainer c, ProviderListenable<AsyncValue<T>> p) {
  final seen = <AsyncValue<T>>[];
  final sub = c.listen(p, (_, n) => seen.add(n), fireImmediately: true);
  addTearDown(sub.close);
  return seen;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('live list', () {
    test('debounces_realtime_bursts_to_one_fetch', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue), reason: 'first list');
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty), reason: 'subscribed');
      expect(rig.server.listFetches['matters'], 1);
      expect(rig.server.connections.single.subscriptions.single, startsWith('matters/*'));

      // Lisa writes five records in a burst.
      for (final id in ['b', 'c', 'd', 'e', 'f']) {
        rig.server.records['matters']!.add(rec(id));
        rig.server.emit('matters', 'create', rec(id));
      }
      await until(() => seen.last.hasValue && rig.ids(seen.last).length == 6, reason: 'refetched list');
      await settle();
      expect(rig.server.listFetches['matters'], 2, reason: 'one refetch for the whole burst');
    });

    test('a record that leaves a filtered list drops out live, and one that joins appears', () async {
      final server = FakePbServer()..honourFilters = true;
      server.records['approvals'] = [rec('a1', {'status': 'pending'}), rec('a2', {'status': 'pending'}), rec('a3', {'status': 'approved'})];
      final rig = await boot(server: server);
      const pending = LiveQuery('approvals', filter: 'status = "pending"');
      final seen = watch(rig.c, liveListProvider(pending));
      await until(() => seen.any((v) => v.hasValue), reason: 'first list');
      await until(() => server.liveConnections.any((s) => s.subscriptions.isNotEmpty), reason: 'subscribed');
      expect(rig.ids(seen.last), ['a1', 'a2']);

      // Decided elsewhere: PocketBase sends nothing to a subscription filtered on
      // "pending" once the record is no longer pending, so the list listens to the
      // whole collection (as far as its rules allow) and asks again.
      server.records['approvals']![0]['status'] = 'approved';
      server.emit('approvals', 'update', server.records['approvals']![0]);
      await until(() => seen.last.hasValue && rig.ids(seen.last).length == 1, reason: 'a1 left Pending');
      expect(rig.ids(seen.last), ['a2']);

      server.records['approvals']![2]['status'] = 'pending';
      server.emit('approvals', 'update', server.records['approvals']![2]);
      await until(() => rig.ids(seen.last).length == 2, reason: 'a3 joined Pending');
    });

    test('an all-pages list reads every page, so a long list is never cut short', () async {
      final rig = await boot();
      rig.server.records['sources'] = [for (var i = 0; i < 5; i++) rec('s$i')];
      final one = watch(rig.c, liveListProvider(const LiveQuery('sources', perPage: 2)));
      await until(() => one.any((v) => v.hasValue));
      expect(rig.ids(one.last), ['s0', 's1'], reason: 'the first page only, as before');

      final all = watch(rig.c, liveListProvider(const LiveQuery('sources', perPage: 2, all: true)));
      await until(() => all.any((v) => v.hasValue));
      expect(rig.ids(all.last), ['s0', 's1', 's2', 's3', 's4']);
    });

    test('a change during a fetch earns exactly one more fetch', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));

      rig.server.gate = Completer<void>();
      rig.server.emit('matters', 'update', rec('a'));
      await settle(); // the debounce fires and the fetch waits on the gate
      rig.server.emit('matters', 'update', rec('a'));
      rig.server.emit('matters', 'update', rec('a'));
      await settle();
      rig.server.records['matters'] = [rec('a'), rec('z')];
      rig.server.gate!.complete();
      rig.server.gate = null;
      await until(() => seen.last.hasValue && rig.ids(seen.last).length == 2);
      await settle();
      expect(rig.server.listFetches['matters'], 3);
    });

    test('serves_cache_then_network', () async {
      final first = await boot();
      first.server.records['matters'] = [rec('a', {'title': 'Old'})];
      final seen1 = watch(first.c, liveListProvider(matters));
      await until(() => seen1.any((v) => v.hasValue));
      await until(() => first.dir.existsSync() && first.dir.listSync().any((f) => f.path.endsWith('.json')), reason: 'cache file');
      first.c.dispose();

      // A later launch: the server is slow, the phone still has the last answer.
      final second = await boot(dir: first.dir);
      second.server
        ..records['matters'] = [rec('a', {'title': 'New'}), rec('b')]
        ..gate = Completer<void>();
      final seen2 = watch(second.c, liveListProvider(matters));
      await until(() => seen2.any((v) => v.hasValue), reason: 'cached paint');
      expect(seen2.last.requireValue.map((r) => r.getStringValue('title')), ['Old'], reason: 'cache first, while the network is pending');
      expect(second.server.listFetches['matters'], isNull);

      second.server.gate!.complete();
      await until(() => seen2.last.hasValue && seen2.last.requireValue.length == 2, reason: 'network answer');
      expect(seen2.last.requireValue.first.getStringValue('title'), 'New');
    });

    test('serves_cache_then_network keeps the cache when the phone is offline', () async {
      final first = await boot();
      first.server.records['matters'] = [rec('a')];
      final seen1 = watch(first.c, liveListProvider(matters));
      await until(() => seen1.any((v) => v.hasValue));
      await until(() => first.dir.existsSync() && first.dir.listSync().any((f) => f.path.endsWith('.json')));
      first.c.dispose();

      final second = await boot(dir: first.dir);
      second.server
        ..failStatus = 0
        ..failCount = 100;
      final seen2 = watch(second.c, liveListProvider(matters));
      await until(() => second.c.read(connectivityProvider) == Connection.offline, reason: 'offline');
      await settle();
      expect(seen2.where((v) => v.hasError), isEmpty, reason: 'cached data stays, no error screen');
      expect(second.ids(seen2.last), ['a']);
    });

    test('with nothing cached a network failure is an error, and it is retried on the next refresh', () async {
      final rig = await boot();
      rig.server
        ..failStatus = 0
        ..failCount = 1;
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasError));
      expect((seen.last.error as ApiError).kind, ApiErrorKind.network);

      rig.c.read(liveRefreshProvider.notifier).refreshAll();
      await until(() => seen.last.hasValue && !seen.last.hasError, reason: 'recovered');
      expect(rig.ids(seen.last), ['a']);
    });

    test('unsubscribes_on_dispose', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final sub = rig.c.listen(liveListProvider(matters), (_, _) {});
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty), reason: 'subscribed');
      final conn = rig.server.connections.single;
      expect(conn.closed, isFalse);

      sub.close(); // the screen goes away
      await until(() => conn.closed, reason: 'realtime connection closed');
      expect(rig.server.liveConnections, isEmpty);
    });

    test('a screen opened late still unsubscribes if it is closed before realtime connects', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final sub = rig.c.listen(liveListProvider(matters), (_, _) {});
      sub.close();
      await settle();
      expect(rig.server.liveConnections.where((s) => s.subscriptions.isNotEmpty), isEmpty);
    });

    test('queries with the same fields share one stream; different ones do not', () async {
      expect(const LiveQuery('matters', filter: 'a = 1'), const LiveQuery('matters', filter: 'a = 1'));
      expect(const LiveQuery('matters').hashCode, const LiveQuery('matters').hashCode);
      expect(const LiveQuery('matters'), isNot(const LiveQuery('matters', sort: 'title')));
      expect(const LiveQuery('matters', perPage: 50), isNot(const LiveQuery('matters')));
      expect(const LiveRecordQuery('matters', 'a'), const LiveRecordQuery('matters', 'a'));
      expect(const LiveRecordQuery('matters', 'a'), isNot(const LiveRecordQuery('matters', 'b')));
    });

    test("one person's cached matters are never served to another", () async {
      final first = await boot();
      first.server.records['matters'] = [rec('secret')];
      final seen1 = watch(first.c, liveListProvider(matters));
      await until(() => seen1.any((v) => v.hasValue));
      await until(() => first.dir.existsSync() && first.dir.listSync().any((f) => f.path.endsWith('.json')));
      first.c.dispose();

      final other = await boot(dir: first.dir, userId: 'u2');
      other.server
        ..records['matters'] = []
        ..gate = Completer<void>();
      final seen2 = watch(other.c, liveListProvider(matters));
      await settle();
      expect(seen2.where((v) => v.hasValue), isEmpty, reason: 'u2 gets nothing from u1\'s cache');
      other.server.gate!.complete();
      await until(() => seen2.any((v) => v.hasValue));
      expect(other.ids(seen2.last), isEmpty);
    });
  });

  group('session safety', () {
    test('an expired token ends the session instead of showing an empty list', () async {
      final rig = await boot(token: fakeJwt(exp: 1000));
      rig.server.records['matters'] = []; // what PocketBase answers a dead token with
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasError));
      expect((seen.last.error as ApiError).kind, ApiErrorKind.unauthorized);
      expect(seen.where((v) => v.hasValue), isEmpty, reason: 'never an empty list as truth');
      expect(rig.server.listFetches['matters'], isNull, reason: 'no read with a dead token');
      expect(rig.c.read(authStoreProvider).token, isEmpty, reason: 'signed out');
      expect(rig.server.authRefreshes, 0, reason: 'an expired token cannot be refreshed');
    });

    test('signed out: an unauthorized error, no network', () async {
      final rig = await boot(signedIn: false);
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasError));
      expect(rig.server.listFetches, isEmpty);
      expect(rig.server.connections, isEmpty);
    });

    test('a token within ten minutes of expiry is renewed before the read', () async {
      final rig = await boot(token: jwtIn(const Duration(minutes: 5)));
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      expect(rig.server.authRefreshes, 1);
      expect(rig.c.read(authStoreProvider).token, isNot(isEmpty));
      expect(tokenExpiry(rig.c.read(authStoreProvider).token)!.isAfter(DateTime.now().add(const Duration(minutes: 30))), isTrue, reason: 'holds the new token');
    });

    test('a healthy token is left alone', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      expect(rig.server.authRefreshes, 0);
    });

    test('a 401 refreshes once and retries', () async {
      final rig = await boot();
      rig.server
        ..records['matters'] = [rec('a')]
        ..failStatus = 401
        ..failCount = 1;
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      expect(rig.server.authRefreshes, 1);
      expect(seen.where((v) => v.hasError), isEmpty);
    });

    test('a 401 that cannot be refreshed signs out', () async {
      final rig = await boot();
      rig.server
        ..refreshOk = false
        ..failStatus = 401
        ..failCount = 10;
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasError));
      expect((seen.last.error as ApiError).kind, ApiErrorKind.unauthorized);
      expect(rig.server.authRefreshes, 1, reason: 'refreshed once, not in a loop');
      expect(rig.c.read(authStoreProvider).token, isEmpty);
    });

    test('a refresh that cannot reach the server keeps the session', () async {
      final keeper = SessionKeeper(
        store: AuthStore()..save(jwtIn(const Duration(minutes: 3)), user()),
        refresh: () async => throw StateError('offline'),
        isMine: () => true,
      );
      expect(await keeper.ensureReady(), isTrue);
      expect(keeper.store.token, isNotEmpty);
    });

    test('overlapping renewals share one request', () async {
      var calls = 0;
      final done = Completer<bool>();
      final keeper = SessionKeeper(
        store: AuthStore()..save(jwtIn(const Duration(minutes: 3)), user()),
        refresh: () {
          calls++;
          return done.future;
        },
        isMine: () => true,
      );
      final a = keeper.ensureReady();
      final b = keeper.ensureReady(force: true);
      done.complete(true);
      expect(await a, isTrue);
      expect(await b, isTrue);
      expect(calls, 1);
    });

    test('tokenExpiry reads the exp claim and rejects what is not a token', () {
      expect(tokenExpiry(fakeJwt(exp: 1000)), DateTime.fromMillisecondsSinceEpoch(1000 * 1000));
      expect(tokenExpiry(''), isNull);
      expect(tokenExpiry('a.b.c'), isNull);
      expect(tokenExpiry('x.${base64Url.encode(utf8.encode('{"nope":1}'))}.y'), isNull);
    });
  });

  group('live record', () {
    test('follows one record and refetches when it changes', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a', {'title': 'One'})];
      const q = LiveRecordQuery('matters', 'a');
      final seen = watch(rig.c, liveRecordProvider(q));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));
      expect(rig.server.connections.single.subscriptions.single, startsWith('matters/a'));

      rig.server.records['matters'] = [rec('a', {'title': 'Two'})];
      rig.server.emit('matters', 'update', rec('a'));
      await until(() => seen.last.value?.getStringValue('title') == 'Two', reason: 'updated record');
      expect(rig.server.viewFetches['matters'], 2);
    });

    test('a deleted record arrives as removed, keeping what was on screen', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveRecordProvider(const LiveRecordQuery('matters', 'a')));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));
      rig.server.emit('matters', 'delete', rec('a'));
      await until(() => seen.last.hasError);
      expect((seen.last.error as ApiError).kind, ApiErrorKind.notFound);
      expect(seen.last.error.toString(), isNot(contains(String.fromCharCode(0x2014))));
    });

    test('a record that is not there (or hidden) is removed, not an endless spinner', () async {
      final rig = await boot();
      final seen = watch(rig.c, liveRecordProvider(const LiveRecordQuery('matters', 'gone')));
      await until(() => seen.any((v) => v.hasError));
      expect((seen.last.error as ApiError).message, ApiError.notFoundMessage);
    });
  });

  group('app lifecycle', () {
    test('resume_refetches_and_resubscribes', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      rig.c.read(appLifecycleProvider);
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));
      final before = rig.server.connections.single;
      expect(rig.server.listFetches['matters'], 1);

      // An hour in the background: the server has moved on, the old stream is dead.
      rig.server.records['matters'] = [rec('a'), rec('b')];
      final binding = WidgetsBinding.instance;
      binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);

      await until(() => rig.server.listFetches['matters'] == 2, reason: 'refetch on resume');
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty), reason: 'resubscribed');
      await settle();
      expect(rig.server.authRefreshes, 1, reason: 'token refreshed once while still valid');
      expect(before.closed, isTrue, reason: 'the old realtime connection was dropped');
      expect(rig.server.sseOpened, 2, reason: 'a new one was opened');
      expect(rig.server.liveConnections.single.subscriptions.single, startsWith('matters/*'));
      expect(rig.server.listFetches['matters'], 2, reason: 'one fetch, not a storm');
      expect(rig.ids(seen.last), ['a', 'b']);

      // And the new connection delivers changes.
      rig.server.records['matters'] = [rec('a'), rec('b'), rec('c')];
      rig.server.emit('matters', 'create', rec('c'));
      await until(() => rig.ids(seen.last).length == 3, reason: 'live again');
    });

    test('resume with a session the server refuses signs out and fetches nothing', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final lifecycle = rig.c.read(appLifecycleProvider);
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));

      rig.server.refreshOk = false;
      await lifecycle.resume();
      expect(rig.c.read(authStoreProvider).token, isEmpty);
      await until(() => seen.last.hasError);
      expect((seen.last.error as ApiError).kind, ApiErrorKind.unauthorized);
      expect(rig.server.listFetches['matters'], 1);
    });

    test('resume after the token expired signs out without asking the server', () async {
      final rig = await boot(token: jwtIn(const Duration(seconds: 1)));
      final lifecycle = rig.c.read(appLifecycleProvider);
      await settle(1200);
      await lifecycle.resume();
      expect(rig.c.read(authStoreProvider).token, isEmpty);
      expect(rig.server.authRefreshes, 0);
    });

    test('overlapping resumes share one pass', () async {
      final rig = await boot();
      final lifecycle = rig.c.read(appLifecycleProvider);
      await Future.wait([lifecycle.resume(), lifecycle.resume(), lifecycle.resume()]);
      expect(rig.server.authRefreshes, 1);
    });

    test('the foreground tick renews a token that is close to expiring, and stops in the background', () async {
      var renewals = 0;
      final store = AuthStore()..save(jwtIn(const Duration(minutes: 4)), user());
      final lifecycle = AppLifecycle(
        session: SessionKeeper(
          store: store,
          refresh: () async {
            renewals++;
            store.save(jwtIn(const Duration(hours: 1)), user());
            return true;
          },
          isMine: () => true,
        ),
        reconnectRealtime: () async {},
        refreshAll: () {},
        tick: const Duration(milliseconds: 20),
      )..start();
      addTearDown(lifecycle.dispose);

      await until(() => renewals == 1, reason: 'proactive renewal');
      await settle(120);
      expect(renewals, 1, reason: 'the new token is good for an hour, so later ticks leave it');

      store.save(jwtIn(const Duration(minutes: 2)), user());
      lifecycle.didChangeAppLifecycleState(AppLifecycleState.paused);
      await settle(120);
      expect(renewals, 1, reason: 'no ticking in the background');
    });

    test('regaining the network refetches every list over a new connection', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      rig.c.read(appLifecycleProvider);
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));

      rig.connectivity.set(false);
      await until(() => rig.c.read(connectivityProvider) == Connection.offline);
      rig.server.records['matters'] = [rec('a'), rec('b')];
      rig.connectivity.set(true);
      await until(() => rig.c.read(connectivityProvider) == Connection.online);
      await until(() => seen.last.hasValue && rig.ids(seen.last).length == 2, reason: 'refetched after reconnect');
      expect(rig.server.sseOpened, 2);
    });
  });

  group('connectivity', () {
    test('follows the network and what fetches report', () async {
      final rig = await boot(signedIn: false);
      final states = <Connection>[];
      rig.c.listen(connectivityProvider, (_, n) => states.add(n), fireImmediately: true);
      expect(states, [Connection.online]);

      rig.connectivity.set(false);
      await until(() => states.last == Connection.offline);
      rig.connectivity.set(true);
      await until(() => states.last == Connection.online);

      // The phone says it has Wi-Fi but the server cannot be reached.
      rig.c.read(connectivityProvider.notifier).reportReachable(false);
      expect(rig.c.read(connectivityProvider), Connection.offline);
      rig.c.read(connectivityProvider.notifier).reportReachable(true);
      expect(rig.c.read(connectivityProvider), Connection.online);
    });

    test('a fetch that gets through clears offline, even when the phone said it had no network', () async {
      // The phone's network check can report "none" for a moment (a hand-off,
      // coming back from the background) and never report again.
      final rig = await boot(signedIn: false);
      rig.c.read(connectivityProvider);
      rig.connectivity.set(false);
      await until(() => rig.c.read(connectivityProvider) == Connection.offline);
      rig.c.read(connectivityProvider.notifier).reportReachable(true);
      expect(rig.c.read(connectivityProvider), Connection.online, reason: 'the server answered: we are online');
    });

    test('a failure from a call that started before a later success leaves the banner off', () async {
      final rig = await boot(signedIn: false);
      final notifier = rig.c.read(connectivityProvider.notifier);
      final slow = notifier.mark; // a slow call starts
      notifier.reportReachable(true); // another call gets through
      notifier.reportReachable(false, since: slow); // the slow one gives up
      expect(rig.c.read(connectivityProvider), Connection.online);
      // A call that started after the success and fails does count.
      notifier.reportReachable(false, since: notifier.mark);
      expect(rig.c.read(connectivityProvider), Connection.offline);
    });

    test('a late first network check does not overwrite a newer change', () async {
      final source = _SlowFirstCheck();
      final c = ProviderContainer(overrides: [connectivitySourceProvider.overrideWithValue(source)]);
      addTearDown(c.dispose);
      final states = <Connection>[];
      c.listen(connectivityProvider, (_, n) => states.add(n), fireImmediately: true);
      source.changes2.add(true); // the network is up (a change arrives first)
      await Future<void>.delayed(Duration.zero);
      source.first.complete(false); // then the stale first check lands
      await Future<void>.delayed(Duration.zero);
      expect(c.read(connectivityProvider), Connection.online);
      expect(states, isNot(contains(Connection.offline)));
    });

    test('starts offline when the phone has no network', () async {
      final rig = await boot(signedIn: false);
      rig.connectivity.up = false;
      final states = <Connection>[];
      rig.c.listen(connectivityProvider, (_, n) => states.add(n), fireImmediately: true);
      await until(() => states.contains(Connection.offline));
    });
  });

  group('recovery', () {
    test('network_failure_retries_with_backoff_until_success', () async {
      // The phone says it has Wi-Fi, but nothing gets through: only the fetch knows.
      final rig = await boot();
      rig.server
        ..records['matters'] = [rec('a')]
        ..failStatus = 0
        ..failCount = 4;
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue), reason: 'loaded after retries', within: const Duration(seconds: 5));
      expect(rig.ids(seen.last), ['a']);

      final t = rig.server.listAttemptTimes;
      expect(t, hasLength(5), reason: 'the first try and four retries');
      int gap(int i) => t[i + 1].difference(t[i]).inMilliseconds;
      expect(gap(0), greaterThanOrEqualTo(55), reason: 'first delay');
      expect(gap(1), greaterThanOrEqualTo(140), reason: 'second delay is longer');
      expect(gap(3), greaterThanOrEqualTo(140), reason: 'the last delay repeats, it does not grow without bound');
      expect(rig.c.read(connectivityProvider), Connection.online, reason: 'a fetch that gets through clears offline');

      await settle(400);
      expect(t, hasLength(5), reason: 'no retries once it works');
      expect(rig.server.listFetches['matters'], 1);
    });

    test('a retry also covers a list that already has data on screen', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));

      rig.server
        ..records['matters'] = [rec('a'), rec('b')]
        ..failStatus = 0
        ..failCount = 2;
      rig.server.emit('matters', 'create', rec('b'));
      await until(() => rig.c.read(connectivityProvider) == Connection.offline, reason: 'offline');
      expect(seen.where((v) => v.hasError), isEmpty, reason: 'old data stays, no error screen');
      await until(() => rig.ids(seen.last).length == 2, reason: 'caught up by retrying', within: const Duration(seconds: 5));
      expect(rig.c.read(connectivityProvider), Connection.online);
    });

    test('sse_reconnect_triggers_catch_up_fetch', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));
      expect(rig.server.listFetches['matters'], 1);

      // The stream drops in the foreground and a change happens while it is down.
      rig.server.dropConnection();
      rig.server.records['matters'] = [rec('a'), rec('b')];

      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty), reason: 'resubscribed', within: const Duration(seconds: 5));
      await until(() => seen.last.hasValue && rig.ids(seen.last).length == 2, reason: 'catch-up fetch', within: const Duration(seconds: 5));
      await settle(300);
      expect(rig.server.sseOpened, 2);
      expect(rig.server.listFetches['matters'], 2, reason: 'exactly one catch-up fetch');

      // And the new stream delivers.
      rig.server.records['matters'] = [rec('a'), rec('b'), rec('c')];
      rig.server.emit('matters', 'create', rec('c'));
      await until(() => rig.ids(seen.last).length == 3);
    });

    test('a realtime subscription that fails is tried again, then catches up', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      rig.server.records['clients'] = [rec('c1')];
      final a = watch(rig.c, liveListProvider(matters));
      await until(() => a.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.allTopics.contains('PB_CONNECT')), reason: 'first list fully subscribed');

      // The second list's subscription request is refused once.
      rig.server.failSubscribePosts = 1;
      const clients = LiveQuery('clients');
      final b = watch(rig.c, liveListProvider(clients));
      await until(() => b.any((v) => v.hasValue), reason: 'its data still loads');
      await until(() => rig.server.liveConnections.single.subscriptions.any((t) => t.startsWith('clients/*')), reason: 'subscribed on retry', within: const Duration(seconds: 5));
      expect(rig.server.failSubscribePosts, 0);

      rig.server.records['clients'] = [rec('c1'), rec('c2')];
      rig.server.emit('clients', 'create', rec('c2'));
      await until(() => b.last.hasValue && rig.ids(b.last).length == 2, reason: 'live after the retry');
      expect(rig.ids(a.last), ['a']);
    });

    test('a realtime subscription that is never answered is given up on and tried again', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      rig.server.records['clients'] = [rec('c1')];
      final a = watch(rig.c, liveListProvider(matters));
      await until(() => a.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.allTopics.contains('PB_CONNECT')), reason: 'first list fully subscribed');

      // The second list's subscription request hangs: no answer, no error.
      rig.server.hangSubscribePosts = 1;
      const clients = LiveQuery('clients');
      final b = watch(rig.c, liveListProvider(clients));
      await until(() => b.any((v) => v.hasValue), reason: 'its data still loads');
      await until(() => rig.server.liveConnections.single.subscriptions.any((t) => t.startsWith('clients/*')), reason: 'subscribed on retry', within: const Duration(seconds: 5));

      rig.server.records['clients'] = [rec('c1'), rec('c2')];
      rig.server.emit('clients', 'create', rec('c2'));
      await until(() => b.last.hasValue && rig.ids(b.last).length == 2, reason: 'live after the retry');
    });

    test('a 403 shows as forbidden even with data on screen, and the saved copy goes', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.server.liveConnections.any((s) => s.subscriptions.isNotEmpty));
      await until(() => rig.dir.existsSync() && rig.dir.listSync().any((f) => f.path.endsWith('.json')), reason: 'cached');

      rig.server.alwaysStatus = 403; // walled off since the screen opened
      rig.server.emit('matters', 'update', rec('a'));
      await until(() => seen.last.hasError);
      expect((seen.last.error as ApiError).kind, ApiErrorKind.forbidden);
      expect((seen.last.error as ApiError).message, ApiError.forbiddenMessage);
      expect(seen.last.when(data: (_) => 'data', error: (_, _) => 'error', loading: () => 'loading'), 'error', reason: 'screens show the error, not stale data');
      await until(() => rig.dir.listSync().where((f) => f.path.endsWith('.json')).isEmpty, reason: 'saved copy removed');
      expect(rig.c.read(authStoreProvider).token, isNotEmpty, reason: '403 never signs out');
    });

    test('an answer that arrives after the cache was cleared is not saved', () async {
      final rig = await boot();
      rig.server
        ..records['matters'] = [rec('a')]
        ..gate = Completer<void>();
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => rig.server.listAttemptTimes.isNotEmpty, reason: 'fetch in flight');
      await rig.c.read(queryCacheProvider).clear(); // what ending a session does
      rig.server.gate!.complete();
      await until(() => seen.any((v) => v.hasValue));
      await settle(200);
      final files = rig.dir.existsSync() ? rig.dir.listSync().where((f) => f.path.endsWith('.json')) : const <FileSystemEntity>[];
      expect(files, isEmpty);
    });

    test('nothing is written to the cache once the session has ended', () async {
      final rig = await boot();
      rig.server
        ..records['matters'] = [rec('secret')]
        ..gate = Completer<void>();
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => rig.server.listAttemptTimes.isNotEmpty, reason: 'fetch in flight');

      rig.c.read(authStoreProvider).clear(); // signed out while the answer is on its way
      rig.server.gate!.complete();
      await settle(300);
      expect(seen.where((v) => v.hasValue), isEmpty);
      final files = rig.dir.existsSync() ? rig.dir.listSync().where((f) => f.path.endsWith('.json')) : const <FileSystemEntity>[];
      expect(files, isEmpty, reason: 'no matter data left on the phone after sign out');
    });
  });

  group('query cache', () {
    late Directory dir;
    late NoProtection protector;
    late QueryCache cache;
    QueryCache open() => QueryCache(directory: () async => dir, protector: protector);

    setUp(() async {
      dir = Directory('${(await Directory.systemTemp.createTemp('qc')).path}/os_cache');
      protector = NoProtection();
      cache = open();
    });
    tearDown(() async {
      if (dir.parent.existsSync()) await dir.parent.delete(recursive: true);
    });

    test('rows survive a restart, byte for byte', () async {
      final rows = [
        {'id': 'a', 'title': 'Matter é', 'expand': {'client': {'id': 'c1', 'name': 'Ashford'}}, 'n': 3},
      ];
      await cache.write('k1', rows);
      expect(await open().read('k1'), rows);
      expect(await open().read('missing'), isNull);
    });

    test('files are protected: the folder and each file', () async {
      await cache.write('k1', [{'id': 'a'}]);
      expect(protector.paths.first, dir.path);
      expect(protector.paths.where((p) => p.endsWith('.tmp')), hasLength(1));
      expect(dir.listSync().whereType<File>().every((f) => f.path.endsWith('.json')), isTrue, reason: 'no temporary file left behind');
    });

    test('a damaged or foreign file is a miss and is deleted', () async {
      await cache.write('k1', [{'id': 'a'}]);
      final file = dir.listSync().whereType<File>().single;
      await file.writeAsString('{not json');
      expect(await open().read('k1'), isNull);
      expect(file.existsSync(), isFalse);

      await cache.write('k2', [{'id': 'b'}]);
      final f2 = dir.listSync().whereType<File>().single;
      await f2.writeAsString(jsonEncode({'key': 'some other key', 'rows': []}));
      expect(await open().read('k2'), isNull, reason: 'a name collision never serves the wrong list');
    });

    test('the newest write wins and clear leaves nothing', () async {
      await cache.write('k1', [{'id': 'a'}]);
      await cache.write('k1', [{'id': 'b'}]);
      expect(await open().read('k1'), [{'id': 'b'}]);
      await cache.remove('k1');
      expect(await open().read('k1'), isNull);

      await cache.write('k1', [{'id': 'a'}]);
      await cache.write('k2', [{'id': 'a'}]);
      final pendingWrite = cache.write('k3', [{'id': 'late'}]);
      await cache.clear();
      await pendingWrite;
      expect(dir.existsSync(), isFalse);
      expect(await open().read('k1'), isNull);
      expect(await cache.read('k3'), isNull, reason: 'a write queued before clear does not survive it');
    });

    test('write with a stale epoch is refused', () async {
      final before = cache.epoch;
      await cache.write('k1', [{'id': 'a'}], epoch: before);
      await cache.clear();
      expect(cache.epoch, isNot(before));
      await cache.write('k1', [{'id': 'late'}], epoch: before);
      expect(await cache.read('k1'), isNull);
      await cache.write('k1', [{'id': 'b'}], epoch: cache.epoch);
      expect(await cache.read('k1'), [{'id': 'b'}]);
    });

    test('the in-memory copy is bounded', () async {
      final small = QueryCache(directory: () async => dir, protector: protector, memoryEntries: 2);
      await small.write('a', [{'id': 'a'}]);
      await small.write('b', [{'id': 'b'}]);
      await small.write('c', [{'id': 'c'}]);
      expect(await small.read('a'), [{'id': 'a'}], reason: 'evicted from memory, still on disk');
    });

    test('a folder that could not be opened is tried again next time', () async {
      var attempts = 0;
      final flaky = QueryCache(
        directory: () async {
          if (attempts++ == 0) throw const FileSystemException('disk busy');
          return dir;
        },
        protector: protector,
      );
      await flaky.write('k1', [{'id': 'a'}]); // fails quietly
      expect(await open().read('k1'), isNull);
      await flaky.write('k1', [{'id': 'b'}]);
      expect(await open().read('k1'), [{'id': 'b'}], reason: 'the failed open was not remembered');
    });

    test('signing out wipes the cache', () async {
      final rig = await boot();
      rig.server.records['matters'] = [rec('a')];
      final seen = watch(rig.c, liveListProvider(matters));
      await until(() => seen.any((v) => v.hasValue));
      await until(() => rig.dir.existsSync() && rig.dir.listSync().any((f) => f.path.endsWith('.json')));

      rig.c.read(authStoreProvider).clear();
      await until(() => !rig.dir.existsSync() || rig.dir.listSync().isEmpty, reason: 'cache wiped');
    });
  });
}
