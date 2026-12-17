import 'dart:async';

import 'package:councilgpt_os/app/app.dart';
import 'package:councilgpt_os/app/lock_gate.dart';
import 'package:councilgpt_os/core/lock/app_lock.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app/app_rig.dart';
import 'pb_client_test.dart' show FakeSecrets, fakeJwt;

/// An app lock on its own (no screens): a signed-in phone, a clock the test
/// moves, and a phone check that answers what the test says.
class LockRig {
  LockRig(this.c, this.device, this.clock, this.prefs, this.store);

  final ProviderContainer c;
  final FakeDeviceAuth device;
  final TestClock clock;
  final SharedPreferences prefs;
  final SecureAuthStore store;

  AppLockState get state => c.read(appLockProvider);
  AppLock get lock => c.read(appLockProvider.notifier);

  void lifecycle(AppLifecycleState s) => lock.didChangeAppLifecycleState(s);

  /// Leaves the app, waits [away], comes back.
  void leaveFor(Duration away) {
    lifecycle(AppLifecycleState.inactive);
    lifecycle(AppLifecycleState.hidden);
    lifecycle(AppLifecycleState.paused);
    clock.now = clock.now.add(away);
    lifecycle(AppLifecycleState.inactive);
    lifecycle(AppLifecycleState.resumed);
  }
}

class TestClock {
  DateTime now = DateTime(2026, 10, 18, 9);
}

Future<LockRig> lockRig({bool enabled = true, bool signedIn = true}) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  SharedPreferences.setMockInitialValues({'site': 'us', if (enabled) appLockPrefKey: true});
  final prefs = await SharedPreferences.getInstance();
  final store = await SecureAuthStore.open(FakeSecrets(), site: Site.us.baseUrl);
  if (signedIn) store.save(fakeJwt(), RecordModel.fromJson(userJson()));
  final device = FakeDeviceAuth();
  final clock = TestClock();
  final c = ProviderContainer(overrides: [
    sharedPreferencesProvider.overrideWithValue(prefs),
    authStoreProvider.overrideWithValue(store),
    deviceAuthProvider.overrideWithValue(device),
    appLockClockProvider.overrideWithValue(() => clock.now),
  ]);
  addTearDown(c.dispose);
  c.listen(authStateProvider, (_, _) {});
  c.listen(appLockProvider, (_, _) {});
  return LockRig(c, device, clock, prefs, store);
}

