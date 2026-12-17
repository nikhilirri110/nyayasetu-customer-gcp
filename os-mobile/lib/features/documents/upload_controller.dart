import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/file_rules.dart';
import '../../core/files/temp_files.dart' show deleteScratchCopy, scratchRootsProvider;

enum UploadStatus { waiting, sending, done, failed }

/// One file on its way to a matter: what the progress rows show.
@immutable
class UploadItem {
  const UploadItem({
    required this.id,
    required this.matterId,
    required this.file,
    required this.folder,
    required this.origin,
    this.size = 0,
    this.status = UploadStatus.waiting,
    this.progress = 0,
    this.error,
    this.sourceId,
    this.retryable = true,
  });

  final int id;
  final String matterId;
  final UploadFile file;
  final String folder;
  final String origin;
  final int size;
  final UploadStatus status;

  /// 0 to 1 of this file's bytes sent.
  final double progress;

  /// Why it did not go, in words a lawyer can read.
  final String? error;

  /// The document it became, once it is in.
  final String? sourceId;

  /// False when the file itself is the problem (wrong type, empty, too big): sending it again changes nothing.
  final bool retryable;

  String get name => file.name;

  UploadItem copyWith({UploadStatus? status, double? progress, String? error, String? sourceId, int? size, bool? retryable}) => UploadItem(
    id: id,
    matterId: matterId,
    file: file,
    folder: folder,
    origin: origin,
    size: size ?? this.size,
    status: status ?? this.status,
    progress: progress ?? this.progress,
    error: error ?? (status == null ? this.error : null),
    sourceId: sourceId ?? this.sourceId,
    retryable: retryable ?? this.retryable,
  );
}

