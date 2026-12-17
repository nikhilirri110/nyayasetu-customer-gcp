import 'dart:convert';

import 'package:councilgpt_os/app/push_host.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/push/push_service.dart';
import 'package:councilgpt_os/features/approvals/approval_screen.dart';
import 'package:councilgpt_os/features/lisa_thread/lisa_thread.dart';
import 'package:councilgpt_os/features/matters/matter_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';

import '../core/fake_push.dart';
import '../core/pb_client_test.dart' show fakeJwt;
import 'app_rig.dart';

/// The app with push started on a phone the test drives.
Future<(AppRig, FakePushPlatform)> pumpPush(
  WidgetTester tester, {
  FakePushPlatform? platform,
  List<Map<String, dynamic>> matters = const [],
  Map<String, Object> prefs = const {'push_launched_before': true},
  Future<(int, Object)> Function(http.Request)? api,
  Stream<RecordModel>? Function(LiveRecordQuery q)? record,
}) async {
  platform ??= FakePushPlatform();
  final rig = await pumpApp(
    tester,
    matters: matters,
    prefs: prefs,
    api: (req) async {
      if (req.method == 'POST' && req.url.path == '/api/os/devices') return (200, {'id': 'dev1'});
      return await api?.call(req) ?? (404, {'error': 'no script'});
    },
    liveRecordOverride: record,
    overrides: [
      pushPlatformProvider.overrideWithValue(platform),
      appVersionProvider.overrideWithValue(() async => '1.0.0+1'),
    ],
  );
  // What LifecycleHost does at launch: the service starts itself.
  rig.container.read(pushServiceProvider); // starts itself, as at launch
  await tester.pumpAndSettle();
  return (rig, platform);
}