void main() {
  group('when it locks', () {
    test('lock_required_after_60s_background', () async {
      final r = await lockRig();
      // Cold start: locked until the phone says it is the owner.
      expect(r.state.locked, isTrue);
      expect(await r.lock.unlock(), UnlockResult.unlocked);
      expect(r.state.locked, isFalse);

      r.leaveFor(const Duration(seconds: 59));
      expect(r.state.locked, isFalse, reason: '59 seconds away is a glance');

      r.leaveFor(const Duration(seconds: 60));
      expect(r.state.locked, isFalse, reason: 'the rule is more than 60 seconds');

      r.leaveFor(const Duration(seconds: 61));
      expect(r.state.locked, isTrue, reason: 'more than a minute away');

      // Unlocking works again, and the clock starts afresh.
      await r.lock.unlock();
      expect(r.state.locked, isFalse);
      r.leaveFor(const Duration(seconds: 5));
      expect(r.state.locked, isFalse);
      r.leaveFor(const Duration(hours: 3));
      expect(r.state.locked, isTrue);
    });

    test('an inactive moment (the phone\'s own prompt, Control Center) never counts as leaving', () async {
      final r = await lockRig();
      await r.lock.unlock();
      r.lifecycle(AppLifecycleState.inactive);
      r.clock.now = r.clock.now.add(const Duration(minutes: 10));
      r.lifecycle(AppLifecycleState.resumed);
      expect(r.state.locked, isFalse);
    });

    test('with the switch off it never locks, and signed out there is nothing to lock', () async {
      final off = await lockRig(enabled: false);
      expect(off.state.locked, isFalse);
      off.leaveFor(const Duration(hours: 5));
      expect(off.state.locked, isFalse);

      final out = await lockRig(signedIn: false);
      expect(out.state.locked, isFalse, reason: 'cold start, signed out');
      out.leaveFor(const Duration(hours: 5));
      expect(out.state.locked, isFalse);
    });

    test('signing out while locked leaves nothing locked', () async {
      final r = await lockRig();
      expect(r.state.locked, isTrue);
      r.store.clear();
      await Future<void>.delayed(Duration.zero);
      expect(r.state.locked, isFalse);
    });
  });

  group('unlocking', () {
    test('backing out stays locked and says nothing; a phone with no passcode says so and a way out exists', () async {
      final r = await lockRig();
      r.device.result = UnlockResult.cancelled;
      await r.lock.unlock();
      expect(r.state.locked, isTrue);
      expect(r.state.message, isNull);
      expect(r.state.checking, isFalse);

      r.device.result = UnlockResult.unavailable;
      await r.lock.unlock();
      expect(r.state.locked, isTrue);
      expect(r.state.message, contains('no passcode or biometrics'));

      r.device.result = UnlockResult.lockedOut;
      await r.lock.unlock();
      expect(r.state.message, contains('Too many tries'));

      r.device.result = UnlockResult.unlocked;
      await r.lock.unlock();
      expect(r.state.locked, isFalse);
      expect(r.state.message, isNull);
    });

    test('one prompt at a time', () async {
      final r = await lockRig();
      r.device.hold = Completer<UnlockResult>();
      final first = r.lock.unlock();
      await r.lock.unlock();
      expect(r.device.prompts, 1);
      r.device.hold!.complete(UnlockResult.unlocked);
      await first;
      expect(r.state.locked, isFalse);
    });
  });

  group('the Settings switch', () {
    test('turning it on checks the phone and the person first, and saves the choice', () async {
      final r = await lockRig(enabled: false);
      expect(await r.lock.setEnabled(true), UnlockResult.unlocked);
      expect(r.state.enabled, isTrue);
      expect(r.prefs.getBool(appLockPrefKey), isTrue);
      expect(r.device.reasons.single, 'Turn on the app lock');
      expect(r.state.locked, isFalse, reason: 'they just proved it is them');
    });

    test('a phone that cannot check, or a failed check, leaves it off', () async {
      final r = await lockRig(enabled: false);
      r.device.supported = false;
      expect(await r.lock.setEnabled(true), UnlockResult.unavailable);
      expect(r.state.enabled, isFalse);
      expect(r.device.prompts, 0);

      r.device.supported = true;
      r.device.result = UnlockResult.cancelled;
      expect(await r.lock.setEnabled(true), UnlockResult.cancelled);
      expect(r.state.enabled, isFalse);
      expect(r.prefs.getBool(appLockPrefKey), isNull);
    });

    test('turning it off saves that too', () async {
      final r = await lockRig();
      await r.lock.unlock();
      await r.lock.setEnabled(false);
      expect(r.state.enabled, isFalse);
      expect(r.prefs.getBool(appLockPrefKey), isFalse);
      r.leaveFor(const Duration(hours: 1));
      expect(r.state.locked, isFalse);
    });
  });

  group('the privacy cover', () {
    test('is up whenever the app is not the active app, switch or no switch', () async {
      final r = await lockRig(enabled: false);
      expect(r.state.covered, isFalse);
      r.lifecycle(AppLifecycleState.inactive);
      expect(r.state.covered, isTrue);
      r.lifecycle(AppLifecycleState.hidden);
      r.lifecycle(AppLifecycleState.paused);
      expect(r.state.covered, isTrue);
      r.lifecycle(AppLifecycleState.resumed);
      expect(r.state.covered, isFalse);
    });
  });

  group('on screen', () {
    testWidgets('locked: the app is hidden behind the lock screen, which asks the phone at once', (tester) async {
      final device = FakeDeviceAuth()..hold = Completer<UnlockResult>();
      final rig = await pumpApp(tester, prefs: {appLockPrefKey: true}, device: device);
      expect(find.text('CouncilGPT is locked'), findsOneWidget);
      expect(find.text('Matters'), findsNothing, reason: 'nothing of the app shows');
      expect(find.byType(CouncilGptApp), findsOneWidget);
      expect(device.prompts, 1, reason: 'asked straight away, once');
      expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Unlock')).onPressed, isNull, reason: 'busy while the prompt is open');

      device.hold!.complete(UnlockResult.unlocked);
      await tester.pumpAndSettle();
      expect(find.text('CouncilGPT is locked'), findsNothing);
      expect(find.text('Matters'), findsOneWidget);
      expect(rig.container.read(appLockProvider).locked, isFalse);
    });

    testWidgets('locked and the phone says no: the screen stays, with Unlock and Sign out', (tester) async {
      final rig = await pumpApp(tester, prefs: {appLockPrefKey: true}, device: FakeDeviceAuth()..result = UnlockResult.unavailable);
      expect(find.text('CouncilGPT is locked'), findsOneWidget);
      expect(find.textContaining('no passcode or biometrics'), findsOneWidget);
      expect(find.text('Unlock'), findsOneWidget);
      await tester.tap(find.text('Sign out'));
      await tester.pumpAndSettle();
      expect(rig.container.read(authStateProvider), isNull);
      expect(find.text('CouncilGPT is locked'), findsNothing);
      expect(find.text('Email me a code'), findsOneWidget);
    });

    testWidgets('going to the app switcher puts the brand cover over everything', (tester) async {
      final rig = await pumpApp(tester);
      expect(find.byType(PrivacyCover), findsNothing);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      expect(rig.container.read(appLockProvider).covered, isTrue);
      expect(find.byType(PrivacyCover), findsOneWidget);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(find.byType(PrivacyCover), findsNothing);
    });
  });
}
