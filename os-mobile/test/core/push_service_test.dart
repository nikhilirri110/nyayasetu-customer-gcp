import 'dart:convert';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/lifecycle.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/push/device_cleanup.dart';
import 'package:councilgpt_os/core/push/device_id.dart';
import 'package:councilgpt_os/core/push/push_service.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fake_push.dart';
import 'pb_client_test.dart' show FakeSecrets, fakeJwt;

const us = 'https://app.us.councilgpt.com';

/// The push service on its own, with the server answered from memory.
class PushRig {
  PushRig(this.container, this.store, this.secrets, this.platform, this.calls);

  final ProviderContainer container;
  final SecureAuthStore store;
  final FakeSecrets secrets;
  final FakePushPlatform platform;

  /// Every request: method, path, body.
  final List<(String, String, Map<String, dynamic>?)> calls;

  PushService get service => container.read(pushServiceProvider);
  String? get deviceId => container.read(currentDeviceIdProvider);
  List<Map<String, dynamic>> get registrations => [for (final c in calls) if (c.$1 == 'POST' && c.$2 == '/api/os/devices') c.$3!];

  void signIn([String id = 'u1']) => store.save(fakeJwt(), RecordModel.fromJson({'id': id, 'collectionName': 'users', 'name': 'J. Smith'}));
}

