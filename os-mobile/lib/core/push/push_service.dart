import 'dart:async';
import 'dart:convert';
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/foundation.dart' show ValueNotifier;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../api/api_client.dart';
import '../app_settings.dart';
import '../lifecycle.dart' show liveRefreshProvider;
import '../links/deep_links.dart';
import '../pb/pb_client.dart';
import '../pb/secure_auth_store.dart';
import '../site.dart';
import 'device_cleanup.dart';
import 'device_id.dart';
import 'push_platform.dart';

export 'push_platform.dart' show PushMessage, PushPermission, PushPlatform;

/// The phone's push system. Replaced in tests.
final pushPlatformProvider = Provider<PushPlatform>((ref) => FirebasePushPlatform());

/// This build's version for the `devices` row, e.g. `1.0.0+1`. Replaced in tests.
final appVersionProvider = Provider<Future<String> Function()>((ref) => () async {
  final info = await PackageInfo.fromPlatform();
  return info.buildNumber.isEmpty ? info.version : '${info.version}+${info.buildNumber}';
});

/// What "Turn on notifications" came to.
enum TurnOnOutcome {
  /// Allowed, and this phone is registered.
  registered,

  /// Allowed, but the phone could not be registered yet (offline); it is tried again.
  notRegistered,

  /// The person said no to the system question.
  refused,

  /// Notifications were refused earlier: the phone's Settings were opened.
  openedSettings,

  /// No push in this build, or a custom server.
  unavailable,
}

/// Secure-storage entry holding this phone's `devices` row on [site]: its id,
/// the person it belongs to and the token it was registered with.
String deviceEntryKey(String site) => 'push_device@$site';

/// shared_preferences: the app has been opened before (the question about
/// notifications is never asked on the very first launch).
const pushLaunchedBeforeKey = 'push_launched_before';

/// shared_preferences: when the person last chose "Not now" (epoch ms).
const pushOfferDeclinedAtKey = 'push_offer_declined_at';

/// How long "Not now" holds before the app asks again (after a later sign-in or launch).
const pushOfferQuietFor = Duration(days: 14);

/// True while the app should ask the person to turn notifications on (the
/// sheet in `lib/app/push_host.dart`).
final pushOfferProvider = NotifierProvider<PushFlag, bool>(PushFlag.new);

class PushFlag extends Notifier<bool> {
  @override
  bool build() => false;

  void set(bool value) => state = value;
}

/// The notice to show as an in-app banner, while the app is on screen.
final pushBannerProvider = NotifierProvider<PushSlot<PushMessage>, PushMessage?>(PushSlot<PushMessage>.new);

/// A place in the app a tapped notice asks to open (`lib/app/push_host.dart` opens it).
final pushOpenProvider = NotifierProvider<PushSlot<String>, String?>(PushSlot<String>.new);

class PushSlot<T> extends Notifier<T?> {
  @override
  T? build() => null;

  void set(T? value) => state = value;
}

/// The Lisa threads on screen, so a reply that lands in the one being read
/// does not also pop a banner. The thread registers itself while it is built.
class OpenThreads {
  final _open = <Object, ({String Function() matter, bool Function() showing})>{};

  /// [matter] is the thread's matter; [showing] says whether the thread is
  /// the screen in front right now.
  void enter(Object owner, {required String Function() matter, required bool Function() showing}) =>
      _open[owner] = (matter: matter, showing: showing);

  void leave(Object owner) => _open.remove(owner);

  bool isShowing(String matter) => _open.values.any((e) => e.matter() == matter && e.showing());
}

final openThreadsProvider = Provider<OpenThreads>((ref) => OpenThreads());

/// The session the phone is registered under.
typedef _Session = ({String site, String user, String token});

/// Push notices for this phone.
///
///  * Asks for permission only after sign-in (never on the first launch), with
///    a one-line sheet first ([pushOfferProvider]).
///  * Registers the token with `POST /api/os/devices` at app start, on sign-in
///    and when the token changes, once per change; any delete a sign-out could
///    not finish is retried first (`DeviceCleanup.retry`).
///  * Keeps the row's id per site in secure storage and puts it back in
///    [currentDeviceIdProvider] on every launch, so Settings and sign-out know
///    it. Sign-out itself deletes the row (`AuthController.signOut`).
///  * Shows notices that arrive on screen as a banner, except a reply from
///    Lisa in the thread the person is reading; a tapped notice opens its
///    `link` through [DeepLinks].
///
/// Only on the regional sites: a custom server has no push (spec §1).
class PushService {
  PushService(this._ref);

  final Ref _ref;

  var _started = false;

  /// Push works in this build (Firebase is set up).
  bool get available => _available;
  var _available = false;

  var _launchedBefore = false;
  var _signedInThisRun = false;
  _Session? _session;

  /// `site|user|token` last registered in this run.
  String? _registered;
  Future<void>? _syncing;
  var _again = false;
  final _subs = <StreamSubscription<Object?>>[];

  PushPlatform get _platform => _ref.read(pushPlatformProvider);

