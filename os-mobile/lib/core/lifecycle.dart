import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'pb/pb_client.dart';
import 'session.dart';

// ---------------------------------------------------------------------------
// Refreshing every live list at once
// ---------------------------------------------------------------------------

/// Every live provider watches this. Bumping it makes each one drop its
/// realtime subscription and start again: resubscribe, then fetch.
final liveRefreshProvider = NotifierProvider<LiveRefresh, int>(LiveRefresh.new);

class LiveRefresh extends Notifier<int> {
  @override
  int build() => 0;

  void refreshAll() => state++;
}

// ---------------------------------------------------------------------------
// Connectivity
// ---------------------------------------------------------------------------

enum Connection { online, offline }

/// What the phone's network looks like, behind a seam so tests can drive it.
abstract interface class ConnectivitySource {
  /// Whether any network interface is up right now.
  Future<bool> isUp();

  /// Whether a network interface is up, as it changes.
  Stream<bool> get changes;
}

class PlusConnectivitySource implements ConnectivitySource {
  const PlusConnectivitySource();

  static bool _up(List<ConnectivityResult> r) => r.any((c) => c != ConnectivityResult.none);

  @override
  Future<bool> isUp() async => _up(await Connectivity().checkConnectivity());

  @override
  Stream<bool> get changes => Connectivity().onConnectivityChanged.map(_up);
}

final connectivitySourceProvider = Provider<ConnectivitySource>((ref) => const PlusConnectivitySource());

/// Online or offline. Offline when the phone has no network, and also when a
/// fetch could not reach the server (a Wi-Fi network with no internet looks
/// "up" to the phone). Starts online so the banner never flashes at launch.
///
/// A fetch that gets through is the last word: it clears offline even if the
/// phone's own check said there was no network (that check can report "none"
/// for a moment, on a hand-off or coming back from the background, and then
/// never report again). A failure from a call that started before a later
/// call got through says nothing new and is ignored.
final connectivityProvider = NotifierProvider<ConnectivityController, Connection>(ConnectivityController.new);

class ConnectivityController extends Notifier<Connection> {
  var _networkUp = true;
  var _serverReachable = true;
  var _successes = 0;

  @override
  Connection build() {
    final source = ref.watch(connectivitySourceProvider);
    _networkUp = true;
    _serverReachable = true;
    // A change that arrives before the first check answers is newer than it.
    var changed = false;
    StreamSubscription<bool>? sub;
    try {
      sub = source.changes.listen(
        (up) {
          changed = true;
          _networkUp = up;
          if (up) _serverReachable = true; // try again; the next fetch says otherwise
          _publish();
        },
        onError: (Object _) {},
      );
    } catch (_) {
      // No connectivity plugin: assume online.
    }
    ref.onDispose(() => sub?.cancel());
    unawaited(source.isUp().then((up) {
      if (changed) return;
      _networkUp = up;
      _publish();
    }).catchError((Object _) {}));
    return Connection.online;
  }

  /// Taken before a call starts and passed back with its failure, so a failure
  /// that a later success has already answered is ignored.
  int get mark => _successes;

  /// A fetch got through (true) or could not reach the server (false). With
  /// [since] (a [mark] from when the call started), a failure counts only if
  /// nothing has got through since then.
  void reportReachable(bool reachable, {int? since}) {
    if (reachable) {
      _successes++;
      _serverReachable = true;
      _networkUp = true;
    } else {
      if (since != null && since != _successes) return;
      _serverReachable = false;
    }
    _publish();
  }

  void _publish() {
    final next = _networkUp && _serverReachable ? Connection.online : Connection.offline;
    if (next != state) state = next;
  }
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

/// Keeps data fresh across the phone's own comings and goings.
///
/// Coming back from the background (possibly after hours, with the token near
/// its end and the realtime connection long dead): renew the token once while
/// it still works, drop the old realtime connection, and make every visible
/// list fetch again over a new one. While in the foreground a once-a-minute
/// tick renews the token when it is within ten minutes of expiring. A token
/// the server refuses ends the session.
class AppLifecycle with WidgetsBindingObserver {
  AppLifecycle({
    required this.session,
    required this.reconnectRealtime,
    required this.refreshAll,
    this.tick = const Duration(minutes: 1),
  });

  final SessionKeeper session;

  /// Drops the realtime connection and all its subscriptions.
  final Future<void> Function() reconnectRealtime;

  /// Makes every live provider resubscribe and fetch.
  final void Function() refreshAll;

  final Duration tick;

  Timer? _timer;
  Future<void>? _resuming;
  var _started = false;

  /// Begins observing the app. Idempotent.
  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    _startTick();
  }

  void dispose() {
    if (!_started) return;
    _started = false;
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _timer = null;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.resumed:
        unawaited(resume());
      case AppLifecycleState.paused:
      case AppLifecycleState.hidden:
      case AppLifecycleState.detached:
        _timer?.cancel();
        _timer = null;
      case AppLifecycleState.inactive:
        break;
    }
  }

  /// Back in the foreground. Calls that overlap share one pass.
  Future<void> resume() => _resuming ??= _resume().whenComplete(() => _resuming = null);

  Future<void> _resume() async {
    _startTick();
    // While the token still works: an expired one cannot be renewed.
    final ready = await session.ensureReady(force: true);
    if (!ready) return; // signed out: the sign-in screen takes over
    await _reconnect();
    refreshAll();
  }

  /// The network came back after being down.
  Future<void> reconnected() async {
    if (!await session.ensureReady()) return;
    await _reconnect();
    refreshAll();
  }

  Future<void> _reconnect() async {
    try {
      await reconnectRealtime();
    } catch (_) {
      // Nothing to drop, or it was already gone.
    }
  }

  void _startTick() {
    if (!_started || _timer != null) return;
    _timer = Timer.periodic(tick, (_) => unawaited(session.ensureReady()));
  }
}

/// Create it once (see `LifecycleHost`) and it watches the app until the scope ends.
final appLifecycleProvider = Provider<AppLifecycle>((ref) {
  final lifecycle = AppLifecycle(
    session: ref.watch(sessionProvider),
    reconnectRealtime: () => ref.read(pbProvider).realtime.unsubscribe(),
    refreshAll: ref.read(liveRefreshProvider.notifier).refreshAll,
  );
  ref.listen(connectivityProvider, (prev, next) {
    if (prev == Connection.offline && next == Connection.online) unawaited(lifecycle.reconnected());
  });
  lifecycle.start();
  ref.onDispose(lifecycle.dispose);
  return lifecycle;
});
