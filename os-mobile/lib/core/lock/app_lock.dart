import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:local_auth/local_auth.dart';

import '../pb/pb_client.dart';
import '../site.dart';

/// shared_preferences key for the app lock switch (Settings, M19).
const appLockPrefKey = 'app_lock';

/// How long the app may sit in the background before the lock asks again.
const appLockGrace = Duration(seconds: 60);

/// How a check of "is this the owner" ended.
enum UnlockResult {
  unlocked,

  /// The person backed out, or the system took the prompt away.
  cancelled,

  /// This phone has no passcode or biometrics set up (or no hardware).
  unavailable,

  /// Too many wrong tries; the phone makes them wait.
  lockedOut,

  /// Anything else.
  failed,
}

/// The phone's own check (Face ID, fingerprint, passcode), behind a seam so
/// tests can drive it.
abstract interface class DeviceAuth {
  /// The phone has a passcode or biometrics to check against.
  Future<bool> isSupported();

  Future<UnlockResult> authenticate(String reason);
}

class LocalAuthDeviceAuth implements DeviceAuth {
  const LocalAuthDeviceAuth();

  @override
  Future<bool> isSupported() async {
    try {
      return await LocalAuthentication().isDeviceSupported();
    } catch (_) {
      return false;
    }
  }

  @override
  Future<UnlockResult> authenticate(String reason) async {
    try {
      final ok = await LocalAuthentication().authenticate(localizedReason: reason);
      return ok ? UnlockResult.unlocked : UnlockResult.cancelled;
    } on LocalAuthException catch (e) {
      return switch (e.code) {
        LocalAuthExceptionCode.userCanceled ||
        LocalAuthExceptionCode.systemCanceled ||
        LocalAuthExceptionCode.timeout ||
        LocalAuthExceptionCode.userRequestedFallback ||
        LocalAuthExceptionCode.authInProgress => UnlockResult.cancelled,
        LocalAuthExceptionCode.noCredentialsSet ||
        LocalAuthExceptionCode.noBiometricsEnrolled ||
        LocalAuthExceptionCode.noBiometricHardware => UnlockResult.unavailable,
        LocalAuthExceptionCode.temporaryLockout || LocalAuthExceptionCode.biometricLockout => UnlockResult.lockedOut,
        _ => UnlockResult.failed,
      };
    } catch (_) {
      return UnlockResult.failed;
    }
  }
}

final deviceAuthProvider = Provider<DeviceAuth>((ref) => const LocalAuthDeviceAuth());

/// The clock the 60-second rule counts against (replaced in tests).
final appLockClockProvider = Provider<DateTime Function()>((ref) => DateTime.now);

/// What the lock looks like right now.
@immutable
class AppLockState {
  const AppLockState({this.enabled = false, this.locked = false, this.checking = false, this.covered = false, this.message});

  /// The Settings switch.
  final bool enabled;

  /// The lock screen is up: the app is closed to whoever is holding the phone.
  final bool locked;

  /// The phone's prompt is open.
  final bool checking;

  /// The privacy cover is up (the app is not the active app). Always on,
  /// whatever the switch says: it hides the screen in the app switcher.
  final bool covered;

  /// Plain words for the last failed unlock; null when there is nothing to say.
  final String? message;

  AppLockState copyWith({bool? enabled, bool? locked, bool? checking, bool? covered, Object? message = _keep}) => AppLockState(
    enabled: enabled ?? this.enabled,
    locked: locked ?? this.locked,
    checking: checking ?? this.checking,
    covered: covered ?? this.covered,
    message: identical(message, _keep) ? this.message : message as String?,
  );

  static const Object _keep = Object();
}

final appLockProvider = NotifierProvider<AppLock, AppLockState>(AppLock.new);

/// Keeps the app closed to anyone but its owner, when the owner asked for that.
///
/// With the switch on, the app locks when it starts and again when it comes back
/// after more than [appLockGrace] away. Locked, nothing of the app is shown until
/// the phone's own check (face, fingerprint or passcode) passes. Only a signed-in
/// session is locked: signing out empties the app anyway. The privacy cover is
/// separate and always on.
class AppLock extends Notifier<AppLockState> with WidgetsBindingObserver {
  DateTime? _leftAt;

