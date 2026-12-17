import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/app/platform_only_screen.dart' show webLauncherProvider;
import 'package:councilgpt_os/core/app_settings.dart';
import 'package:councilgpt_os/core/lock/app_lock.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/push/device_cleanup.dart';
import 'package:councilgpt_os/core/push/device_id.dart';
import 'package:councilgpt_os/core/push/push_service.dart';
import 'package:councilgpt_os/core/site.dart' show sharedPreferencesProvider;
import 'package:councilgpt_os/features/auth/auth_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';
import '../core/fake_push.dart';
import '../core/pb_client_test.dart' show fakeJwt;

/// A phone that push registration (Task M23) has already registered.
class _Registered extends CurrentDeviceId {
  _Registered(this.id);

  final String id;

  @override
  String? build() => id;
}

Map<String, dynamic> _device({bool push = true, Map<String, dynamic> prefs = const {}}) => {
  'id': 'dev1',
  'collectionName': 'devices',
  'user': 'u1',
  'platform': 'ios',
  'push_enabled': push,
  'prefs': prefs,
};

typedef _Api = Future<(int, Object)> Function(http.Request req);

/// Every request with its query string, for routes that take one.
final _seen = <String>[];

Future<AppRig> _pump(
  WidgetTester tester, {
  bool signedIn = true,
  String? device,
  _Api? api,
  Map<String, List<Map<String, dynamic>>> lists = const {},
  Stream<RecordModel>? Function(String collection, String id)? record,
  Map<String, dynamic>? firm,
  bool dark = false,
  double textScale = 1,
  List<Uri>? launched,
  List<Override> overrides = const [],
}) {
  _seen.clear();
  return pumpApp(
    tester,
    signedIn: signedIn,
    firmRecord: firm ?? firmJson(calendar: true),
    matters: [matterJson('m1', 'Project Helsinki'), matterJson('m2', 'Project Carnation', number: '22-1020')],
    lists: lists,
    dark: dark,
    textScale: textScale,
    api: (req) async {
      _seen.add('${req.method} ${req.url.path}${req.url.hasQuery ? '?${req.url.query}' : ''}');
      return (await api?.call(req)) ?? (404, {'error': 'no script'});
    },
    liveRecordOverride: record == null ? null : (q) => record(q.collection, q.id),
    overrides: [
      if (device != null) currentDeviceIdProvider.overrideWith(() => _Registered(device)),
      webLauncherProvider.overrideWithValue((uri) async {
        launched?.add(uri);
        return true;
      }),
      ...overrides,
    ],
  );
}

Future<void> _open(WidgetTester tester, AppRig rig, String path) async {
  unawaited(rig.router.push(path));
  await tester.pumpAndSettle();
}

Future<void> _tapRow(WidgetTester tester, String label) async {
  await tester.scrollUntilVisible(find.text(label), 200, scrollable: find.byType(Scrollable).last);
  await tester.ensureVisible(find.text(label));
  await tester.pumpAndSettle();
  await tester.tap(find.text(label));
  await tester.pumpAndSettle();
}

Object? _json(String? body) => body == null ? null : jsonDecode(body);

