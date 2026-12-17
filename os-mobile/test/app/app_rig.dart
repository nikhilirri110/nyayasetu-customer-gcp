import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/app/app.dart';
import 'package:councilgpt_os/app/router.dart';
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/lock/app_lock.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/core/pb/pb_client.dart';
import 'package:councilgpt_os/core/pb/secure_auth_store.dart';
import 'package:councilgpt_os/core/push/device_cleanup.dart' show secretStoreProvider;
import 'package:councilgpt_os/core/site.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' show Semantics;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app_fonts.dart';
import '../core/pb_client_test.dart' show FakeSecrets, fakeJwt;

/// A phone whose lock check answers what the test says.
class FakeDeviceAuth implements DeviceAuth {
  bool supported = true;
  UnlockResult result = UnlockResult.unlocked;
  Completer<UnlockResult>? hold;
  int prompts = 0;
  final reasons = <String>[];

  @override
  Future<bool> isSupported() async => supported;

  @override
  Future<UnlockResult> authenticate(String reason) async {
    prompts++;
    reasons.add(reason);
    return hold == null ? result : hold!.future;
  }
}

Map<String, dynamic> userJson({String role = 'partner', String firm = 'f1', String title = 'Partner'}) => {
  'id': 'u1',
  'collectionId': 'c1',
  'collectionName': 'users',
  'name': 'Jordan Smith',
  'email': 'j.smith@ashfordkeane.com',
  'role': role,
  'firm': firm,
  'title': title,
};

Map<String, dynamic> approvalJson(String id, {String requiredRole = 'any', String matter = 'm1', String title = 'Send external email'}) => {
  'id': id,
  'collectionName': 'approvals',
  'title': title,
  'matter': matter,
  'status': 'pending',
  'required_role': requiredRole,
};

Map<String, dynamic> matterJson(String id, String name, {String status = 'active', String lisa = 'idle', String number = '23-0412'}) => {
  'id': id,
  'collectionName': 'matters',
  'name': name,
  'number': number,
  'status': status,
  'lisa_state': lisa,
};

Map<String, dynamic> firmJson({bool calendar = false, bool browser = false, bool emailTriage = true}) => {
  'id': 'f1',
  'collectionName': 'firms',
  'name': 'Ashford Keane LLP',
  'settings': {
    'model_policy': {'calendar': calendar, 'web_browser': browser, 'email_triage': emailTriage},
  },
};

/// The whole app, signed in (or not), with the live lists answered from memory.
class AppRig {
  AppRig(this.container, this.store, this.deviceAuth, this.requests, this.queries, this.secrets);

  final ProviderContainer container;
  final SecureAuthStore store;
  final FakeDeviceAuth deviceAuth;
  final List<(String, String, Object?)> requests;

  /// Every live list the app asked for, in order.
  final List<LiveQuery> queries;

  /// The phone's secure storage (session, pending device delete).
  final FakeSecrets secrets;

  /// Where the router is, as a path with its query.
  String get location => container.read(routerProvider).routerDelegate.currentConfiguration.uri.toString();

  GoRouter get router => container.read(routerProvider);
}

