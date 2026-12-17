import 'dart:async';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../pb/secure_auth_store.dart';

/// Every download (`OsApi.download`) lands in its own `os_download_*` folder of
/// the temporary directory. The phone clears that folder only when it likes, so
/// a document opened an hour ago would still be sitting there.
const downloadFolderPrefix = 'os_download_';

/// How long a downloaded file may stay after the app starts again.
const downloadMaxAge = Duration(hours: 1);

/// Where the phone's pickers leave the copies of files a person chose
/// (file_picker, image_picker), which are as privileged as a downloaded
/// document: on iPhone `<tmp>/<uuid>/<name>` and `<tmp>/image_picker_<id>.<ext>`,
/// on Android `<cache>/file_picker/<time>/<name>` and `<cache>/<uuid>/<name>`.
final _uuid = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', caseSensitive: false);

bool _isPickerCopy(String name, {required bool isDirectory}) =>
    isDirectory ? (name == 'file_picker' || _uuid.hasMatch(name)) : name.startsWith('image_picker_');

/// Deletes what the app leaves in [temp]: the `os_download_*` folders and the
/// pickers' copies of chosen files. All of them, or only those last changed
/// more than [olderThan] before [now]. Never throws: one that cannot be removed
/// is left for next time.
Future<void> purgeDownloads(Directory temp, {Duration? olderThan, DateTime? now}) async {
  final cutoff = olderThan == null ? null : (now ?? DateTime.now()).subtract(olderThan);
  try {
    await for (final entry in temp.list(followLinks: false)) {
      final isDirectory = entry is Directory;
      if (!isDirectory && entry is! File) continue;
      final name = entry.uri.pathSegments.where((s) => s.isNotEmpty).lastOrNull ?? '';
      final ours = isDirectory
          ? (name.startsWith(downloadFolderPrefix) || _isPickerCopy(name, isDirectory: true))
          : _isPickerCopy(name, isDirectory: false);
      if (!ours) continue;
      try {
        if (cutoff != null && !(await entry.stat()).modified.isBefore(cutoff)) continue;
        await entry.delete(recursive: true);
      } catch (_) {
        // In use or already gone.
      }
    }
  } catch (_) {
    // No temporary folder to look in.
  }
}

/// Where downloads go (overridden in tests).
final tempDirectoryProvider = Provider<Future<Directory> Function()>((ref) => getTemporaryDirectory);

/// Every folder the app and its pickers write temporary copies into: the
/// downloads folder and the process's own temporary folder (on iPhone these are
/// different places). Overridden in tests so they never touch the real ones.
final scratchRootsProvider = Provider<Future<List<Directory>> Function()>((ref) {
  final downloads = ref.watch(tempDirectoryProvider);
  return () async {
    final first = await downloads();
    final roots = <Directory>[first];
    if (Directory.systemTemp.path != first.path) roots.add(Directory.systemTemp);
    return roots;
  };
});

/// Deletes the file at [path], a copy the app made of something the person
/// chose, when it sits inside one of [roots], and the folder it was in if that
/// is now empty. A file anywhere else (never ours to delete) is left alone.
/// Never throws.
Future<void> deleteScratchCopy(String path, List<Directory> roots) async {
  // Symbolic links resolved on both sides (`/var` is `/private/var` on a Mac).
  String canon(String p) {
    try {
      return Directory(p).resolveSymbolicLinksSync();
    } catch (_) {
      return Directory(p).absolute.path.replaceAll(RegExp(r'/+$'), '');
    }
  }

  try {
    final file = File(path);
    final parent = canon(file.parent.path);
    final canonRoots = [for (final r in roots) canon(r.path)];
    final atRoot = canonRoots.contains(parent);
    final inside = atRoot || canonRoots.any((r) => parent.startsWith('$r/'));
    if (!inside) return;
    if (await file.exists()) await file.delete();
    final dir = Directory(parent);
    if (!atRoot && await dir.exists() && await dir.list().isEmpty) await dir.delete();
  } catch (_) {
    // Already gone, or in use; the purge on start and sign-out gets it.
  }
}

/// Keeps downloaded documents from piling up: on start, those older than an
/// hour go; the moment the session ends, all of them. Watch it once, high up.
final downloadCleanupProvider = Provider<void>((ref) {
  final roots = ref.watch(scratchRootsProvider);
  final store = ref.watch(authStoreProvider);
  Future<void> purge({Duration? olderThan}) async {
    final List<Directory> found;
    try {
      found = await roots();
    } catch (_) {
      return; // No temporary folders to look in now; the next purge tries again.
    }
    for (final root in found) {
      await purgeDownloads(root, olderThan: olderThan);
    }
  }

  unawaited(purge(olderThan: downloadMaxAge));
  final sub = store.onChange.listen((e) {
    if (e.token.isEmpty) unawaited(purge());
  });
  ref.onDispose(sub.cancel);
});