  _Session? _current() {
    final user = _ref.read(authStateProvider);
    if (user == null) return null;
    final store = _ref.read(authStoreProvider);
    final site = _ref.read(siteProvider).baseUrl;
    if (store.site != site) return null;
    return (site: site, user: user.id, token: store.token);
  }

  bool _isCurrent(_Session s) {
    final now = _current();
    return now != null && now.site == s.site && now.user == s.user;
  }

  /// Keeps [_session]'s token the newest one while it is still the same person and site.
  void _followToken() {
    final was = _session;
    final now = _current();
    if (was == null || now == null || now.token.isEmpty) return;
    if (now.site == was.site && now.user == was.user) _session = now;
  }

  bool get _pushSite => _ref.read(siteProvider) is PresetSite;

  /// Sets push up for this run. Idempotent.
  Future<void> start() async {
    if (_started) return;
    _started = true;
    final prefs = _ref.read(sharedPreferencesProvider);
    _launchedBefore = prefs.getBool(pushLaunchedBeforeKey) ?? false;
    if (!_launchedBefore) unawaited(prefs.setBool(pushLaunchedBeforeKey, true));
    _session = _current();
    // The session's token renews during the day; the delete a sign-out may
    // leave for later must carry the one it had at its end.
    _subs.add(_ref.read(authStoreProvider).onChange.listen((_) => _followToken(), onError: (Object _) {}));
    // Before anything else: Settings and sign-out need the row id even when
    // push itself is off in this build.
    await _restore();
    _available = await _platform.start();
    if (!_ref.mounted) return;
    offerable.value = canTurnOn;
    if (!_available) return;
    _subs
      ..add(_platform.tokenRefreshes.listen((_) => unawaited(sync()), onError: (Object _) {}))
      ..add(_platform.foreground.listen(_onForeground, onError: (Object _) {}))
      ..add(_platform.opened.listen(open, onError: (Object _) {}));
    try {
      final first = await _platform.initialMessage();
      if (first != null && _ref.mounted) open(first);
    } catch (_) {}
    await sync();
    await _maybeOffer();
  }

  void dispose() {
    offerable.dispose();
    for (final s in _subs) {
      unawaited(s.cancel());
    }
    _subs.clear();
  }

  /// Called when the signed-in person changes.
  Future<void> authChanged(String? prev, String? next) async {
    if (prev != null) await _signedOut();
    if (next == null) return;
    _signedInThisRun = true;
    _session = _current();
    await _restore();
    await sync();
    await _maybeOffer();
  }

  /// Registers this phone's token when it is new for this person and site.
  /// Calls that arrive while one is running share it (and run it once more).
  Future<void> sync() {
    final running = _syncing;
    if (running != null) {
      _again = true;
      return running;
    }
    return _syncing = _syncLoop().whenComplete(() => _syncing = null);
  }

  Future<void> _syncLoop() async {
    do {
      _again = false;
      await _syncOnce();
    } while (_again && _ref.mounted);
  }

  Future<void> _syncOnce() async {
    if (!_available || !_pushSite) return;
    final s = _current();
    if (s == null) return;
    try {
      if (await _platform.permission() != PushPermission.granted) return;
      // A row a sign-out could not delete goes first, so it can never be
      // confused with the one about to be made.
      await _ref.read(deviceCleanupProvider).retry();
      final token = await _platform.token();
      if (token == null || !_ref.mounted || !_isCurrent(s)) return;
      final key = '${s.site}|${s.user}|$token';
      if (key == _registered && _ref.read(currentDeviceIdProvider) != null) return;
      final reply = await _ref.read(osApiProvider).post<Object?>('/devices', {
        'platform': _platform.platform,
        'token': token,
        'app_version': await _version(),
        'locale': _locale(),
      });
      final id = reply is Map ? reply['id'] : null;
      if (id is! String || id.isEmpty || !_ref.mounted) return;
      if (!_isCurrent(s)) {
        // Signed out while it was being made: it belongs to a finished session.
        await _ref.read(deviceCleanupProvider).remember(id: id, site: s.site, token: s.token);
        return;
      }
      _registered = key;
      _ref.read(currentDeviceIdProvider.notifier).set(id);
      await _persist(s, id, token);
    } catch (_) {
      // Offline or refused: the next launch, sign-in, token change or return to
      // the app tries again.
    }
  }

  Future<String> _version() async {
    try {
      final v = await _ref.read(appVersionProvider)();
      return v.length > 32 ? v.substring(0, 32) : v;
    } catch (_) {
      return '';
    }
  }

  static String _locale() {
    final tag = PlatformDispatcher.instance.locale.toLanguageTag();
    return tag.length > 16 ? tag.substring(0, 16) : tag;
  }

  SecretStore get _secrets => _ref.read(secretStoreProvider);

  Future<void> _restore() async {
    final s = _current();
    if (s == null || _ref.read(currentDeviceIdProvider) != null) return;
    try {
      final raw = await _secrets.read(deviceEntryKey(s.site));
      if (raw == null || !_ref.mounted || !_isCurrent(s)) return;
      final m = jsonDecode(raw);
      if (m is Map && m['user'] == s.user && m['id'] is String) {
        _ref.read(currentDeviceIdProvider.notifier).set(m['id'] as String);
      }
    } catch (_) {
      // Unreadable: the next registration writes it again.
    }
  }

