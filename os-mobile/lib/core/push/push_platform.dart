import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

/// Whether this phone lets the app show notifications.
enum PushPermission {
  /// Never asked (iOS, and Android 13 and later).
  notDetermined,
  granted,
  denied,
}

/// A notice from the server (`engine/src/workflow/push.ts`): a generic title,
/// and data holding only `kind`, `record`, maybe `matter`, and `link`.
@immutable
class PushMessage {
  const PushMessage({this.title, this.body, this.data = const {}});

  final String? title;
  final String? body;
  final Map<String, String> data;

  String get kind => data['kind'] ?? '';
  String? get matter => data['matter'];

  @override
  String toString() => 'PushMessage($kind, ${data['record']})';
}

/// The phone's push system, behind a seam so tests can drive it. Firebase
/// Cloud Messaging on both platforms ([FirebasePushPlatform]).
abstract interface class PushPlatform {
  /// `ios` or `android`, as `POST /api/os/devices` wants it.
  String get platform;

  /// Sets push up. False when this build cannot get notices (no Firebase
  /// config files yet, or no push on this platform); nothing else is called then.
  Future<bool> start();

  Future<PushPermission> permission();

  /// Shows the system's "Allow notifications?" question (once; after that the
  /// system answers with the stored choice).
  Future<PushPermission> requestPermission();

  /// This install's push token, or null when there is none yet.
  Future<String?> token();

  /// Throws the token away, so nothing sent to it arrives any more.
  Future<void> deleteToken();

  Stream<String> get tokenRefreshes;

  /// Notices that arrive while the app is on screen.
  Stream<PushMessage> get foreground;

  /// Notices tapped while the app was running in the background.
  Stream<PushMessage> get opened;

  /// The notice whose tap launched the app, if one did.
  Future<PushMessage?> initialMessage();
}

/// Firebase Cloud Messaging (APNs through FCM on iOS).
///
/// The app builds and runs without Firebase's config files, which are added
/// at release: `android/app/google-services.json` (picked up by the Google
/// services Gradle plugin when the file is there) and
/// `ios/Runner/GoogleService-Info.plist` (added to the Runner target in Xcode).
/// Without them [start] answers false, says so once in the log, and push is
/// simply off. See `os-mobile/docs/push-and-links.md`.
class FirebasePushPlatform implements PushPlatform {
  FirebasePushPlatform();

  static var _saidUnavailable = false;

  FirebaseMessaging get _fcm => FirebaseMessaging.instance;

  @override
  String get platform => defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';

  @override
  Future<bool> start() async {
    if (kIsWeb || !(defaultTargetPlatform == TargetPlatform.iOS || defaultTargetPlatform == TargetPlatform.android)) {
      return false;
    }
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp();
      // On screen, the app shows its own banner instead of the system's.
      await _fcm.setForegroundNotificationPresentationOptions(alert: false, badge: false, sound: false);
      return true;
    } catch (e) {
      if (!_saidUnavailable) {
        _saidUnavailable = true;
        debugPrint('Push notifications are off in this build (no Firebase config): $e');
      }
      return false;
    }
  }

  static PushPermission _status(NotificationSettings s) => switch (s.authorizationStatus) {
    AuthorizationStatus.authorized || AuthorizationStatus.provisional => PushPermission.granted,
    AuthorizationStatus.denied || AuthorizationStatus.deniedPermanently => PushPermission.denied,
    AuthorizationStatus.notDetermined => PushPermission.notDetermined,
  };

  @override
  Future<PushPermission> permission() async => _status(await _fcm.getNotificationSettings());

  @override
  Future<PushPermission> requestPermission() async => _status(await _fcm.requestPermission());

  @override
  Future<String?> token() async {
    try {
      if (defaultTargetPlatform == TargetPlatform.iOS) {
        // The FCM token needs the APNs one, which arrives a moment after launch.
        for (var i = 0; i < 10 && await _fcm.getAPNSToken() == null; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 500));
        }
      }
      // The registration token, which the server sends to (FCM HTTP v1
      // `message.token`), not the installation id that register() reports.
      // ignore: deprecated_member_use
      final t = await _fcm.getToken();
      return t == null || t.isEmpty ? null : t;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> deleteToken() async {
    try {
      // ignore: deprecated_member_use
      await _fcm.deleteToken();
    } catch (_) {}
  }

  @override
  // ignore: deprecated_member_use
  Stream<String> get tokenRefreshes => _fcm.onTokenRefresh;

  static PushMessage _message(RemoteMessage m) => PushMessage(
    title: m.notification?.title,
    body: m.notification?.body,
    data: {for (final e in m.data.entries) e.key: '${e.value}'},
  );

  @override
  Stream<PushMessage> get foreground => FirebaseMessaging.onMessage.map(_message);

  @override
  Stream<PushMessage> get opened => FirebaseMessaging.onMessageOpenedApp.map(_message);

  @override
  Future<PushMessage?> initialMessage() async {
    final m = await _fcm.getInitialMessage();
    return m == null ? null : _message(m);
  }
}
