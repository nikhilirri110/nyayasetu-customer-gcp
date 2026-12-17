import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../pb/secure_auth_store.dart';

/// Marks a file or folder as protected on iOS (readable once the phone has
/// been unlocked after a restart) and keeps it out of backups.
abstract interface class FileProtector {
  Future<void> protect(String path);
}

/// Calls the small native handler in `AppDelegate.swift`, which sets the file
/// protection class and the backup exclusion as two separate steps. Does nothing on
/// other platforms, and never throws: a cache that cannot be protected is
/// still only a cache.
class PlatformFileProtector implements FileProtector {
  const PlatformFileProtector();

  static const channel = MethodChannel('com.councilgpt.os/file_protection');

  @override
  Future<void> protect(String path) async {
    if (!Platform.isIOS) return;
    try {
      await channel.invokeMethod<Map<Object?, Object?>>('protect', path);
    } on PlatformException {
      // Left with the default protection class.
    } on MissingPluginException {
      // No native handler (tests, or a host app without it).
    }
  }
}

/// The last answer to each live query, kept on this phone so a screen can
/// paint at once and still show something with no connection.
///
/// Rows are plain JSON maps (a record's `toJson`). The newest entries are also
/// held in memory, so a read right after a write never sees an older copy.
/// Files live under the app support folder, one per key, written through a
/// temporary file so a crash cannot leave half a list behind.
class QueryCache {
  QueryCache({
    required this._directory,
    this._protector = const PlatformFileProtector(),
    this.memoryEntries = 64,
  });

  /// Where the cache lives: `<app support>/os_cache`.
  static Future<Directory> defaultDirectory() async {
    final base = await getApplicationSupportDirectory();
    return Directory('${base.path}${Platform.pathSeparator}os_cache');
  }

  final Future<Directory> Function() _directory;
  final FileProtector _protector;
  final int memoryEntries;

  // Insertion order is age order: the oldest entry goes first when full.
  final _memory = <String, List<Map<String, dynamic>>>{};
  Future<void> _tail = Future.value();
  Future<Directory>? _dir;

  /// The saved rows for [key], or null when there are none (or the file could
  /// not be read; a damaged file is deleted).
  Future<List<Map<String, dynamic>>?> read(String key) async {
    final hot = _memory[key];
    if (hot != null) return hot;
    // After any queued write or clear, so a read never sees a stale file.
    await _tail;
    try {
      final file = await _file(key);
      if (!await file.exists()) return null;
      final doc = jsonDecode(await file.readAsString());
      if (doc is! Map || doc['key'] != key || doc['rows'] is! List) {
        await _delete(file);
        return null;
      }
      final rows = [for (final r in doc['rows'] as List) Map<String, dynamic>.from(r as Map)];
      _remember(key, rows);
      return rows;
    } catch (_) {
      try {
        await _delete(await _file(key));
      } catch (_) {}
      return null;
    }
  }

  var _epoch = 0;

  /// Changes every time the cache is cleared. A reader notes it before it
  /// starts a fetch and passes it to [write], so an answer that arrives after
  /// a clear (the session ended meanwhile) is not saved.
  int get epoch => _epoch;

  /// Saves [rows] under [key]. Resolves once the file is written; a failed
  /// write is not an error (the memory copy still serves this run). With
  /// [epoch] set, nothing is saved if the cache was cleared since it was read.
  Future<void> write(String key, List<Map<String, dynamic>> rows, {int? epoch}) {
    if (epoch != null && epoch != _epoch) return Future.value();
    _remember(key, rows);
    final data = jsonEncode({'key': key, 'rows': rows});
    return _enqueue(() async {
      final file = await _file(key);
      final tmp = File('${file.path}.tmp');
      await tmp.writeAsString(data, flush: true);
      await _protector.protect(tmp.path);
      await tmp.rename(file.path);
    });
  }

  Future<void> remove(String key) {
    _memory.remove(key);
    return _enqueue(() async => _delete(await _file(key)));
  }

  /// Forgets everything. Called whenever the session ends, so one person's
  /// matters are never left on the phone for the next sign-in.
  Future<void> clear() {
    _epoch++;
    _memory.clear();
    return _enqueue(() async {
      final dir = await _directory();
      if (await dir.exists()) await dir.delete(recursive: true);
      _dir = null;
    });
  }

  void _remember(String key, List<Map<String, dynamic>> rows) {
    _memory
      ..remove(key)
      ..[key] = rows;
    while (_memory.length > memoryEntries) {
      _memory.remove(_memory.keys.first);
    }
  }

  Future<void> _delete(File f) async {
    if (await f.exists()) await f.delete();
  }

  Future<File> _file(String key) async {
    final dir = await _openOnce();
    return File('${dir.path}${Platform.pathSeparator}${_name(key)}.json');
  }

  // A failed open is not remembered: the next call tries again.
  Future<Directory> _openOnce() => _dir ??= _open().then<Directory>((d) => d, onError: (Object e, StackTrace st) {
        _dir = null;
        Error.throwWithStackTrace(e, st);
      });

  Future<Directory> _open() async {
    final dir = await _directory();
    if (!await dir.exists()) {
      await dir.create(recursive: true);
      await _protector.protect(dir.path);
    }
    return dir;
  }

  // One disk operation at a time, in order; failures never escape.
  Future<void> _enqueue(Future<void> Function() op) {
    final done = _tail.then((_) => op()).catchError((_) {});
    _tail = done;
    return done;
  }

  /// FNV-1a over the key, as 16 hex digits. The key itself is stored inside
  /// the file and checked on read, so a collision reads as a miss.
  static String _name(String key) {
    var h = 0xcbf29ce484222325;
    for (final unit in utf8.encode(key)) {
      h = (h ^ unit) * 0x100000001b3;
    }
    String half(int v) => (v & 0xffffffff).toRadixString(16).padLeft(8, '0');
    return '${half(h >>> 32)}${half(h)}';
  }
}

/// Where the cache lives (overridden in tests).
final queryCacheDirectoryProvider = Provider<Future<Directory> Function()>((ref) => QueryCache.defaultDirectory);

/// The cache for this phone. Cleared the moment the session ends, so a sign
/// out (or a change of site) leaves nothing behind.
final queryCacheProvider = Provider<QueryCache>((ref) {
  final cache = QueryCache(directory: ref.watch(queryCacheDirectoryProvider));
  final store = ref.watch(authStoreProvider);
  if (store.token.isEmpty) unawaited(cache.clear());
  final sub = store.onChange.listen((e) {
    if (e.token.isEmpty) unawaited(cache.clear());
  });
  ref.onDispose(sub.cancel);
  return cache;
});