Future<void> settle() async {
  for (var i = 0; i < 20; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

Future<PushRig> pushRig({
  bool signedIn = true,
  String user = 'u1',
  FakePushPlatform? platform,
  Map<String, Object> prefs = const {'push_launched_before': true},
  Map<String, String> secrets = const {},
  String site = 'us',
  int Function(http.Request)? status,
}) async {
  SharedPreferences.setMockInitialValues({'site': site, ...prefs});
  final sp = await SharedPreferences.getInstance();
  final store0 = FakeSecrets()..map.addAll(secrets);
  final siteUrl = Site.parse(site)!.baseUrl;
  final store = await SecureAuthStore.open(store0, site: siteUrl);
  if (signedIn) store.save(fakeJwt(), RecordModel.fromJson({'id': user, 'collectionName': 'users', 'name': 'J. Smith'}));
  platform ??= FakePushPlatform();
  final calls = <(String, String, Map<String, dynamic>?)>[];
  var made = 0;
  http.Client client() => MockClient((req) async {
    calls.add((req.method, req.url.path, req.body.isEmpty ? null : jsonDecode(req.body) as Map<String, dynamic>));
    final code = status?.call(req) ?? 200;
    if (code != 200) return http.Response(jsonEncode({'error': 'no'}), code);
    if (req.method == 'POST' && req.url.path == '/api/os/devices') {
      return http.Response(jsonEncode({'id': 'dev${++made}'}), 200, headers: {'content-type': 'application/json'});
    }
    return http.Response(jsonEncode({'ok': true}), 200, headers: {'content-type': 'application/json'});
  });
  final container = ProviderContainer(
    overrides: [
      sharedPreferencesProvider.overrideWithValue(sp),
      authStoreProvider.overrideWithValue(store),
      secretStoreProvider.overrideWithValue(store0),
      httpClientProvider.overrideWithValue(client()),
      pbInnerClientProvider.overrideWithValue(client),
      pushPlatformProvider.overrideWithValue(platform),
      appVersionProvider.overrideWithValue(() async => '1.0.0+1'),
    ],
  );
  addTearDown(container.dispose);
  return PushRig(container, store, store0, platform, calls);
}

void main() {
  group('registration', () {
    test('token_registered_once_per_change', () async {
      final rig = await pushRig();
      await rig.service.start();
      await settle();

      // App start, signed in, notifications allowed: registered once.
      expect(rig.registrations, hasLength(1));
      final body = rig.registrations.single;
      expect(body['platform'], 'ios');
      expect(body['token'], 'fcm-token-0001');
      expect(body['app_version'], '1.0.0+1');
      expect(body['locale'], isA<String>());
      expect(rig.deviceId, 'dev1');
      final saved = jsonDecode(rig.secrets.map[deviceEntryKey(us)]!) as Map;
      expect(saved, {'id': 'dev1', 'user': 'u1', 'token': 'fcm-token-0001'});

      // The same token, however often it is offered: nothing more is sent.
      await Future.wait([rig.service.sync(), rig.service.sync(), rig.service.sync()]);
      rig.container.read(liveRefreshProvider.notifier).refreshAll(); // back in the app
      rig.platform.rotate('fcm-token-0001');
      await settle();
      expect(rig.registrations, hasLength(1));

      // A new token is registered, once.
      rig.platform.rotate('fcm-token-0002');
      rig.platform.rotate('fcm-token-0002');
      await settle();
      expect(rig.registrations, hasLength(2));
      expect(rig.registrations.last['token'], 'fcm-token-0002');
      expect(rig.deviceId, 'dev2');
      expect((jsonDecode(rig.secrets.map[deviceEntryKey(us)]!) as Map)['token'], 'fcm-token-0002');
    });

    test('a failed registration is tried again on the next return to the app', () async {
      var fail = true;
      final rig = await pushRig(status: (r) => fail && r.method == 'POST' ? 503 : 200);
      await rig.service.start();
      await settle();
      expect(rig.deviceId, isNull);
      fail = false;
      rig.container.read(liveRefreshProvider.notifier).refreshAll();
      await settle();
      expect(rig.deviceId, 'dev1');
      expect(rig.calls.where((c) => c.$1 == 'POST'), hasLength(2));
    });

    test('a delete a sign-out could not finish goes before the new registration', () async {
      final rig = await pushRig(
        secrets: {pendingDeviceDeleteKey: const PendingDeviceDelete(id: 'old1', site: us, token: 'old-token').encode()},
      );
      await rig.service.start();
      await settle();
      final order = [for (final c in rig.calls) '${c.$1} ${c.$2}'];
      expect(order.indexOf('DELETE /api/os/devices/old1'), 0);
      expect(order.indexOf('POST /api/os/devices'), greaterThan(0));
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
    });

    test('nothing is registered without permission, signed out, or on a custom server', () async {
      final denied = await pushRig(platform: FakePushPlatform(status: PushPermission.denied));
      await denied.service.start();
      await settle();
      expect(denied.calls, isEmpty);

      final out = await pushRig(signedIn: false);
      await out.service.start();
      await settle();
      expect(out.calls, isEmpty);

      final custom = await pushRig(site: 'https://lawfirm.example.com');
      await custom.service.start();
      await settle();
      expect(custom.calls, isEmpty);
      expect(custom.container.read(pushOfferProvider), isFalse);
    });

    test('signing in registers for that person', () async {
      final rig = await pushRig(signedIn: false);
      rig.service; // created at launch
      await settle();
      expect(rig.registrations, isEmpty);
      rig.signIn();
      await settle();
      expect(rig.registrations, hasLength(1));
      expect(rig.deviceId, 'dev1');
    });
  });

  group('the device id', () {
    test('is put back on every launch, even with push off in this build', () async {
      final platform = FakePushPlatform()..available = false;
      final rig = await pushRig(
        platform: platform,
        secrets: {deviceEntryKey(us): jsonEncode({'id': 'dev9', 'user': 'u1', 'token': 't'})},
      );
      await rig.service.start();
      await settle();
      expect(rig.deviceId, 'dev9');
      expect(rig.calls, isEmpty, reason: 'no Firebase: push is simply unavailable');
      expect(rig.service.available, isFalse);
    });

    test("is not put back for someone else's row", () async {
      final rig = await pushRig(
        platform: FakePushPlatform(status: PushPermission.denied),
        secrets: {deviceEntryKey(us): jsonEncode({'id': 'dev9', 'user': 'someone-else', 'token': 't'})},
      );
      await rig.service.start();
      await settle();
      expect(rig.deviceId, isNull);
    });

    test('a session that ends on its own leaves the row for the next sign-in to delete, and drops the token', () async {
      final rig = await pushRig();
      await rig.service.start();
      await settle();
      expect(rig.deviceId, 'dev1');

      rig.store.clear(); // the server refused the session
      await settle();
      expect(rig.deviceId, isNull);
      expect(rig.secrets.map.containsKey(deviceEntryKey(us)), isFalse);
      expect(PendingDeviceDelete.parseAll(rig.secrets.map[pendingDeviceDeleteKey]).singleOrNull?.id, 'dev1');
      expect(rig.platform.tokenDeletes, 1);
      expect(rig.calls.where((c) => c.$1 == 'DELETE'), isEmpty, reason: 'push never deletes rows itself');
    });

    test('the delete left for later carries the token the session had at its end, not at its start', () async {
      final rig = await pushRig();
      await rig.service.start();
      await settle();
      final first = rig.store.token;
      // The session renews its token during the day.
      final renewed = fakeJwt(exp: DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7200);
      rig.store.save(renewed, rig.store.record);
      await settle();
      expect(renewed, isNot(first));
      rig.store.clear();
      await settle();
      expect(PendingDeviceDelete.parseAll(rig.secrets.map[pendingDeviceDeleteKey]).singleOrNull?.token, renewed);
    });

    test('after a sign-out that deleted the row, nothing is left behind', () async {
      final rig = await pushRig();
      await rig.service.start();
      await settle();
      // What AuthController.signOut does once the delete went through.
      rig.container.read(currentDeviceIdProvider.notifier).set(null);
      rig.store.clear();
      await settle();
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
      expect(rig.secrets.map.containsKey(deviceEntryKey(us)), isFalse);
      expect(rig.platform.tokenDeletes, 1);
    });
  });

  group('asking', () {
    test('after sign-in, never on the first launch', () async {
      // First launch, already signed in (a session kept from before a reinstall): no question.
      final first = await pushRig(prefs: const {}, platform: FakePushPlatform(status: PushPermission.notDetermined));
      await first.service.start();
      await settle();
      expect(first.container.read(pushOfferProvider), isFalse);
      expect(first.platform.permissionRequests, 0);

      // First launch, signed out: asked once the person signs in.
      final fresh = await pushRig(prefs: const {}, signedIn: false, platform: FakePushPlatform(status: PushPermission.notDetermined));
      await fresh.service.start();
      await settle();
      expect(fresh.container.read(pushOfferProvider), isFalse);
      fresh.signIn();
      await settle();
      expect(fresh.container.read(pushOfferProvider), isTrue);
      expect(fresh.registrations, isEmpty, reason: 'nothing is registered before the person allows it');

      // Yes: the system question, then registration.
      await fresh.service.accept();
      await settle();
      expect(fresh.platform.permissionRequests, 1);
      expect(fresh.registrations, hasLength(1));
      expect(fresh.container.read(pushOfferProvider), isFalse);
    });

    test('Not now holds for two weeks', () async {
      final rig = await pushRig(platform: FakePushPlatform(status: PushPermission.notDetermined));
      await rig.service.start();
      await settle();
      expect(rig.container.read(pushOfferProvider), isTrue);
      rig.service.decline();
      expect(rig.container.read(pushOfferProvider), isFalse);
      expect(rig.platform.permissionRequests, 0);

      final later = await pushRig(
        platform: FakePushPlatform(status: PushPermission.notDetermined),
        prefs: {'push_launched_before': true, pushOfferDeclinedAtKey: DateTime.now().subtract(const Duration(days: 3)).millisecondsSinceEpoch},
      );
      await later.service.start();
      await settle();
      expect(later.container.read(pushOfferProvider), isFalse);

      final muchLater = await pushRig(
        platform: FakePushPlatform(status: PushPermission.notDetermined),
        prefs: {'push_launched_before': true, pushOfferDeclinedAtKey: DateTime.now().subtract(const Duration(days: 15)).millisecondsSinceEpoch},
      );
      await muchLater.service.start();
      await settle();
      expect(muchLater.container.read(pushOfferProvider), isTrue);
    });
  });

  group('notices', () {
    test('a tapped notice asks to open its place in the app', () async {
      final platform = FakePushPlatform()..initial = notice('approval', record: 'a1', link: '/m/approvals/a1');
      final rig = await pushRig(platform: platform);
      await rig.service.start();
      expect(rig.container.read(pushOpenProvider), '/approvals/a1');

      platform.openedNotices.add(notice('lisa_reply', record: 'msg', matter: 'm1', link: '/m/matters/m1?tab=lisa'));
      await settle();
      expect(rig.container.read(pushOpenProvider), '/matters/m1?tab=lisa');
    });

    test('foreground notices become the banner unless they are for the thread in front', () async {
      final rig = await pushRig();
      await rig.service.start();
      final threads = rig.container.read(openThreadsProvider);
      var front = true;
      final owner = Object();
      threads.enter(owner, matter: () => 'm1', showing: () => front);

      rig.platform.foregroundNotices.add(notice('lisa_reply', matter: 'm1'));
      await settle();
      expect(rig.container.read(pushBannerProvider), isNull);

      rig.platform.foregroundNotices.add(notice('lisa_reply', matter: 'm2'));
      await settle();
      expect(rig.container.read(pushBannerProvider)?.matter, 'm2');

      // Covered by another screen: the reply shows.
      front = false;
      rig.platform.foregroundNotices.add(notice('lisa_reply', matter: 'm1', record: 'later'));
      await settle();
      expect(rig.container.read(pushBannerProvider)?.data['record'], 'later');

      threads.leave(owner);
      expect(threads.isShowing('m1'), isFalse);
    });
  });
}