void main() {
  group('sign out', () {
    testWidgets('sign_out_deletes_device_then_clears_store', (tester) async {
      late AppRig rig;
      String? tokenDuringDelete;
      String? authDuringDelete;
      rig = await _pump(
        tester,
        device: 'dev1',
        api: (req) async {
          if (req.method == 'DELETE' && req.url.path == '/api/os/devices/dev1') {
            tokenDuringDelete = rig.store.token;
            authDuringDelete = req.headers['Authorization'];
            return (200, {'ok': true});
          }
          return (404, {'error': 'no'});
        },
      );
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Sign out');

      expect(_seen, contains('DELETE /api/os/devices/dev1'));
      expect(tokenDuringDelete, isNotEmpty, reason: 'the row is deleted while the session can still do it');
      expect(authDuringDelete, startsWith('Bearer '));
      expect(rig.store.token, isEmpty);
      expect(rig.container.read(authStateProvider), isNull);
      expect(rig.container.read(currentDeviceIdProvider), isNull);
      expect(rig.location, startsWith('/sign-in'));
    });

    testWidgets('a device that cannot be deleted still signs out, and the delete is retried on the next launch', (tester) async {
      var status = 500;
      final auths = <String?>[];
      final rig = await _pump(
        tester,
        device: 'dev1',
        api: (req) async {
          if (req.url.path == '/api/os/devices/dev1') auths.add(req.headers['Authorization']);
          return (status, {'error': 'down'});
        },
      );
      final token = rig.store.token;
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Sign out');
      expect(_seen, contains('DELETE /api/os/devices/dev1'));
      expect(rig.store.token, isEmpty);

      // Remembered in secure storage: the row, its site and the session that owned it.
      final pending = PendingDeviceDelete.parseAll(rig.secrets.map[pendingDeviceDeleteKey]).singleOrNull;
      expect(pending, isNotNull);
      expect(pending!.id, 'dev1');
      expect(pending.site, 'https://app.us.councilgpt.com');
      expect(pending.token, token);

      // Still down at the next launch: kept.
      await rig.container.read(deviceCleanupProvider).retry();
      expect(rig.secrets.map[pendingDeviceDeleteKey], isNotNull);

      // The next launch that reaches the server deletes it with the owning session.
      status = 200;
      await rig.container.read(deviceCleanupProvider).retry();
      expect(auths.last, 'Bearer $token');
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
    });

    testWidgets('two sign-outs that could not delete both wait, and one retry clears both', (tester) async {
      var status = 500;
      final deleted = <String>[];
      final rig = await _pump(
        tester,
        device: 'dev1',
        api: (req) async {
          if (req.method == 'DELETE' && status == 200) deleted.add(req.url.path);
          return (status, {'error': 'down'});
        },
      );
      final first = rig.store.token;
      await rig.container.read(authControllerProvider.notifier).signOut();
      await tester.pumpAndSettle();

      // Someone else signs in on this phone, registers, and signs out while still offline.
      final second = fakeJwt(exp: DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7200);
      rig.store.save(second, RecordModel.fromJson(userJson()));
      await tester.pumpAndSettle();
      rig.container.read(currentDeviceIdProvider.notifier).set('dev2');
      await rig.container.read(authControllerProvider.notifier).signOut();
      await tester.pumpAndSettle();

      final waiting = PendingDeviceDelete.parseAll(rig.secrets.map[pendingDeviceDeleteKey]);
      expect([for (final p in waiting) p.id], ['dev1', 'dev2'], reason: 'the second sign-out must not overwrite the first');
      expect([for (final p in waiting) p.token], [first, second]);

      status = 200;
      await rig.container.read(deviceCleanupProvider).retry();
      expect(deleted, unorderedEquals(['/api/os/devices/dev1', '/api/os/devices/dev2']));
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
    });

    testWidgets('each waiting delete is settled on its own, and at most 10 are kept', (tester) async {
      final rig = await _pump(
        tester,
        signedIn: false,
        api: (req) async => req.url.path.endsWith('/ok') ? (200, {'ok': true}) : (503, {'error': 'down'}),
      );
      final cleanup = rig.container.read(deviceCleanupProvider);
      for (var i = 0; i < 11; i++) {
        await cleanup.remember(id: 'd$i', site: 'https://app.us.councilgpt.com', token: 't$i');
      }
      // The oldest is dropped.
      expect([for (final p in await cleanup.pendingAll()) p.id], [for (var i = 1; i < 11; i++) 'd$i']);

      // One that goes through is removed; one that cannot reach the server stays.
      rig.secrets.map.remove(pendingDeviceDeleteKey);
      await cleanup.remember(id: 'ok', site: 'https://app.us.councilgpt.com', token: 'a');
      await cleanup.remember(id: 'stuck', site: 'https://app.eu.councilgpt.com', token: 'b');
      await cleanup.retry();
      expect([for (final p in await cleanup.pendingAll()) p.id], ['stuck']);
    });

    testWidgets('a single delete saved by an older version is still retried', (tester) async {
      final rig = await _pump(tester, signedIn: false, api: (req) async => (200, {'ok': true}));
      rig.secrets.map[pendingDeviceDeleteKey] = const PendingDeviceDelete(id: 'old1', site: 'https://app.us.councilgpt.com', token: 'old-token').encode();
      await rig.container.read(deviceCleanupProvider).retry();
      expect(_seen, contains('DELETE /api/os/devices/old1'));
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
    });

    testWidgets('a row that is already gone (404) counts as deleted', (tester) async {
      final rig = await _pump(tester, device: 'dev1', api: (req) async => (404, {'error': 'Device not found'}));
      await rig.container.read(authControllerProvider.notifier).signOut();
      await tester.pumpAndSettle();
      expect(_seen, contains('DELETE /api/os/devices/dev1'));
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
      expect(rig.store.token, isEmpty);
    });

    testWidgets('a pending delete is retried at the next sign-in, before anything else, with the new session', (tester) async {
      final fresh = fakeJwt(exp: DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7200);
      final auths = <String?>[];
      final rig = await _pump(
        tester,
        signedIn: false,
        api: (req) async {
          if (req.url.path != '/api/os/devices/old1') return (404, {'error': 'no'});
          auths.add(req.headers['Authorization']);
          // The old session expired; the new one may delete its own row.
          return req.headers['Authorization'] == 'Bearer $fresh' ? (200, {'ok': true}) : (401, {'error': 'expired'});
        },
      );
      rig.secrets.map[pendingDeviceDeleteKey] = const PendingDeviceDelete(id: 'old1', site: 'https://app.us.councilgpt.com', token: 'old-token').encode();

      // Launch while signed out: refused, kept for the sign-in, without the dead token.
      await rig.container.read(deviceCleanupProvider).retry();
      expect(auths, ['Bearer old-token']);
      final kept = PendingDeviceDelete.parseAll(rig.secrets.map[pendingDeviceDeleteKey]).singleOrNull;
      expect(kept?.id, 'old1');
      expect(kept?.token, isEmpty, reason: 'a token the server refused is not kept on the phone');

      // Signing in tries again at once.
      rig.store.save(fresh, RecordModel.fromJson(userJson()));
      await tester.pump();
      await rig.container.read(deviceCleanupProvider).retry();
      await tester.pumpAndSettle();
      expect(auths.last, 'Bearer $fresh');
      expect(rig.secrets.map.containsKey(pendingDeviceDeleteKey), isFalse);
    });

    testWidgets('with no registered device nothing is deleted', (tester) async {
      final rig = await _pump(tester);
      unawaited(rig.container.read(authControllerProvider.notifier).signOut());
      // Synchronous when there is no device: the session is gone at once.
      expect(rig.store.token, isEmpty);
      await tester.pumpAndSettle();
      expect(_seen.where((r) => r.contains('/devices')), isEmpty);
    });
  });

  group('notifications', () {
    testWidgets('notification_prefs_round_trip', (tester) async {
      final server = StreamController<RecordModel>();
      addTearDown(server.close);
      final rig = await _pump(
        tester,
        device: 'dev1',
        api: (req) async => req.url.path == '/api/os/devices/dev1' ? (200, {'ok': true}) : (404, {'error': 'no'}),
        record: (c, id) => c == 'devices' && id == 'dev1' ? server.stream : null,
      );
      server.add(RecordModel.fromJson(_device(prefs: {'approval': false, 'muted_matters': ['m1']})));
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Notifications');

      Switch switchFor(String title) => tester.widget<Switch>(find.descendant(of: find.ancestor(of: find.text(title), matching: find.byType(InkWell)).first, matching: find.byType(Switch)));
      expect(switchFor('Approvals').value, isFalse, reason: 'read from the device row');
      expect(switchFor("Lisa's replies").value, isTrue, reason: 'a kind that is absent is on');
      expect(find.text('Project Helsinki'), findsOneWidget, reason: 'muted matter named');
      expect(find.text('New leads'), findsOneWidget, reason: 'the firm sorts email');
      expect(find.text("Lisa's browser"), findsNothing, reason: 'the firm has no browser');
      expect(switchFor('Conversations').value, isTrue, reason: 'conversation_ready, on unless switched off');
      expect(find.text('Cause lists'), findsNothing, reason: 'India site only');
      expect(find.text('Calls to clients'), findsNothing, reason: 'India site only');

      // Turn approvals on: exactly the key the server takes, shown at once.
      await tester.tap(find.text('Approvals'));
      await tester.pump();
      final posts = rig.requests.where((r) => r.$2 == '/api/os/devices/dev1').toList();
      expect(posts.single.$1, 'POST');
      expect(_json(posts.single.$3 as String?), {
        'prefs': {'approval': true},
      });
      await tester.pumpAndSettle();
      expect(switchFor('Approvals').value, isTrue);

      // The server's row comes back with it; then someone changes it elsewhere and the phone follows.
      server.add(RecordModel.fromJson(_device(prefs: {'approval': true, 'muted_matters': ['m1']})));
      await tester.pumpAndSettle();
      expect(switchFor('Approvals').value, isTrue);
      server.add(RecordModel.fromJson(_device(prefs: {'approval': false, 'muted_matters': ['m1']})));
      await tester.pumpAndSettle();
      expect(switchFor('Approvals').value, isFalse);

      // Unmute, then mute another matter: muted_matters is sent whole.
      await tester.tap(find.widgetWithText(TextButton, 'Unmute'));
      await tester.pumpAndSettle();
      expect(_json(rig.requests.last.$3 as String?), {
        'prefs': {'muted_matters': <String>[]},
      });
      await _tapRow(tester, 'Mute a matter');
      await tester.tap(find.text('Project Carnation').last);
      await tester.pumpAndSettle();
      expect(_json(rig.requests.last.$3 as String?), {
        'prefs': {'muted_matters': ['m2']},
      });

      // The master switch.
      await tester.scrollUntilVisible(find.text('Notifications on this phone'), -200, scrollable: find.byType(Scrollable).last);
      await tester.ensureVisible(find.text('Notifications on this phone'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Notifications on this phone'));
      await tester.pumpAndSettle();
      expect(_json(rig.requests.last.$3 as String?), {'push_enabled': false});
    });

    testWidgets('a refused change goes back and says why', (tester) async {
      final rig = await _pump(
        tester,
        device: 'dev1',
        api: (req) async => (404, {'error': 'Device not found'}),
        lists: {
          'devices': [_device()],
        },
      );
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Notifications');
      await tester.tap(find.text('Approvals'));
      await tester.pumpAndSettle();
      expect(find.text('Device not found'), findsOneWidget);
      final s = tester.widget<Switch>(find.descendant(of: find.ancestor(of: find.text('Approvals'), matching: find.byType(InkWell)).first, matching: find.byType(Switch)));
      expect(s.value, isTrue);
    });

    testWidgets('before the phone is registered there is nothing to switch', (tester) async {
      final rig = await _pump(tester);
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Notifications');
      expect(find.text('Notifications are off on this phone'), findsOneWidget);
      expect(find.byType(Switch), findsNothing);
    });

    testWidgets('Turn on notifications asks the phone, registers it, and the switches show', (tester) async {
      final push = FakePushPlatform(status: PushPermission.notDetermined);
      final rig = await _pump(
        tester,
        api: (req) async => req.method == 'POST' && req.url.path == '/api/os/devices' ? (200, {'id': 'dev1'}) : (404, {'error': 'no'}),
        lists: {
          'devices': [_device()],
        },
        overrides: [pushPlatformProvider.overrideWithValue(push), appVersionProvider.overrideWithValue(() async => '1.0.0+1')],
      );
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Notifications');
      await tester.tap(find.text('Turn on notifications'));
      await tester.pumpAndSettle();
      expect(push.permissionRequests, 1);
      expect(_seen, contains('POST /api/os/devices'));
      expect(find.text('Notifications on this phone'), findsOneWidget);
    });

    testWidgets('after a no in the phone, Turn on notifications opens its Settings', (tester) async {
      final push = FakePushPlatform(status: PushPermission.denied);
      var opened = 0;
      final rig = await _pump(
        tester,
        overrides: [
          pushPlatformProvider.overrideWithValue(push),
          openAppSettingsProvider.overrideWithValue(() async => opened++),
        ],
      );
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Notifications');
      await tester.tap(find.text('Turn on notifications'));
      await tester.pumpAndSettle();
      expect(opened, 1);
      expect(push.permissionRequests, 0, reason: 'the phone will not ask again; only its Settings can');
      expect(find.text('In Settings, open Notifications and turn on Allow Notifications, then come back.'), findsOneWidget);
    });

    testWidgets('a no to the question leaves the button for later', (tester) async {
      final push = FakePushPlatform(status: PushPermission.notDetermined)..answer = PushPermission.denied;
      final rig = await _pump(tester, overrides: [pushPlatformProvider.overrideWithValue(push)]);
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Notifications');
      await tester.tap(find.text('Turn on notifications'));
      await tester.pumpAndSettle();
      expect(find.text('Notifications stay off. You can turn them on here at any time.'), findsOneWidget);
      expect(find.text('Turn on notifications'), findsOneWidget);
    });
  });

  group('password', () {
    testWidgets('a changed password keeps this phone signed in with the new session', (tester) async {
      final fresh = fakeJwt(exp: DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7200);
      final rig = await _pump(
        tester,
        api: (req) async {
          if (req.url.path != '/api/os/tokens/profile') return (404, {'error': 'no'});
          final b = jsonDecode(req.body) as Map;
          if (b['current_password'] != 'old-password!') return (400, {'error': 'Current password is incorrect'});
          return (200, {'ok': true, 'reauth': true, 'token': fresh, 'record': userJson()});
        },
      );
      await _open(tester, rig, '/settings');
      await _tapRow(tester, 'Password');
      final change = find.widgetWithText(FilledButton, 'Change password');
      await tester.enterText(find.widgetWithText(TextField, 'Current password'), 'wrong');
      await tester.enterText(find.widgetWithText(TextField, 'New password'), 'short');
      await tester.pump();
      expect(tester.widget<FilledButton>(change).onPressed, isNull, reason: 'at least 10 characters');
      await tester.enterText(find.widgetWithText(TextField, 'New password'), 'a-much-longer-one');
      await tester.pump();
      await tester.tap(change);
      await tester.pumpAndSettle();
      expect(find.text('Current password is incorrect'), findsOneWidget);
      expect(rig.store.token, isNot(fresh));

      await tester.enterText(find.widgetWithText(TextField, 'Current password'), 'old-password!');
      await tester.tap(change);
      await tester.pumpAndSettle();
      expect(_json(rig.requests.last.$3 as String?), {'current_password': 'old-password!', 'new_password': 'a-much-longer-one'});
      expect(rig.store.token, fresh);
      expect(find.text('Password changed'), findsOneWidget);
      expect(find.widgetWithText(TextField, 'Current password'), findsNothing, reason: 'back on Settings');
    });
  });

  testWidgets('two-step sign-in: turn on (enrol, confirm, recovery codes), then turn off with a code', (tester) async {
    var enabled = false;
    final rig = await _pump(
      tester,
      api: (req) async {
        if (req.url.path != '/api/os/auth/two-factor') return (404, {'error': 'no'});
        if (req.method == 'GET') return (200, {'enabled': enabled, 'required': false, 'recovery_left': enabled ? 10 : 0});
        final b = jsonDecode(req.body) as Map;
        switch (b['action']) {
          case 'enroll':
            return (200, {'secret': 'JBSWY3DPEHPK3PXP', 'uri': 'otpauth://totp/CouncilGPT:j.smith?secret=JBSWY3DPEHPK3PXP', 'qr': ''});
          case 'confirm':
            if (b['code'] != '123456') return (400, {'error': 'That code is not right. Try the current one.'});
            enabled = true;
            return (200, {'recovery_codes': ['aaaa-bbbb', 'cccc-dddd']});
          case 'disable':
            enabled = false;
            return (200, {'ok': true});
        }
        return (400, {'error': 'bad'});
      },
    );
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'Two-step sign-in');
    expect(find.text('Off'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Turn on'));
    await tester.pumpAndSettle();
    expect(find.text('JBSW Y3DP EHPK 3PXP'), findsOneWidget);

    // A wrong code says so; the right one turns it on and shows the codes once.
    await tester.enterText(find.byType(TextField).last, '000000');
    await tester.pumpAndSettle();
    expect(find.text('That code is not right. Try the current one.'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, '123456');
    await tester.pumpAndSettle();
    final posts = [for (final r in rig.requests.where((r) => r.$1 == 'POST')) _json(r.$3 as String?)];
    expect(posts, [
      {'action': 'enroll'},
      {'action': 'confirm', 'code': '000000'},
      {'action': 'confirm', 'code': '123456'},
    ]);
    expect(find.text('aaaa-bbbb'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Done')).onPressed, isNull, reason: 'not before "I saved them"');
    await tester.tap(find.text('I saved them'));
    await tester.pump();
    await tester.tap(find.widgetWithText(FilledButton, 'Done'));
    await tester.pumpAndSettle();
    expect(find.text('On'), findsOneWidget);
    expect(find.text('10 recovery codes left'), findsOneWidget);

    await tester.tap(find.text('Turn off'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '654321');
    await tester.pumpAndSettle();
    expect(_json(rig.requests.lastWhere((r) => r.$1 == 'POST').$3 as String?), {'action': 'disable', 'code': '654321'});
    expect(find.text('Off'), findsOneWidget);
  });

  testWidgets('app lock: the switch checks the owner first', (tester) async {
    final rig = await _pump(tester);
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'App lock');
    expect(rig.deviceAuth.prompts, 1);
    expect(rig.container.read(appLockProvider).enabled, isTrue);
    expect(rig.container.read(sharedPreferencesProvider).getBool(appLockPrefKey), isTrue);
  });

  testWidgets('app lock on a phone with no passcode stays off and says why', (tester) async {
    final rig = await _pump(tester);
    rig.deviceAuth.supported = false;
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'App lock');
    expect(rig.container.read(appLockProvider).enabled, isFalse);
    expect(find.textContaining('no passcode'), findsOneWidget);
  });

  testWidgets('region and server: changing it means signing out', (tester) async {
    final rig = await _pump(tester);
    await _open(tester, rig, '/settings');
    await tester.scrollUntilVisible(find.text('United States · app.us.councilgpt.com'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.text('United States · app.us.councilgpt.com'), findsOneWidget);
    await _tapRow(tester, 'Region and server');
    await tester.tap(find.widgetWithText(FilledButton, 'Sign out'));
    await tester.pumpAndSettle();
    expect(rig.store.token, isEmpty);
  });

  testWidgets('brief and reminders saves with PUT', (tester) async {
    final rig = await _pump(
      tester,
      firm: {
        ...firmJson(),
        'settings': {
          'model_policy': {'daily_brief': true, 'email_triage': true},
        },
      },
      api: (req) async {
        if (req.url.path == '/api/os/briefs/settings' && req.method == 'GET') {
          return (200, {
            'timezone': 'America/New_York',
            'firm_on': true,
            'morning': {'enabled': false, 'at': '07:30', 'email': false, 'weekdays': [], 'next_run': ''},
            'evening': {'enabled': false, 'at': '19:00', 'email': false, 'weekdays': [], 'next_run': ''},
            'reminders': {'enabled': false},
          });
        }
        return (200, {'ok': true});
      },
    );
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'Brief and reminders');
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Save')).onPressed, isNull, reason: 'nothing changed yet');
    await tester.tap(find.text('Morning brief'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sat'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.widgetWithText(FilledButton, 'Save'), 200, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    final put = rig.requests.singleWhere((r) => r.$1 == 'PUT');
    expect(put.$2, '/api/os/briefs/settings');
    expect(_json(put.$3 as String?), {
      'timezone': 'America/New_York',
      'morning': {'enabled': true, 'at': '07:30', 'email': false, 'weekdays': [0, 1, 2, 3, 4, 5]},
      'evening': {'enabled': false, 'at': '19:00', 'email': false, 'weekdays': []},
      'reminders': {'enabled': false},
    });
  });

  testWidgets('connected apps: revoke asks first, then deletes by id', (tester) async {
    final rig = await _pump(
      tester,
      api: (req) async {
        if (req.url.path == '/api/os/tokens' && req.method == 'GET') {
          return (200, {
            'tokens': [
              {'id': 't1', 'name': 'Claude Code', 'kind': 'personal', 'prefix': 'cgpt_ab', 'expires': '2027-01-16 00:00:00.000Z', 'last_used': null, 'created': '2026-10-18 00:00:00.000Z'},
            ],
            'apps': [],
          });
        }
        return (200, {'revoked': 1});
      },
    );
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'Connected apps');
    expect(find.text('Claude Code'), findsOneWidget);
    await tester.tap(find.text('Revoke'));
    await tester.pumpAndSettle();
    expect(_seen.where((r) => r.startsWith('DELETE')), isEmpty, reason: 'nothing happens before the confirmation');
    await tester.tap(find.widgetWithText(FilledButton, 'Disconnect'));
    await tester.pumpAndSettle();
    expect(_seen, contains('DELETE /api/os/tokens?id=t1'));
  });

  testWidgets('mail and calendar: connect opens the sign-in page in the browser and reloads on return', (tester) async {
    final launched = <Uri>[];
    var loads = 0;
    final rig = await _pump(
      tester,
      launched: launched,
      firm: firmJson(calendar: true, emailTriage: true),
      api: (req) async {
        if (req.url.path == '/api/os/connectors' && req.method == 'GET') {
          loads++;
          return (200, {
            'connectors': [],
            'vendors': {'google': true, 'microsoft': false},
            'firm': {'mail': true, 'calendar': true, 'drive': true},
            'scopes': {},
          });
        }
        if (req.url.path == '/api/os/connectors' && req.method == 'POST') return (200, {'url': 'https://accounts.google.com/o/oauth2/auth?x=1'});
        return (404, {'error': 'no'});
      },
    );
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'Mail and calendar');
    expect(loads, 1);
    await tester.scrollUntilVisible(find.text('Connect Google'), 200, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.text('Connect Google'));
    await tester.pumpAndSettle();
    final post = rig.requests.singleWhere((r) => r.$1 == 'POST');
    expect(_json(post.$3 as String?), {
      'vendor': 'google',
      'features': ['mail', 'calendar', 'drive'],
      'backfill_days': 0,
    });
    expect(launched.single.host, 'accounts.google.com');

    // Back from the browser: the list loads again.
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(loads, 2);
  });

  testWidgets('the web setup link opens Settings on the web', (tester) async {
    final launched = <Uri>[];
    final rig = await _pump(tester, launched: launched);
    await _open(tester, rig, '/settings');
    await _tapRow(tester, 'Set up add-ins and Claude on the web');
    expect(launched.single.toString(), 'https://app.us.councilgpt.com/settings#claude-code');
  });

  for (final dark in [false, true]) {
    testWidgets('settings fit at text scale 2 (${dark ? 'dark' : 'light'})', (tester) async {
      final rig = await _pump(
        tester,
        dark: dark,
        textScale: 2,
        device: 'dev1',
        lists: {
          'devices': [
            _device(prefs: {'muted_matters': ['m1']}),
          ],
        },
      );
      await _open(tester, rig, '/settings');
      expect(tester.takeException(), isNull);
      await _tapRow(tester, 'Notifications');
      expect(tester.takeException(), isNull);
      await tester.scrollUntilVisible(find.text('Mute a matter'), 200, scrollable: find.byType(Scrollable).last);
      expect(tester.takeException(), isNull);
    });
  }
}