void main() {
  testWidgets('foreground_push_suppressed_on_open_thread', (tester) async {
    final (rig, push) = await pumpPush(tester, matters: [matterJson('m1', 'Harlow v Pell'), matterJson('m2', 'Ortiz lease')]);
    rig.router.go('/matters/m1?tab=lisa');
    await tester.pumpAndSettle();
    expect(find.byType(LisaThread), findsOneWidget);

    // Lisa answers in the thread being read: no banner.
    push.foregroundNotices.add(notice('lisa_reply', record: 'msg1', matter: 'm1', link: '/m/matters/m1?tab=lisa'));
    await tester.pumpAndSettle();
    expect(find.text('Lisa has answered'), findsNothing);

    // Something else needs the person: a banner, over the thread.
    push.foregroundNotices.add(notice('approval', record: 'a1', link: '/m/approvals/a1'));
    await tester.pumpAndSettle();
    expect(find.text('An approval needs you'), findsOneWidget);
    expect(find.text('Open CouncilGPT to see it'), findsNothing, reason: 'the lock-screen line says nothing inside the app');
    await tester.tap(find.byKey(const ValueKey('push-banner-dismiss')));
    await tester.pumpAndSettle();
    expect(find.text('An approval needs you'), findsNothing);

    // A reply in another matter's thread: a banner that opens that thread.
    push.foregroundNotices.add(notice('lisa_reply', record: 'msg2', matter: 'm2', link: '/m/matters/m2?tab=lisa'));
    await tester.pumpAndSettle();
    expect(find.text('Lisa has answered'), findsOneWidget);
    await tester.tap(find.text('Lisa has answered'));
    await tester.pumpAndSettle();
    expect(rig.location, '/matters/m2?tab=lisa');
    expect(tester.widget<MatterScreen>(find.byType(MatterScreen)).id, 'm2');
    expect(find.text('Lisa has answered'), findsNothing);

    // Off the thread (Today), a reply in m1 does show.
    rig.router.go('/today');
    await tester.pumpAndSettle();
    push.foregroundNotices.add(notice('lisa_reply', record: 'msg3', matter: 'm1'));
    await tester.pumpAndSettle();
    expect(find.text('Lisa has answered'), findsOneWidget);

    // The banner goes away on its own.
    await tester.pump(PushHost.bannerFor + const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.text('Lisa has answered'), findsNothing);
  });

  group('deeplink_to_forbidden_matter_shows_no_access', () {
    Future<(int, Object)> closure(http.Request req, int status, String error) async =>
        req.url.path == '/api/os/matters/m9/closure' ? (status, {'error': error}) : (404, {'error': 'no script'});

    Stream<RecordModel>? hidden(LiveRecordQuery q) => q.collection == 'matters' && q.id == 'm9'
        // PocketBase answers a walled or deleted matter with 404.
        ? Stream<RecordModel>.error(const ApiError(ApiErrorKind.notFound, ApiError.notFoundMessage, status: 404))
        : null;

    testWidgets('a tapped notice for a walled matter', (tester) async {
      final (rig, push) = await pumpPush(
        tester,
        api: (req) => closure(req, 403, 'An ethical wall screens you from this matter'),
        record: hidden,
      );
      push.openedNotices.add(notice('lisa_reply', record: 'msg1', matter: 'm9', link: '/m/matters/m9?tab=lisa'));
      await tester.pumpAndSettle();
      expect(rig.location, '/matters/m9?tab=lisa');
      expect(find.text("You don't have access to this"), findsOneWidget);
      expect(find.textContaining('An ethical wall separates you from this matter'), findsOneWidget);
      expect(find.byType(LisaThread), findsNothing);
      expect(rig.container.read(authStateProvider), isNotNull, reason: 'no sign-out');
      expect(tester.takeException(), isNull);
    });

    testWidgets('a universal link to a deleted matter', (tester) async {
      final (rig, _) = await pumpPush(tester, api: (req) => closure(req, 404, 'Matter not found'), record: hidden);
      rig.router.go('https://app.us.councilgpt.com/m/matters/m9?tab=plan');
      await tester.pumpAndSettle();
      expect(rig.location, '/matters/m9?tab=plan');
      expect(find.text('This was removed'), findsOneWidget);
      expect(rig.container.read(authStateProvider), isNotNull);
    });

    testWidgets('an app-scheme link to a matter off the team', (tester) async {
      final (rig, _) = await pumpPush(tester, api: (req) => closure(req, 403, 'You are not on this matter team'), record: hidden);
      rig.router.go('councilgptos://matters/m9');
      await tester.pumpAndSettle();
      expect(rig.location, '/matters/m9');
      expect(find.text("You don't have access to this"), findsOneWidget);
      expect(find.textContaining('visible only to their team'), findsOneWidget);
      expect(rig.container.read(authStateProvider), isNotNull);
    });
  });

  testWidgets('the notice that launched the app opens its page', (tester) async {
    final platform = FakePushPlatform()..initial = notice('approval', record: 'a1', link: '/m/approvals/a1');
    final (rig, _) = await pumpPush(tester, platform: platform);
    expect(rig.location, '/approvals/a1');
    expect(find.byType(ApprovalScreen), findsOneWidget);
    // Back returns to Today, where the app would have opened.
    expect(rig.router.canPop(), isTrue);
  });

  testWidgets('a notice tapped while signed out opens after sign-in', (tester) async {
    final platform = FakePushPlatform();
    final rig = await pumpApp(
      tester,
      signedIn: false,
      overrides: [pushPlatformProvider.overrideWithValue(platform), appVersionProvider.overrideWithValue(() async => '1')],
    );
    rig.container.read(pushServiceProvider); // starts itself, as at launch
    await tester.pumpAndSettle();
    platform.openedNotices.add(notice('approval', record: 'a7', link: '/m/approvals/a7'));
    await tester.pumpAndSettle();
    expect(rig.location, startsWith('/sign-in'));
    expect(Uri.parse(rig.location).queryParameters['from'], '/approvals/a7');
  });

  group('asking for notifications', () {
    testWidgets('a one-line sheet after sign-in; Turn on asks the phone, then registers', (tester) async {
      final platform = FakePushPlatform(status: PushPermission.notDetermined);
      final (rig, _) = await pumpPush(tester, platform: platform);
      expect(find.text('Turn on notifications?'), findsOneWidget);
      expect(find.text('CouncilGPT can tell you when an approval, a reply from Lisa or a deadline needs you.'), findsOneWidget);
      expect(platform.permissionRequests, 0, reason: 'the phone asks only after the person says yes here');

      await tester.tap(find.text('Turn on notifications'));
      await tester.pumpAndSettle();
      expect(platform.permissionRequests, 1);
      final posts = rig.requests.where((r) => r.$1 == 'POST' && r.$2 == '/api/os/devices').toList();
      expect(posts, hasLength(1));
      expect(jsonDecode(posts.single.$3! as String)['token'], 'fcm-token-0001');
      expect(find.text('Turn on notifications?'), findsNothing);
    });

    testWidgets('Not now closes it and asks nothing of the phone', (tester) async {
      final platform = FakePushPlatform(status: PushPermission.notDetermined);
      final (rig, _) = await pumpPush(tester, platform: platform);
      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      expect(find.text('Turn on notifications?'), findsNothing);
      expect(platform.permissionRequests, 0);
      expect(rig.requests.where((r) => r.$2 == '/api/os/devices'), isEmpty);
      expect(rig.container.read(pushOfferProvider), isFalse);
    });

    testWidgets('never on the sign-in screen; asked once signed in', (tester) async {
      final platform = FakePushPlatform(status: PushPermission.notDetermined);
      final rig = await pumpApp(
        tester,
        signedIn: false,
        prefs: const {'push_launched_before': true},
        overrides: [pushPlatformProvider.overrideWithValue(platform), appVersionProvider.overrideWithValue(() async => '1')],
      );
      rig.container.read(pushServiceProvider); // starts itself, as at launch
      await tester.pumpAndSettle();
      expect(find.text('Turn on notifications?'), findsNothing);
      // Even if something asks for it there, it waits for the app.
      rig.container.read(pushOfferProvider.notifier).set(true);
      await tester.pumpAndSettle();
      expect(find.text('Turn on notifications?'), findsNothing);
      rig.container.read(pushOfferProvider.notifier).set(false);

      // Signing in asks, once the app is on screen.
      rig.store.save(fakeJwt(), RecordModel.fromJson(userJson()));
      await tester.pumpAndSettle();
      expect(rig.location, '/today');
      expect(find.text('Turn on notifications?'), findsOneWidget);
      expect(platform.permissionRequests, 0);
    });
  });

  testWidgets('a banner is readable in dark mode and at large text', (tester) async {
    final (_, push) = await pumpPushDark(tester);
    push.foregroundNotices.add(notice('approval', record: 'a1', link: '/m/approvals/a1'));
    await tester.pumpAndSettle();
    expect(find.text('An approval needs you'), findsOneWidget);
    expect(tester.takeException(), isNull);
    final size = tester.getSize(find.byKey(const ValueKey('push-banner-dismiss')));
    expect(size.width, greaterThanOrEqualTo(44));
    expect(size.height, greaterThanOrEqualTo(44));
  });
}

Future<(AppRig, FakePushPlatform)> pumpPushDark(WidgetTester tester) async {
  final platform = FakePushPlatform();
  final rig = await pumpApp(
    tester,
    dark: true,
    textScale: 2,
    overrides: [pushPlatformProvider.overrideWithValue(platform), appVersionProvider.overrideWithValue(() async => '1')],
  );
  rig.container.read(pushServiceProvider); // starts itself, as at launch
  await tester.pumpAndSettle();
  return (rig, platform);
}
