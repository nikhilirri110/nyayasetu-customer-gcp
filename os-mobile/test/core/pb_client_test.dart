import 'dart:async';
import 'dart:convert';
import 'dart:io' show SocketException;
import 'dart:ui' show Locale;

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/push/push_service.dart' show pushLaunchedBeforeKey;
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

const us = 'https://app.us.councilgpt.com';
const india = 'https://app.in.councilgpt.com';

class FakeSecrets implements SecretStore {
  final map = <String, String>{};
  bool failWrites = false;
  bool failReads = false;

  /// delete() throws.
  bool failDeletes = false;

  @override
  Future<String?> read(String key) async {
    if (failReads) throw StateError('keychain locked');
    return map[key];
  }

  @override
  Future<void> write(String key, String value) async {
    if (failWrites) throw StateError('keychain full');
    map[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    if (failWrites || failDeletes) throw StateError('keychain full');
    map.remove(key);
  }
}

String fakeJwt({int? exp}) {
  String b(Object o) => base64Url.encode(utf8.encode(jsonEncode(o))).replaceAll('=', '');
  return '${b({'alg': 'HS256'})}.${b({'exp': exp ?? DateTime.now().millisecondsSinceEpoch ~/ 1000 + 3600})}.sig';
}

RecordModel user([String id = 'u1']) =>
    RecordModel.fromJson({'id': id, 'collectionName': 'users', 'name': 'J. Smith', 'email': 'j.smith@example.com'});

Future<ProviderContainer> container({FakeSecrets? secrets, Map<String, Object> prefs = const {}, List<Override> overrides = const [], String? storeSite}) async {
  SharedPreferences.setMockInitialValues(prefs);
  final prefsInstance = await SharedPreferences.getInstance();
  final c = ProviderContainer(overrides: [
    ...overrides,
    sharedPreferencesProvider.overrideWithValue(prefsInstance),
    authStoreProvider.overrideWithValue(await SecureAuthStore.open(secrets ?? FakeSecrets(), site: storeSite ?? resolveSite(prefsInstance).baseUrl)),
  ]);
  addTearDown(c.dispose);
  return c;
}

void main() {
  group('SecureAuthStore', () {
    test('saves the session under pb_auth and restores it on the next launch', () async {
      final secrets = FakeSecrets();
      final store = await SecureAuthStore.open(secrets, site: us);
      expect(store.token, isEmpty);
      final jwt = fakeJwt();
      store.save(jwt, user());
      await Future<void>.delayed(Duration.zero);
      expect(secrets.map.keys, [pbAuthKey]);
      expect(pbAuthKey, 'pb_auth');

      final again = await SecureAuthStore.open(secrets, site: us);
      expect(again.token, jwt);
      expect(again.record?.id, 'u1');
      expect(again.record?.getStringValue('name'), 'J. Smith');
      expect(again.isValid, isTrue);
    });

    test('clear removes the stored session', () async {
      final secrets = FakeSecrets();
      final store = await SecureAuthStore.open(secrets, site: us);
      store.save(fakeJwt(), user());
      await Future<void>.delayed(Duration.zero);
      store.clear();
      await Future<void>.delayed(Duration.zero);
      expect(secrets.map, isEmpty);
      expect((await SecureAuthStore.open(secrets, site: us)).token, isEmpty);
    });

    test('an unreadable or corrupt keychain entry means signed out, and failed writes do not throw', () async {
      final locked = FakeSecrets()..failReads = true;
      expect((await SecureAuthStore.open(locked, site: us)).token, isEmpty);

      final corrupt = FakeSecrets()..map[pbAuthKey] = '{not json';
      expect((await SecureAuthStore.open(corrupt, site: us)).token, isEmpty);

      final full = FakeSecrets()..failWrites = true;
      final store = await SecureAuthStore.open(full, site: us);
      store.save(fakeJwt(), user());
      store.clear();
      await Future<void>.delayed(Duration.zero); // an escaped error would fail the test here
    });
  });

  group('startup site', () {
    const ist = Duration(hours: 5, minutes: 30);
    Future<String> stamped(String site) async {
      final secrets = FakeSecrets();
      final s = await SecureAuthStore.open(secrets, site: site);
      s.save(fakeJwt(), user());
      await s.settled;
      return secrets.map[pbAuthKey]!;
    }

    Future<(ProviderContainer, SharedPreferences)> launch(FakeSecrets secrets, Map<String, Object> prefs, {required Duration offset, required Locale locale}) async {
      SharedPreferences.setMockInitialValues(prefs);
      final c = ProviderContainer(overrides: await loadCoreOverrides(secrets: secrets, utcOffset: offset, locale: locale));
      addTearDown(c.dispose);
      return (c, await SharedPreferences.getInstance());
    }

    test('an upgrade from a build that never saved the site keeps the session and adopts its site', () async {
      final secrets = FakeSecrets()..map[pbAuthKey] = await stamped(india);
      final (c, prefs) = await launch(secrets, {pushLaunchedBeforeKey: true}, offset: Duration.zero, locale: const Locale('en', 'GB'));
      expect(prefs.getBool(installMarkerKey), isTrue, reason: 'an existing install, marked without a wipe');
      expect(c.read(authStoreProvider).site, india);
      expect(c.read(authStoreProvider).token, isNotEmpty, reason: 'still signed in');
      expect(c.read(siteProvider), Site.india);
      expect(prefs.getString(siteKey), 'india');
      expect(secrets.map[pbAuthKey], isNotNull);
    });

    test('a travelling user stays on the saved site and signed in', () async {
      final secrets = FakeSecrets()..map[pbAuthKey] = await stamped(us);
      final (c, prefs) = await launch(secrets, {siteKey: 'us'}, offset: ist, locale: const Locale('en', 'IN'));
      expect(c.read(authStoreProvider).site, us);
      expect(c.read(authStoreProvider).token, isNotEmpty);
      expect(c.read(siteProvider), Site.us);
      expect(prefs.getString(siteKey), 'us');
    });

    test('a fresh install signs out a session left in the keychain by a deleted copy', () async {
      final secrets = FakeSecrets()..map[pbAuthKey] = await stamped(india);
      final (c, prefs) = await launch(secrets, {}, offset: ist, locale: const Locale('en', 'IN'));
      expect(c.read(authStoreProvider).token, isEmpty);
      expect(c.read(authStateProvider), isNull);
      expect(secrets.map[pbAuthKey], isNull);
      expect(prefs.getBool(installMarkerKey), isTrue);
      expect(prefs.getString(siteKey), isNull, reason: 'the leftover site is not adopted');

      // The next launch is not fresh: a new session survives it.
      c.read(authStoreProvider).save(fakeJwt(), user());
      await c.read(authStoreProvider).settled;
      final again = ProviderContainer(overrides: await loadCoreOverrides(secrets: secrets, utcOffset: ist, locale: const Locale('en', 'IN')));
      addTearDown(again.dispose);
      expect(again.read(authStoreProvider).token, isNotEmpty);
    });

    test('a fresh install whose wipe fails is still signed out, and the wipe is retried next launch', () async {
      final secrets = FakeSecrets()
        ..map[pbAuthKey] = await stamped(india)
        ..failDeletes = true
        ..failWrites = true;
      final (c, prefs) = await launch(secrets, {}, offset: ist, locale: const Locale('en', 'IN'));
      expect(c.read(authStoreProvider).token, isEmpty);
      expect(prefs.getBool(installMarkerKey), isFalse, reason: 'wipe still due');
      await prefs.setBool(pushLaunchedBeforeKey, true);

      secrets
        ..failDeletes = false
        ..failWrites = false;
      final again = ProviderContainer(overrides: await loadCoreOverrides(secrets: secrets, utcOffset: ist, locale: const Locale('en', 'IN')));
      addTearDown(again.dispose);
      expect(again.read(authStoreProvider).token, isEmpty);
      expect(secrets.map[pbAuthKey], isNull);
      expect(prefs.getBool(installMarkerKey), isTrue);
    });

    test('with no session and nothing saved the detected region is used but not saved', () async {
      final (c, prefs) = await launch(FakeSecrets(), {}, offset: ist, locale: const Locale('en', 'US'));
      expect(c.read(authStoreProvider).site, india);
      expect(prefs.getString(siteKey), isNull);
    });
  });

  group('session bound to its site', () {
    test('store_with_other_site_session_opens_signed_out', () async {
      final secrets = FakeSecrets();
      final inIndia = await SecureAuthStore.open(secrets, site: india);
      final jwt = fakeJwt();
      inIndia.save(jwt, user());
      await inIndia.settled;
      expect(jsonDecode(secrets.map[pbAuthKey]!)['site'], india, reason: 'the issuing site is stored with the session');

      // After a reinstall the Keychain still has the India session but the app now points at the US site.
      final inUs = await SecureAuthStore.open(secrets, site: us);
      expect(inUs.token, isEmpty);
      expect(inUs.record, isNull);
      expect(secrets.map, isEmpty, reason: 'the foreign session is deleted');

      // The same site gets its session back.
      inIndia.save(jwt, user());
      await inIndia.settled;
      final again = await SecureAuthStore.open(secrets, site: india);
      expect(again.token, jwt);
      expect(again.site, india);
    });

    test('an entry with no site stamp, or a broken one, is discarded', () async {
      for (final raw in [
        jsonEncode({'token': fakeJwt(), 'model': {'id': 'u1'}}),
        '{not json',
        '[]',
        jsonEncode({'token': '', 'model': {}, 'site': us}),
      ]) {
        final secrets = FakeSecrets()..map[pbAuthKey] = raw;
        final store = await SecureAuthStore.open(secrets, site: us);
        expect(store.token, isEmpty, reason: raw);
        expect(secrets.map, isEmpty, reason: raw);
      }
    });

    test('a delete that fails is retried on the next open, and the session stays out of memory', () async {
      final secrets = FakeSecrets();
      final inIndia = await SecureAuthStore.open(secrets, site: india);
      inIndia.save(fakeJwt(), user());
      await inIndia.settled;

      secrets
        ..failDeletes = true
        ..failWrites = true;
      final stuck = await SecureAuthStore.open(secrets, site: us);
      expect(stuck.token, isEmpty, reason: 'signed out in memory even though the keychain would not delete');
      expect(secrets.map, isNotEmpty);

      secrets
        ..failDeletes = false
        ..failWrites = false;
      final retried = await SecureAuthStore.open(secrets, site: us);
      expect(retried.token, isEmpty);
      expect(secrets.map, isEmpty, reason: 'the next open deleted it');
    });

    test('rebind signs out at once, waits for the delete and reports whether it took', () async {
      final secrets = FakeSecrets();
      final store = await SecureAuthStore.open(secrets, site: us);
      store.save(fakeJwt(), user());
      await store.settled;

      final done = store.rebind(india);
      expect(store.token, isEmpty, reason: 'signed out before the delete finishes');
      expect(store.site, india);
      expect(await done, isTrue);
      expect(secrets.map, isEmpty);

      store.save(fakeJwt(), user());
      await store.settled;
      expect(jsonDecode(secrets.map[pbAuthKey]!)['site'], india);

      secrets.failDeletes = true; // delete throws, but the overwrite still blanks the token
      expect(await store.rebind(us), isTrue);
      expect(secrets.map[pbAuthKey], '');

      store.save(fakeJwt(), user());
      await store.settled;
      secrets.failWrites = true;
      expect(await store.rebind(india), isFalse, reason: 'nothing could be removed');
      expect(store.token, isEmpty);
    });
  });

  group('providers', () {
    test('pb talks to the site through its /pb door', () async {
      final c = await container(prefs: {siteKey: 'india'});
      expect(c.read(pbProvider).baseURL, 'https://app.in.councilgpt.com/pb');
      expect(c.read(pbProvider).buildURL('/api/health').toString(), 'https://app.in.councilgpt.com/pb/api/health');
    });

    test('the site is remembered, and switching it signs out and moves pb', () async {
      final c = await container(prefs: {siteKey: 'us'});
      final store = c.read(authStoreProvider);
      store.save(fakeJwt(), user());
      expect(c.read(authStateProvider)?.id, 'u1');
      expect(c.read(siteProvider), Site.us);

      await c.read(siteProvider.notifier).choose(Site.custom('http://localhost:3100'));
      expect(c.read(siteProvider).baseUrl, 'http://localhost:3100');
      expect(c.read(pbProvider).baseURL, 'http://localhost:3100/pb');
      expect(store.token, isEmpty, reason: 'a token is never sent to another site');
      expect(c.read(authStateProvider), isNull);
      expect((await SharedPreferences.getInstance()).getString('site'), 'http://localhost:3100');
    });

    test('site_switch_never_sends_old_token', () async {
      final sent = <(String, String?)>[];
      final secrets = FakeSecrets();
      final c = await container(secrets: secrets, prefs: {siteKey: 'us'}, overrides: [
        httpClientProvider.overrideWithValue(MockClient((req) async {
          sent.add((req.url.host, req.headers['Authorization']));
          return http.Response('{}', 200);
        })),
      ]);
      final jwt = fakeJwt();
      c.read(authStoreProvider).save(jwt, user());

      await c.read(osApiProvider).get<Object?>('/deployment');
      expect(sent.single, ('app.us.councilgpt.com', 'Bearer $jwt'));

      // Keychain broken: the stored copy cannot be deleted. Memory must still be clean.
      secrets
        ..failDeletes = true
        ..failWrites = true;
      final oldApi = c.read(osApiProvider);
      await c.read(siteProvider.notifier).choose(Site.india);

      await c.read(osApiProvider).get<Object?>('/deployment');
      expect(sent.last, ('app.in.councilgpt.com', null));
      expect(c.read(pbProvider).authStore.token, isEmpty);

      // Even an OsApi built before the switch has nothing to send, and its target is its own site.
      await oldApi.get<Object?>('/deployment');
      expect(sent.last.$2, isNull);
      expect(sent.map((r) => r.$2).whereType<String>().length, 1, reason: 'the token went out exactly once, to its own site');
    });

    test('osApi sends nothing when the store belongs to another site', () async {
      final sent = <String?>[];
      final c = await container(prefs: {siteKey: 'us'}, overrides: [
        httpClientProvider.overrideWithValue(MockClient((req) async {
          sent.add(req.headers['Authorization']);
          return http.Response('{}', 200);
        })),
      ], storeSite: india);
      c.read(authStoreProvider).save(fakeJwt(), user());
      await c.read(osApiProvider).get<Object?>('/deployment');
      expect(sent.single, isNull);
    });

    test('the old PocketBase is closed and never follows redirects', () async {
      final requests = <http.BaseRequest>[];
      final c = await container(prefs: {siteKey: 'us'}, overrides: [
        pbInnerClientProvider.overrideWithValue(() => MockClient((req) async {
              requests.add(req);
              return http.Response('{"items":[],"page":1,"perPage":1,"totalItems":0,"totalPages":0}', 200);
            })),
      ]);
      final old = c.read(pbProvider);
      await old.collection('matters').getList();
      expect(requests.single.followRedirects, isFalse);
      expect(requests.single.url.toString(), startsWith('https://app.us.councilgpt.com/pb/api/collections/matters'));

      await c.read(siteProvider.notifier).choose(Site.india);
      final fresh = c.read(pbProvider);
      expect(fresh, isNot(same(old)));
      expect(fresh.baseURL, 'https://app.in.councilgpt.com/pb');
      await expectLater(old.collection('matters').getList(), throwsA(isA<ClientException>()));
      expect(requests.length, 1, reason: 'the closed instance sent nothing');
    });

    test('choosing the same site keeps the session', () async {
      final c = await container(prefs: {siteKey: 'us'});
      c.read(authStoreProvider).save(fakeJwt(), user());
      await c.read(siteProvider.notifier).choose(Site.us);
      expect(c.read(authStateProvider)?.id, 'u1');
    });

    test('with nothing saved the site follows the locale default', () async {
      final c = await container();
      expect(c.read(siteProvider), Site.us); // the test host locale is en_US
    });

    test('authState follows the store as the session starts and ends', () async {
      final c = await container();
      final seen = <String?>[];
      c.listen(authStateProvider, (_, next) => seen.add(next?.id), fireImmediately: true);
      expect(seen, [null]);
      c.read(authStoreProvider).save(fakeJwt(), user('u7'));
      await Future<void>.delayed(Duration.zero); // the store announces changes on a stream
      expect(c.read(authStateProvider)?.id, 'u7');
      c.read(authStoreProvider).clear();
      await Future<void>.delayed(Duration.zero);
      expect(c.read(authStateProvider), isNull);
      expect(seen, [null, 'u7', null]);
    });

    test('authState starts signed in when a session was restored', () async {
      final secrets = FakeSecrets();
      final first = await SecureAuthStore.open(secrets, site: us);
      first.save(fakeJwt(), user('u9'));
      await Future<void>.delayed(Duration.zero);
      final c = await container(secrets: secrets);
      expect(c.read(authStateProvider)?.id, 'u9');
    });

    test('osApi is built for the current site and session', () async {
      final c = await container(prefs: {siteKey: 'india'});
      expect(c.read(osApiProvider).baseUrl, 'https://app.in.councilgpt.com');
      await c.read(siteProvider.notifier).choose(Site.us);
      expect(c.read(osApiProvider).baseUrl, 'https://app.us.councilgpt.com');
    });
  });

  group('refreshPbAuth', () {
    test('false when there is nothing to refresh: no session, a malformed token or an expired one', () async {
      expect(await refreshPbAuth(PocketBase('http://localhost:1')), isFalse);
      final bad = PocketBase('http://localhost:1')..authStore.save('not.a.token', null);
      expect(await refreshPbAuth(bad), isFalse);
      final expired = PocketBase('http://localhost:1')..authStore.save(fakeJwt(exp: 1000), null);
      expect(await refreshPbAuth(expired), isFalse);
    });
  });

  group('request timeout', () {
    test('a late answer to a request that timed out is closed, not left holding a socket', () async {
      final answer = Completer<http.StreamedResponse>();
      var listened = false;
      var cancelled = false;
      // A body that never ends (a realtime stream answering late): only a cancel frees it.
      final body = StreamController<List<int>>(onListen: () => listened = true, onCancel: () => cancelled = true);
      final client = NoRedirectClient(_ScriptedClient((_) => answer.future), timeout: const Duration(milliseconds: 20));

      await expectLater(client.send(http.Request('GET', Uri.parse('$us/pb/api/realtime'))), throwsA(isA<TimeoutException>()));
      answer.complete(http.StreamedResponse(body.stream, 200));
      await pumpEventQueue();
      expect(listened, isTrue);
      expect(cancelled, isTrue);
    });

    test('a late failure after a timeout is swallowed', () async {
      final answer = Completer<http.StreamedResponse>();
      final client = NoRedirectClient(_ScriptedClient((_) => answer.future), timeout: const Duration(milliseconds: 20));
      await expectLater(client.send(http.Request('GET', Uri.parse('$us/pb/x'))), throwsA(isA<TimeoutException>()));
      answer.completeError(const SocketException('reset'));
      await pumpEventQueue();
    });

    test('an answer in time is passed through untouched', () async {
      var cancelled = false;
      final body = StreamController<List<int>>(onCancel: () => cancelled = true);
      final client = NoRedirectClient(_ScriptedClient((_) async => http.StreamedResponse(body.stream, 200)), timeout: const Duration(seconds: 5));
      final res = await client.send(http.Request('GET', Uri.parse('$us/pb/x')));
      expect(res.statusCode, 200);
      expect(cancelled, isFalse);
      unawaited(body.close());
    });

    test('the timeout is read once when PocketBase is made, so a client made later never touches the provider', () async {
      final c = await container(prefs: {siteKey: 'us'}, overrides: [
        pbRequestTimeoutProvider.overrideWithValue(const Duration(seconds: 7)),
      ]);
      final old = c.read(pbProvider);
      // Realtime makes its own client later, outside the provider's build, and
      // may still do so for an instance whose provider is gone (the site changed).
      await c.read(siteProvider.notifier).choose(Site.india);
      expect(c.read(pbProvider), isNot(same(old)));
      final later = old.httpClientFactory();
      expect(later, isA<NoRedirectClient>());
      expect((later as NoRedirectClient).timeout, const Duration(seconds: 7));
    });
  });
}

class _ScriptedClient extends http.BaseClient {
  _ScriptedClient(this._send);

  final Future<http.StreamedResponse> Function(http.BaseRequest) _send;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) => _send(request);
}
