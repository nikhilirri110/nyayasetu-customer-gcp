import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../api/api_client.dart' show httpClientProvider;
import '../pb/pb_client.dart';
import '../pb/secure_auth_store.dart';
import '../site.dart';

/// Secure-storage entry for the `devices` rows that signing out could not
/// delete: a JSON list, oldest first. (Older builds stored one object here.)
const pendingDeviceDeleteKey = 'pending_device_delete';

/// At most this many waiting deletes are kept; a new one drops the oldest.
const maxPendingDeviceDeletes = 10;

/// The device's secure storage (Keychain / Keystore). Replaced in tests.
final secretStoreProvider = Provider<SecretStore>((ref) => const KeychainSecretStore());

/// A `devices` row still to delete: its id, the site it lives on, and the
/// session that owned it (still accepted by the server until it expires).
class PendingDeviceDelete {
  const PendingDeviceDelete({required this.id, required this.site, required this.token});

  final String id;
  final String site;
  final String token;

  /// Every waiting entry: a list, or the single object an older build stored.
  static List<PendingDeviceDelete> parseAll(String? raw) {
    if (raw == null || raw.isEmpty) return const [];
    try {
      final v = jsonDecode(raw);
      final items = v is List ? v : [v];
      return [for (final m in items) ?_fromJson(m)];
    } catch (_) {
      return const [];
    }
  }

  static PendingDeviceDelete? _fromJson(Object? m) {
    if (m is! Map || m['id'] is! String || m['site'] is! String) return null;
    return PendingDeviceDelete(id: m['id'] as String, site: m['site'] as String, token: '${m['token'] ?? ''}');
  }

  static String encodeAll(List<PendingDeviceDelete> list) => jsonEncode([for (final p in list) p._json]);

  Map<String, String> get _json => {'id': id, 'site': site, 'token': token};

  /// One entry on its own, the format an older build stored.
  String encode() => jsonEncode(_json);

  bool _same(PendingDeviceDelete o) => o.id == id && o.site == site;
}

/// Makes sure a signed-out phone stops getting notices.
///
/// When signing out could not delete this phone's `devices` row (offline, the
/// server down), the row is remembered in secure storage and deleted later: on
/// the next launch (with the session that owned it, if the server still takes
/// it) and on the next sign-in to that site. Every such row is kept (up to
/// [maxPendingDeviceDeletes]), so a second sign-out before the first delete
/// lands does not forget the first person's row; each is retried and removed
/// on its own. Push registration (Task M23) must `await retry()` before it
/// registers anything new.
class DeviceCleanup {
  DeviceCleanup(this._ref);

  final Ref _ref;
  Future<void>? _running;

  /// Read-modify-writes of the stored list run one after another.
  Future<void> _writes = Future.value();

  SecretStore get _secrets => _ref.read(secretStoreProvider);

  /// Remembers [id] for a later delete (replacing any entry for the same row).
  Future<void> remember({required String id, required String site, required String token}) {
    final p = PendingDeviceDelete(id: id, site: site, token: token);
    return _update((list) {
      list.removeWhere(p._same);
      list.add(p);
      if (list.length > maxPendingDeviceDeletes) list.removeRange(0, list.length - maxPendingDeviceDeletes);
    });
  }

  /// The first delete still waiting, if any.
  Future<PendingDeviceDelete?> pending() async {
    final all = await pendingAll();
    return all.isEmpty ? null : all.first;
  }

  /// Every delete still waiting, oldest first.
  Future<List<PendingDeviceDelete>> pendingAll() async {
    try {
      return PendingDeviceDelete.parseAll(await _secrets.read(pendingDeviceDeleteKey));
    } catch (_) {
      return const [];
    }
  }

  /// Tries every waiting delete once. Callers that arrive while it runs share it.
  Future<void> retry() => _running ??= _retry().whenComplete(() => _running = null);

  Future<void> _retry() async {
    final unreachable = <String>{};
    for (final p in await pendingAll()) {
      // One timeout per site and run is enough to know it is down.
      if (unreachable.contains(p.site)) continue;
      if (!await _retryOne(p)) unreachable.add(p.site);
    }
  }

  /// Settles [p] if it can. False when the server could not be reached.
  Future<bool> _retryOne(PendingDeviceDelete p) async {
    final store = _ref.read(authStoreProvider);
    final here = _ref.read(siteProvider).baseUrl;
    final current = store.site == here && here == p.site && store.token.isNotEmpty ? store.token : '';
    // The owning session first; then, signed in again on that site, the new one.
    final tokens = <String>{if (p.token.isNotEmpty) p.token, if (current.isNotEmpty) current};
    for (final token in tokens) {
      final status = await _delete(p, token);
      if (status == null) return false; // Could not reach the server: try again later.
      if ((status >= 200 && status < 300) || status == 404) {
        await _forget(p);
        return true;
      }
      // The owning session's token was refused (expired or revoked): it is
      // never good again, so it is not kept on the phone; the row waits for a sign-in.
      if (status == 401 && token == p.token) await _dropToken(p);
      // 401 or 403 with this token: try the next one, if any.
    }
    // Refused by every session there is. Signed in on that site, that is final
    // (the row is someone else's or gone); signed out, wait for a sign-in.
    if (current.isNotEmpty) await _forget(p);
    return true;
  }

  Future<int?> _delete(PendingDeviceDelete p, String token) async {
    try {
      final req = http.Request('DELETE', Uri.parse('${p.site}/api/os/devices/${Uri.encodeComponent(p.id)}'))
        ..followRedirects = false
        ..headers['Authorization'] = 'Bearer $token'
        ..headers['Accept'] = 'application/json';
      final res = await _ref.read(httpClientProvider).send(req).timeout(const Duration(seconds: 10));
      await res.stream.drain<void>();
      return res.statusCode >= 500 ? null : res.statusCode;
    } catch (_) {
      return null;
    }
  }

  Future<void> _forget(PendingDeviceDelete p) => _update((list) => list.removeWhere(p._same));

  Future<void> _dropToken(PendingDeviceDelete p) => _update((list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i]._same(p)) list[i] = PendingDeviceDelete(id: p.id, site: p.site, token: '');
    }
  });

  /// Applies [change] to the stored list, re-read at that moment, so a delete
  /// remembered while a retry runs is never lost.
  Future<void> _update(void Function(List<PendingDeviceDelete> list) change) {
    final next = _writes.then((_) async {
      try {
        final list = [...await pendingAll()];
        change(list);
        if (list.isEmpty) {
          await _secrets.delete(pendingDeviceDeleteKey);
        } else {
          await _secrets.write(pendingDeviceDeleteKey, PendingDeviceDelete.encodeAll(list));
        }
      } catch (_) {
        // Secure storage refused: nothing more the phone can do.
      }
    });
    _writes = next;
    return next;
  }
}

/// Created at launch (LifecycleHost), which tries any waiting delete; tries
/// again whenever someone signs in.
final deviceCleanupProvider = Provider<DeviceCleanup>((ref) {
  final cleanup = DeviceCleanup(ref);
  ref.listen(authStateProvider.select((u) => u?.id), (prev, next) {
    if (next != null && next != prev) unawaited(cleanup.retry());
  });
  unawaited(Future.microtask(cleanup.retry));
  return cleanup;
});
