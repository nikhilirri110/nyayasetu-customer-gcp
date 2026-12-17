import 'dart:async';
import 'dart:ui' show Locale;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../site.dart';
import 'secure_auth_store.dart';

/// Makes the HTTP client PocketBase uses (overridden in tests).
final pbInnerClientProvider = Provider<http.Client Function()>((ref) => http.Client.new);

/// Never follows a redirect, so the session token cannot be carried to another host.
class NoRedirectClient extends http.BaseClient {
  NoRedirectClient(this._inner, {this.timeout});

  final http.Client _inner;

  /// The longest a request may wait for the server to start answering. The
  /// PocketBase client sends realtime subscriptions one request at a time, so
  /// one that is never answered would leave every list without live updates;
  /// given up on, it fails and is tried again. (The realtime stream itself
  /// starts answering at once, so it is not cut off.)
  ///
  /// An answer that arrives after the request was given up on is closed at
  /// once, so its connection is let go instead of piling up.
  final Duration? timeout;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) {
    request.followRedirects = false;
    final sent = _inner.send(request);
    final limit = timeout;
    if (limit == null) return sent;
    return sent.timeout(limit, onTimeout: () {
      unawaited(sent.then(_close, onError: (Object _) {}));
      throw TimeoutException('No answer from the server within $limit', limit);
    });
  }

  /// Lets go of a response nobody will read. Cancelling (rather than draining)
  /// also frees a stream that never ends, such as a late realtime answer.
  static Future<void> _close(http.StreamedResponse late) async {
    try {
      await late.stream.listen(null, onError: (Object _) {}, cancelOnError: true).cancel();
    } catch (_) {}
  }

  @override
  void close() => _inner.close();
}

/// How long a PocketBase request may wait for the server to start answering.
final pbRequestTimeoutProvider = Provider<Duration>((ref) => const Duration(seconds: 30));

/// PocketBase for the current site, reached through the web app's `/pb` door,
/// signed in as the stored session. When the site changes (or the app shuts
/// down) the old instance stops listening and is closed, so it can never
/// reconnect or send anything again.
final pbProvider = Provider<PocketBase>((ref) {
  final site = ref.watch(siteProvider);
  final makeClient = ref.watch(pbInnerClientProvider);
  // Read here, once: realtime calls the factory later, outside this build and
  // possibly after this provider is gone, when the ref may no longer be used.
  final timeout = ref.watch(pbRequestTimeoutProvider);
  final pb = PocketBase(
    '${site.baseUrl}/pb',
    authStore: ref.watch(authStoreProvider),
    reuseHTTPClient: true,
    httpClientFactory: () => NoRedirectClient(makeClient(), timeout: timeout),
  );
  ref.onDispose(() {
    unawaited(pb.realtime.unsubscribe().catchError((_) {}));
    pb.close();
  });
  return pb;
});

/// The signed-in user's record, or null when signed out. Goes null the moment
/// the session ends (sign out, or a refresh the server refused).
final authStateProvider = NotifierProvider<AuthState, RecordModel?>(AuthState.new);

class AuthState extends Notifier<RecordModel?> {
  @override
  RecordModel? build() {
    final store = ref.watch(authStoreProvider);
    final sub = store.onChange.listen((e) => state = e.token.isEmpty ? null : e.record);
    ref.onDispose(sub.cancel);
    return store.token.isEmpty ? null : store.record;
  }
}

/// Exchanges the current token for a fresh one (`users.authRefresh`).
///
/// True: the store now holds the new token. False: the server no longer accepts
/// the session. Throws [ClientException] when the server could not be reached,
/// which must not end the session.
Future<bool> refreshPbAuth(PocketBase pb) async {
  // PocketBase cannot refresh a token that is empty, malformed or already
  // expired (its client does not even send one), so that is a finished session.
  var usable = false;
  try {
    usable = pb.authStore.isValid;
  } catch (_) {}
  if (!usable) return false;
  try {
    await pb.collection('users').authRefresh();
    return true;
  } on ClientException catch (e) {
    if (const {400, 401, 403, 404}.contains(e.statusCode)) return false;
    rethrow;
  }
}

/// shared_preferences key marking that this install has started before:
/// true once any leftover session was wiped, false while that wipe is still due.
const installMarkerKey = 'installed_v1';

/// Deleting the app must sign the person out, but the iOS Keychain outlives an
/// uninstall while preferences do not. So on a fresh install (no marker and no
/// preferences at all) the saved session is wiped before anything reads it. An
/// upgrade from a build that wrote any preference counts as an existing install
/// and keeps its session. True when this launch is a fresh install.
Future<bool> _freshInstall(SharedPreferences prefs, SecretStore secrets) async {
  final marker = prefs.getBool(installMarkerKey);
  if (marker == true) return false;
  if (marker == null && prefs.getKeys().isNotEmpty) {
    await prefs.setBool(installMarkerKey, true);
    return false;
  }
  // Marked due first, so a wipe that fails is retried on the next launch even
  // after other preferences have been written.
  await prefs.setBool(installMarkerKey, false);
  if (await SecureAuthStore.discard(secrets)) await prefs.setBool(installMarkerKey, true);
  return true;
}

/// Opens secure storage and preferences before the first frame. Pass the
/// result to `ProviderScope(overrides: ...)`.
///
/// A phone signed in by a build that never saved the site keeps its session:
/// with no site saved, the site stamped on the saved session is adopted (and
/// saved) before the store opens, instead of a detected default that would
/// discard it.
Future<List<Override>> loadCoreOverrides({
  SecretStore secrets = const KeychainSecretStore(),
  Duration? utcOffset,
  Locale? locale,
}) async {
  final prefs = await SharedPreferences.getInstance();
  final fresh = await _freshInstall(prefs, secrets);
  if (!fresh && Site.parse(prefs.getString(siteKey)) == null) {
    final stamped = Site.parse(await SecureAuthStore.savedSite(secrets));
    if (stamped != null) await rememberSite(prefs, stamped);
  }
  final site = resolveSite(prefs, utcOffset: utcOffset, locale: locale);
  final store = await SecureAuthStore.open(secrets, site: site.baseUrl);
  // The leftover could not be deleted: at least never use it (clear retries the delete).
  if (fresh && store.token.isNotEmpty) store.clear();
  return [
    sharedPreferencesProvider.overrideWithValue(prefs),
    authStoreProvider.overrideWithValue(store),
  ];
}