  @override
  AppLockState build() {
    final enabled = ref.watch(sharedPreferencesProvider).getBool(appLockPrefKey) ?? false;
    WidgetsBinding.instance.addObserver(this);
    ref.onDispose(() => WidgetsBinding.instance.removeObserver(this));
    ref.listen(authStateProvider, (prev, next) {
      // Signing out opens nothing; signing in is itself proof of presence.
      if (next == null && state.locked) state = state.copyWith(locked: false, message: null);
    });
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    return AppLockState(
      enabled: enabled,
      locked: enabled && ref.read(authStateProvider) != null,
      covered: lifecycle != null && lifecycle != AppLifecycleState.resumed,
    );
  }

  @override
  // The notifier's own `state` is the lock; the lifecycle gets another name.
  // ignore: avoid_renaming_method_parameters
  void didChangeAppLifecycleState(AppLifecycleState lifecycle) {
    switch (lifecycle) {
      case AppLifecycleState.resumed:
        final left = _leftAt;
        _leftAt = null;
        final away = left == null ? Duration.zero : ref.read(appLockClockProvider)().difference(left);
        final relock = state.enabled && !state.locked && away > appLockGrace && ref.read(authStateProvider) != null;
        state = state.copyWith(covered: false, locked: relock ? true : null, message: relock ? null : state.message);
      case AppLifecycleState.inactive:
        // The app switcher, a call, a system prompt: hide the screen, but this is
        // not leaving yet (the phone's own unlock prompt is an `inactive` too).
        state = state.copyWith(covered: true);
      case AppLifecycleState.hidden:
      case AppLifecycleState.paused:
        _leftAt ??= ref.read(appLockClockProvider)();
        state = state.copyWith(covered: true);
      case AppLifecycleState.detached:
        break;
    }
  }

  /// Asks the phone to check the owner. Does nothing when not locked or when a
  /// check is already open.
  Future<UnlockResult> unlock() async {
    if (!state.locked || state.checking) return UnlockResult.cancelled;
    state = state.copyWith(checking: true, message: null);
    final result = await ref.read(deviceAuthProvider).authenticate('Unlock CouncilGPT');
    if (!ref.mounted) return result;
    state = switch (result) {
      UnlockResult.unlocked => state.copyWith(locked: false, checking: false, message: null),
      UnlockResult.cancelled => state.copyWith(checking: false),
      UnlockResult.unavailable => state.copyWith(
        checking: false,
        message: 'This phone has no passcode or biometrics set up, so it cannot check that it is you. Set one in the phone settings, or sign out.',
      ),
      UnlockResult.lockedOut => state.copyWith(checking: false, message: 'Too many tries. Wait a moment, or use the phone passcode.'),
      UnlockResult.failed => state.copyWith(checking: false, message: 'Could not unlock. Try again.'),
    };
    return result;
  }

  /// The Settings switch. Turning it on first checks that the phone can check
  /// the owner and that this person passes, so it can never lock them out;
  /// anything else leaves it off. Turning it off needs no check (they are in).
  Future<UnlockResult> setEnabled(bool on) async {
    if (!on) {
      await ref.read(sharedPreferencesProvider).setBool(appLockPrefKey, false);
      if (ref.mounted) state = state.copyWith(enabled: false, locked: false, message: null);
      return UnlockResult.unlocked;
    }
    final device = ref.read(deviceAuthProvider);
    if (!await device.isSupported()) return UnlockResult.unavailable;
    final result = await device.authenticate('Turn on the app lock');
    if (result != UnlockResult.unlocked || !ref.mounted) return result;
    await ref.read(sharedPreferencesProvider).setBool(appLockPrefKey, true);
    if (ref.mounted) state = state.copyWith(enabled: true);
    return result;
  }
}
