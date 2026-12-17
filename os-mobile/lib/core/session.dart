import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pocketbase/pocketbase.dart';

import 'pb/pb_client.dart';
import 'pb/secure_auth_store.dart';
import 'site.dart';

/// How close to expiry a session may get before it is renewed ahead of time.
const refreshLeeway = Duration(minutes: 10);

/// When [token] stops being accepted: the `exp` claim of the JWT. Null when
/// the token is empty or is not a well-formed JWT.
DateTime? tokenExpiry(String token) {
  final parts = token.split('.');
  if (parts.length != 3) return null;
  try {
    final claims = jsonDecode(utf8.decode(base64Decode(base64.normalize(parts[1]))));
    if (claims is! Map) return null;
    final exp = claims['exp'];
    final seconds = exp is num ? exp.toInt() : int.tryParse('$exp');
    if (seconds == null) return null;
    return DateTime.fromMillisecondsSinceEpoch(seconds * 1000);
  } catch (_) {
    return null;
  }
}

/// Keeps the signed-in session alive and honest.
///
/// PocketBase can only renew a token that is still valid: once it has expired
/// the server refuses it, and a read made with it quietly answers as if nobody
/// were signed in (an empty list, not a 401). So the token is renewed while it
/// still works, and a session that has already died is ended rather than shown
/// as empty data.
class SessionKeeper {
  SessionKeeper({
    required this.store,
    required this.refresh,
    required this.isMine,
    this._now = DateTime.now,
  });

  final AuthStore store;

  /// Exchanges the token for a new one (see `refreshPbAuth`). True: renewed.
  /// False: the server refused. Throws when it could not be reached.
  final Future<bool> Function() refresh;

  /// False while the store holds a session from some other site.
  final bool Function() isMine;

  final DateTime Function() _now;
  Future<bool>? _refreshing;

  /// Signed in, on this site, with a token that has not expired.
  bool get isUsable {
    if (!isMine() || store.token.isEmpty) return false;
    final exp = tokenExpiry(store.token);
    return exp != null && exp.isAfter(_now());
  }

  /// Time left on the token; null when there is no usable one.
  Duration? get remaining {
    final exp = tokenExpiry(store.token);
    return exp?.difference(_now());
  }

  /// Ends the session on this phone.
  void signOut() => store.clear();

  /// Makes sure reads made now are made as a signed-in user.
  ///
  /// True: the session is good (renewed first when it was within
  /// [refreshLeeway] of expiring, or when [force] is set). False: there is no
  /// session; one that had expired or was refused has been signed out.
  /// A renewal that fails only because the server could not be reached keeps
  /// the session: the token is still valid.
  Future<bool> ensureReady({bool force = false}) async {
    if (!isMine() || store.token.isEmpty) return false;
    if (!isUsable) {
      signOut();
      return false;
    }
    if (!force && remaining! > refreshLeeway) return true;
    return renew();
  }

  /// One renewal at a time: callers that arrive meanwhile share its result.
  Future<bool> renew() => _refreshing ??= _renew().whenComplete(() => _refreshing = null);

  Future<bool> _renew() async {
    try {
      if (await refresh()) return true;
    } catch (_) {
      // Could not reach the server: the current token is still good.
      return isUsable;
    }
    signOut();
    return false;
  }
}

final sessionProvider = Provider<SessionKeeper>((ref) {
  final store = ref.watch(authStoreProvider);
  final site = ref.watch(siteProvider);
  final pb = ref.watch(pbProvider);
  return SessionKeeper(
    store: store,
    refresh: () => refreshPbAuth(pb),
    isMine: () => store.site == site.baseUrl,
  );
});