Future<AppRig> pumpApp(
  WidgetTester tester, {
  bool signedIn = true,
  String role = 'partner',
  String firm = 'f1',
  List<Map<String, dynamic>> approvals = const [],
  List<Map<String, dynamic>> matters = const [],
  List<Map<String, dynamic>> proposals = const [],
  List<Map<String, dynamic>> inboxItems = const [],
  Map<String, List<Map<String, dynamic>>> lists = const {},
  Map<String, dynamic>? firmRecord,
  Map<String, Object> prefs = const {},
  bool dark = false,
  double textScale = 1,
  Size size = const Size(390, 844),
  Future<(int, Object)> Function(http.Request)? api,
  FakeDeviceAuth? device,
  List<Override> overrides = const [],
  Stream<List<RecordModel>>? Function(LiveQuery q)? liveOverride,
  Stream<RecordModel>? Function(LiveRecordQuery q)? liveRecordOverride,
}) async {
  await loadAppFonts();
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  tester.platformDispatcher.platformBrightnessTestValue = dark ? Brightness.dark : Brightness.light;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.platformDispatcher.clearAllTestValues);

  SharedPreferences.setMockInitialValues({'site': 'us', ...prefs});
  final sp = await SharedPreferences.getInstance();
  final secrets = FakeSecrets();
  final store = await SecureAuthStore.open(secrets, site: Site.us.baseUrl);
  if (signedIn) store.save(fakeJwt(), RecordModel.fromJson(userJson(role: role, firm: firm)));
  device ??= FakeDeviceAuth();
  final requests = <(String, String, Object?)>[];
  http.Client client() => MockClient((req) async {
    final body = req.body.isEmpty ? null : req.body;
    requests.add((req.method, req.url.path, body));
    final (status, json) = await (api?.call(req) ?? Future.value((404, <String, Object>{'error': 'no script'})));
    return http.Response(jsonEncode(json), status, headers: {'content-type': 'application/json'});
  });

  final queries = <LiveQuery>[];
  List<RecordModel> list(LiveQuery q) {
    queries.add(q);
    return switch (q.collection) {
      'approvals' => [for (final a in approvals) RecordModel.fromJson(a)],
      'matters' => [for (final m in matters) RecordModel.fromJson(m)],
      'proposals' => [for (final p in proposals) RecordModel.fromJson(p)],
      'inbox_items' => [for (final i in inboxItems) RecordModel.fromJson(i)],
      _ => [for (final r in lists[q.collection] ?? const <Map<String, dynamic>>[]) RecordModel.fromJson(r)],
    };
  }

  /// One record by id out of the same data the lists answer from.
  Map<String, dynamic>? record(String collection, String id) {
    final source = switch (collection) {
      'approvals' => approvals,
      'matters' => matters,
      'proposals' => proposals,
      'inbox_items' => inboxItems,
      _ => lists[collection] ?? const <Map<String, dynamic>>[],
    };
    for (final r in source) {
      if (r['id'] == id) return r;
    }
    return null;
  }

  final container = ProviderContainer(
    overrides: [
      sharedPreferencesProvider.overrideWithValue(sp),
      authStoreProvider.overrideWithValue(store),
      httpClientProvider.overrideWithValue(client()),
      pbInnerClientProvider.overrideWithValue(client),
      deviceAuthProvider.overrideWithValue(device),
      secretStoreProvider.overrideWithValue(secrets),
      liveListProvider.overrideWith((ref, q) => liveOverride?.call(q) ?? Stream.value(list(q))),
      liveRecordProvider.overrideWith((ref, q) {
        final custom = liveRecordOverride?.call(q);
        if (custom != null) return custom;
        if (q.collection == 'firms') return Stream.value(RecordModel.fromJson(firmRecord ?? firmJson()));
        final found = record(q.collection, q.id);
        return found == null ? Stream<RecordModel>.error('no record') : Stream.value(RecordModel.fromJson(found));
      }),
      ...overrides,
    ],
  );
  addTearDown(container.dispose);
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const CouncilGptApp()));
  await tester.pumpAndSettle();
  return AppRig(container, store, device, requests, queries, secrets);
}

/// Records the platform haptics the app asks for.
List<String> captureHaptics(WidgetTester tester) {
  final haptics = <String>[];
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
    if (call.method == 'HapticFeedback.vibrate') haptics.add('${call.arguments}');
    return null;
  });
  addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
  return haptics;
}

/// A widget that announces itself to screen readers as [label] (no need to turn
/// the semantics tree on).
Finder labelled(Pattern label) => find.byWidgetPredicate((w) {
  if (w is! Semantics) return false;
  final l = w.properties.label;
  return l != null && (label is RegExp ? label.hasMatch(l) : l == label);
});