/// A file turned down before anything was sent.
class UploadRejected implements Exception {
  const UploadRejected(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Files in one request: enough to save round trips on a slow link, few enough
/// that one refusal does not sink a whole stack.
const uploadBatchFiles = 5;
const uploadBatchBytes = 30 * 1024 * 1024;

/// Sends documents to a matter and keeps what the progress rows show. Every
/// file is checked against the file rules first, so a wrong type, an empty file
/// or one over 50 MB is turned down with its reason before the network, and the
/// other files carry on.
class UploadController extends Notifier<List<UploadItem>> {
  var _next = 0;

  @override
  List<UploadItem> build() => const [];

  OsApi get _api => ref.read(osApiProvider);

  /// Adds [files] to the matter record and returns the ids of the documents
  /// created (in the order the files went in; files that failed have none).
  Future<List<String>> upload(String matterId, List<UploadFile> files, {String folder = 'uploads', String origin = 'upload'}) async => [
    for (final i in await uploadEach(matterId, files, folder: folder, origin: origin))
      if (i.sourceId != null) i.sourceId!,
  ];

  /// Same as [upload], but gives back each file's row as it ended, in the order
  /// [files] were given, so the caller can tell which file became which document
  /// (and why one did not go).
  Future<List<UploadItem>> uploadEach(String matterId, List<UploadFile> files, {String folder = 'uploads', String origin = 'upload'}) async {
    if (files.isEmpty) return const [];
    // A new batch clears what the last one left on screen for this matter,
    // and the phone's copies of the files that did not go (a question's files
    // stay: the question being written still holds them, to send again).
    final dropped = [
      for (final i in state)
        if (i.matterId == matterId && i.status == UploadStatus.failed && i.origin != chatUploadOrigin) i.file,
    ];
    state = _withoutEnded(matterId);
    for (final f in dropped) {
      await _forget(f);
    }
    final added = <UploadItem>[];
    for (final f in files) {
      final id = _next++;
      final size = await _sizeOf(f);
      final reason = size == null ? '${f.name} could not be read. It may have been moved or deleted.' : FileRule.check(f.name, size);
      added.add(
        UploadItem(
          id: id,
          matterId: matterId,
          file: f,
          folder: folder,
          origin: origin,
          size: size ?? 0,
          status: reason == null ? UploadStatus.waiting : UploadStatus.failed,
          error: reason,
          retryable: reason == null || size == null,
        ),
      );
    }
    state = [...state, ...added];

    // Each row as its batch left it; a row dismissed meanwhile keeps its last known state.
    final ended = {for (final i in added) i.id: i};
    var batch = <UploadItem>[];
    var bytes = 0;
    Future<void> flush() async {
      if (batch.isEmpty) return;
      await _sendBatch(batch);
      for (final i in batch) {
        ended[i.id] = _find(i.id) ?? ended[i.id]!;
      }
      batch = [];
      bytes = 0;
    }

    for (final item in added.where((i) => i.status == UploadStatus.waiting)) {
      if (batch.isNotEmpty && (batch.length >= uploadBatchFiles || bytes + item.size > uploadBatchBytes)) await flush();
      batch.add(item);
      bytes += item.size;
    }
    await flush();
    return [for (final i in added) ended[i.id]!];
  }

  /// Tries a failed file again.
  Future<String?> retry(int id) async {
    final item = _find(id);
    if (item == null || item.status != UploadStatus.failed) return null;
    final size = await _sizeOf(item.file);
    final reason = size == null ? '${item.name} could not be read. It may have been moved or deleted.' : FileRule.check(item.name, size);
    if (reason != null) {
      _set(id, (i) => i.copyWith(status: UploadStatus.failed, error: reason, retryable: size == null));
      return null;
    }
    _set(id, (i) => i.copyWith(status: UploadStatus.waiting, progress: 0, size: size));
    final created = await _sendBatch([_find(id)!]);
    return created.firstOrNull;
  }

  /// Saves an edited copy of a Word document as its next version. Throws
  /// [UploadRejected] before sending anything when the file is not a `.docx`,
  /// is empty or is over 50 MB; an `ApiError` when the server refuses (a newer
  /// version already exists, no access) or cannot be reached.
  Future<String> uploadVersion(String matterId, String sourceId, UploadFile file) async {
    try {
      return await _uploadVersion(matterId, sourceId, file);
    } finally {
      // Sent or turned down, nothing offers to try this file again: its copy goes.
      await _forget(file);
    }
  }

  Future<String> _uploadVersion(String matterId, String sourceId, UploadFile file) async {
    if (!file.name.toLowerCase().endsWith('.docx')) {
      throw UploadRejected('Edited versions are saved as Word (.docx). ${file.name} is not a Word file.');
    }
    final size = await _sizeOf(file);
    if (size == null) throw UploadRejected('${file.name} could not be read. It may have been moved or deleted.');
    final reason = FileRule.check(file.name, size);
    if (reason != null) throw UploadRejected(reason);

    final id = _next++;
    final item = UploadItem(id: id, matterId: matterId, file: file, folder: '', origin: 'edited', size: size, status: UploadStatus.sending);
    state = [...state, item];
    try {
      final res = await _api.upload<Map<String, dynamic>>(
        '/matters/${Uri.encodeComponent(matterId)}/sources/${Uri.encodeComponent(sourceId)}/versions',
        files: [UploadFile(name: file.name, path: file.path, bytes: file.bytes, field: 'file')],
        onProgress: (sent, total) => _progress(id, sent, total),
      );
      final created = res['id'];
      if (created is! String || created.isEmpty) throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
      return created;
    } finally {
      // The result is the caller's to show; nothing is left behind in the list.
      state = _without(id);
    }
  }

  /// Takes a row off the list, and the copy of the file the phone made for it if it did not go.
  Future<void> dismiss(int id) async {
    final item = _find(id);
    if (item == null) return;
    state = _without(id);
    if (item.status == UploadStatus.failed) await _forget(item.file);
  }

  /// Clears the finished and failed rows for [matterId], and the copies of the files that did not go.
  Future<void> dismissFinished(String matterId) async {
    final failed = [
      for (final i in state)
        if (i.matterId == matterId && i.status == UploadStatus.failed) i.file,
    ];
    state = _withoutEnded(matterId);
    for (final f in failed) {
      await _forget(f);
    }
  }

  // ---- internals ----

  UploadItem? _find(int id) {
    for (final i in state) {
      if (i.id == id) return i;
    }
    return null;
  }

  List<UploadItem> _without(int id) => [
    for (final i in state)
      if (i.id != id) i,
  ];

  /// The list without the rows for [matterId] that are over, whether they went or not.
  List<UploadItem> _withoutEnded(String matterId) => [
    for (final i in state)
      if (!(i.matterId == matterId && (i.status == UploadStatus.done || i.status == UploadStatus.failed))) i,
  ];

  void _set(int id, UploadItem Function(UploadItem) change) {
    state = [
      for (final i in state)
        if (i.id == id) change(i) else i,
    ];
  }

  Future<int?> _sizeOf(UploadFile f) async {
    if (f.bytes != null) return f.bytes!.length;
    try {
      return await File(f.path!).length();
    } on FileSystemException {
      return null;
    }
  }

  /// Sends one request holding [items]. If the server refuses a stack of
  /// several (a rule it applies that the phone did not), each file is sent on
  /// its own so the acceptable ones still go. Returns the ids created.
  Future<List<String>> _sendBatch(List<UploadItem> items) async {
    final matterId = items.first.matterId;
    for (final i in items) {
      _set(i.id, (x) => x.copyWith(status: UploadStatus.sending, progress: 0));
    }
    // Where each file's bytes start in the request body, to turn bytes sent into per-file progress.
    final starts = <int>[];
    var sum = 0;
    for (final i in items) {
      starts.add(sum);
      sum += i.size;
    }
    try {
      final res = await _api.upload<Map<String, dynamic>>(
        '/matters/${Uri.encodeComponent(matterId)}/sources',
        files: [for (final i in items) i.file],
        fields: {'folder': items.first.folder, 'origin': items.first.origin},
        onProgress: (sent, total) {
          if (sum == 0 || total == 0) return;
          // The body is a little bigger than the files: scale to what the files add up to.
          final done = (sent / total * sum).clamp(0, sum);
          for (var k = 0; k < items.length; k++) {
            final p = items[k].size == 0 ? 1.0 : ((done - starts[k]) / items[k].size).clamp(0.0, 1.0);
            _progressOf(items[k].id, p);
          }
        },
      );
      final ids = <String>[
        if (res['created'] is List)
          for (final c in res['created'] as List)
            if (c is String) c,
      ];
      for (var k = 0; k < items.length; k++) {
        _set(items[k].id, (x) => x.copyWith(status: UploadStatus.done, progress: 1, sourceId: k < ids.length ? ids[k] : null));
        await _forget(items[k].file);
      }
      return ids;
    } on ApiError catch (e) {
      final refused = e.kind == ApiErrorKind.validation || e.kind == ApiErrorKind.conflict;
      if (items.length > 1 && refused) {
        final created = <String>[];
        for (final i in items) {
          created.addAll(await _sendBatch([i]));
        }
        return created;
      }
      for (final i in items) {
        _set(i.id, (x) => x.copyWith(status: UploadStatus.failed, error: e.message));
      }
      return const [];
    }
  }

  void _progress(int id, int sent, int total) {
    if (total <= 0) return;
    _progressOf(id, (sent / total).clamp(0.0, 1.0));
  }

  /// Progress moves in 1% steps so a long upload does not rebuild the screen thousands of times.
  void _progressOf(int id, double p) {
    final item = _find(id);
    if (item == null || (p - item.progress).abs() < 0.01 && p < 1) return;
    _set(id, (x) => x.copyWith(progress: p));
  }

  /// A scan, photo or file the phone copied into its temporary folder for this
  /// upload alone: once it is in (or the row is dismissed) the copy goes, so a
  /// privileged document does not linger there.
  Future<void> _forget(UploadFile f) async {
    final path = f.path;
    if (path == null) return;
    try {
      await deleteScratchCopy(path, await ref.read(scratchRootsProvider)());
    } catch (_) {
      // No temporary folder to look in: the purge on start and sign-out gets it.
    }
  }
}

final uploadControllerProvider = NotifierProvider<UploadController, List<UploadItem>>(UploadController.new);

/// Files attached to a question for Lisa go in with this origin; the composer shows their progress.
const chatUploadOrigin = 'chat';

/// The upload rows for one matter's Documents tab. Files attached to a question
/// for Lisa are shown in her composer instead.
final matterUploadsProvider = Provider.autoDispose.family<List<UploadItem>, String>(
  (ref, matterId) => [
    for (final i in ref.watch(uploadControllerProvider))
      if (i.matterId == matterId && i.origin != chatUploadOrigin) i,
  ],
);