  Future<void> _persist(_Session s, String id, String token) async {
    try {
      await _secrets.write(deviceEntryKey(s.site), jsonEncode({'id': id, 'user': s.user, 'token': token}));
    } catch (_) {}
  }

  Future<void> _signedOut() async {
    final was = _session;
    _session = null;
    _registered = null;
    _ref.read(pushOfferProvider.notifier).set(false);
    _ref.read(pushBannerProvider.notifier).set(null);
    final id = _ref.read(currentDeviceIdProvider);
    if (id != null && was != null) {
      // The session ended without signing out here (the server refused it, or
      // the site changed), so nothing deleted the row: that happens on the next
      // launch or sign-in, as for a sign-out that could not reach the server.
      await _ref.read(deviceCleanupProvider).remember(id: id, site: was.site, token: was.token);
      if (!_ref.mounted) return;
      _ref.read(currentDeviceIdProvider.notifier).set(null);
    }
    if (was != null) {
      try {
        await _secrets.delete(deviceEntryKey(was.site));
      } catch (_) {}
    }
    // Whatever is still sent to the old token stops arriving; the next person
    // to sign in gets a new one.
    if (_available) await _platform.deleteToken();
  }

  // ---- asking ----

  Future<void> _maybeOffer() async {
    if (!_available || !_pushSite || _current() == null) return;
    if (!_signedInThisRun && !_launchedBefore) return;
    final declined = _ref.read(sharedPreferencesProvider).getInt(pushOfferDeclinedAtKey);
    if (declined != null && DateTime.now().difference(DateTime.fromMillisecondsSinceEpoch(declined)) < pushOfferQuietFor) return;
    try {
      if (await _platform.permission() != PushPermission.notDetermined) return;
    } catch (_) {
      return;
    }
    if (_ref.mounted && _current() != null) _ref.read(pushOfferProvider.notifier).set(true);
  }

  /// "Turn on notifications": the system question, then registration.
  Future<void> accept() async {
    _ref.read(pushOfferProvider.notifier).set(false);
    try {
      final answer = await _platform.requestPermission();
      if (answer == PushPermission.granted) await sync();
    } catch (_) {}
  }

  /// Whether Settings may offer "Turn on notifications" (push works in this
  /// build and on this server).
  bool get canTurnOn => _available && _pushSite;

  /// [canTurnOn], as it becomes known once push has started.
  final offerable = ValueNotifier<bool>(false);

  /// Settings' "Turn on notifications", at any time (after "Not now" too): the
  /// system question when it has not been answered, the phone's Settings when
  /// notifications were refused there, then registration.
  Future<TurnOnOutcome> turnOn() async {
    if (!canTurnOn) return TurnOnOutcome.unavailable;
    _ref.read(pushOfferProvider.notifier).set(false);
    try {
      var answer = await _platform.permission();
      if (answer == PushPermission.denied) {
        await _ref.read(openAppSettingsProvider)();
        return TurnOnOutcome.openedSettings;
      }
      if (answer == PushPermission.notDetermined) answer = await _platform.requestPermission();
      if (answer != PushPermission.granted) return TurnOnOutcome.refused;
      await sync();
      return _ref.mounted && _ref.read(currentDeviceIdProvider) != null ? TurnOnOutcome.registered : TurnOnOutcome.notRegistered;
    } catch (_) {
      return TurnOnOutcome.notRegistered;
    }
  }

  /// "Not now": the app asks again after [pushOfferQuietFor].
  void decline() {
    _ref.read(pushOfferProvider.notifier).set(false);
    unawaited(_ref.read(sharedPreferencesProvider).setInt(pushOfferDeclinedAtKey, DateTime.now().millisecondsSinceEpoch));
  }

  // ---- notices ----

  void _onForeground(PushMessage m) {
    if (!_ref.mounted || _current() == null) return;
    final matter = m.matter;
    if (m.kind == 'lisa_reply' && matter != null && _ref.read(openThreadsProvider).isShowing(matter)) return;
    _ref.read(pushBannerProvider.notifier).set(m);
  }

  /// Opens what a tapped notice (or banner) points at.
  void open(PushMessage m) {
    if (!_ref.mounted) return;
    _ref.read(pushBannerProvider.notifier).set(null);
    _ref.read(pushOpenProvider.notifier).set(DeepLinks.forNotice(m.data));
  }
}

/// Started at launch (`LifecycleHost`).
final pushServiceProvider = Provider<PushService>((ref) {
  final service = PushService(ref);
  ref.listen(authStateProvider.select((u) => u?.id), (prev, next) {
    if (prev != next) unawaited(service.authChanged(prev, next));
  });
  // Back in the app, or back online: settings may have changed (notifications
  // allowed in the phone's Settings) or a registration may still be owed.
  ref.listen(liveRefreshProvider, (_, _) => unawaited(service.sync()));
  ref.onDispose(service.dispose);
  unawaited(Future.microtask(service.start));
  return service;
});
