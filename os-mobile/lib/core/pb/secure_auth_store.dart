import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:pocketbase/pocketbase.dart';

/// Keychain / Keystore entry holding the PocketBase session.
const pbAuthKey = 'pb_auth';

/// The few secure-storage calls the app needs, so tests can swap in a fake.
abstract interface class SecretStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class KeychainSecretStore implements SecretStore {
  const KeychainSecretStore([
    // After first unlock, this device only: background refresh works with the
    // phone locked, and the session does not move to another phone in a backup.
    this._storage = const FlutterSecureStorage(
      iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
    ),
  ]);

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// PocketBase auth store that keeps the session in the device's secure storage
/// under [pbAuthKey], stamped with the site that issued it.
///
/// The stamp matters because the iOS Keychain outlives an uninstall while the
/// chosen site (shared preferences) does not: a session is only ever restored,
/// and only ever sent, for the site it came from.
class SecureAuthStore extends AuthStore {
  SecureAuthStore._(this._secrets, this._site);

  final SecretStore _secrets;
  String _site;
  Future<void> _tail = Future.value();

  /// The site (base URL) this store is bound to: the one that issued the
  /// session it holds, or will issue the next one.
  String get site => _site;

  /// Loads the saved session for [site]. A session saved for any other site
  /// (or one that cannot be read) is discarded and its stored copy deleted.
  static Future<SecureAuthStore> open(SecretStore secrets, {required String site}) async {
    final store = SecureAuthStore._(secrets, site);
    String? raw;
    try {
      raw = await secrets.read(pbAuthKey);
    } catch (_) {
      // An unreadable keychain entry means signed out, not a crash.
    }
    if (raw == null || raw.isEmpty) return store;
    final saved = _decode(raw, site);
    if (saved == null) {
      await store._enqueue(store._wipe, false);
    } else {
      store._restore(saved.$1, saved.$2);
    }
    return store;
  }

  /// The site (base URL) stamped on the saved session, or null when there is
  /// no readable session. Reads only; nothing is restored or deleted.
  static Future<String?> savedSite(SecretStore secrets) async {
    try {
      final raw = await secrets.read(pbAuthKey);
      if (raw == null || raw.isEmpty) return null;
      final map = jsonDecode(raw);
      if (map is! Map<String, dynamic>) return null;
      final site = map['site'];
      final token = map['token'];
      if (site is! String || token is! String || token.isEmpty) return null;
      return site;
    } catch (_) {
      return null;
    }
  }

  /// Deletes the saved session (and checks it is gone) without opening it.
  /// False when it could not be removed.
  static Future<bool> discard(SecretStore secrets) => SecureAuthStore._(secrets, '')._wipe();

  static (String, RecordModel)? _decode(String raw, String site) {
    try {
      final map = jsonDecode(raw);
      if (map is! Map<String, dynamic>) return null;
      final token = map['token'];
      if (map['site'] != site || token is! String || token.isEmpty) return null;
      final model = map['model'];
      return (token, RecordModel.fromJson(model is Map<String, dynamic> ? model : <String, dynamic>{}));
    } catch (_) {
      return null;
    }
  }

  // Loads the saved session into memory without writing it back.
  void _restore(String token, RecordModel record) => super.save(token, record);

  @override
  void save(String newToken, RecordModel? newRecord) {
    super.save(newToken, newRecord);
    if (newToken.isEmpty) {
      _enqueue(_wipe, false);
      return;
    }
    // Encoded now, so the stamp is the site that is current when the session arrives.
    final data = jsonEncode({'token': newToken, 'model': newRecord, 'site': _site});
    _enqueue(() async {
      await _secrets.write(pbAuthKey, data);
      return true;
    }, false);
  }

  @override
  void clear() {
    super.clear();
    _enqueue(_wipe, false);
  }

  /// Moves the store to [site]. The signed-in state goes immediately (before
  /// this returns a future), so nothing issued by the old site can be sent to
  /// the new one. The returned future completes after the stored copy is
  /// deleted and checked; false means it could not be removed (it stays
  /// stamped with the old site, so the next [open] for another site discards
  /// it and tries again).
  Future<bool> rebind(String site) {
    _site = site;
    super.clear();
    return _enqueue(_wipe, false);
  }

  /// Completes when every queued write and delete has run.
  Future<void> get settled => _tail;

  Future<bool> _wipe() async {
    try {
      await _secrets.delete(pbAuthKey);
    } catch (_) {}
    if (await _gone()) return true;
    // The delete did not take: at least overwrite the token.
    try {
      await _secrets.write(pbAuthKey, '');
    } catch (_) {}
    return _gone();
  }

  Future<bool> _gone() async {
    try {
      final left = await _secrets.read(pbAuthKey);
      return left == null || left.isEmpty;
    } catch (_) {
      return false;
    }
  }

  // One at a time, in order. A failed keychain call must not become an
  // unhandled error: the session then just does not survive a restart.
  Future<T> _enqueue<T>(Future<T> Function() op, T onError) {
    final result = _tail.then((_) => op()).catchError((_) => onError);
    _tail = result.then((_) {});
    return result;
  }
}

/// Overridden at startup with the opened [SecureAuthStore] (see `loadCoreOverrides`).
final authStoreProvider = Provider<SecureAuthStore>(
  (ref) => throw UnimplementedError('authStoreProvider must be overridden at startup'),
);
