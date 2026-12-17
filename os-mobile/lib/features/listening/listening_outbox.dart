import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/cache/query_cache.dart' show PlatformFileProtector;
import '../../core/lifecycle.dart' show Connection, connectivityProvider;
import '../../core/me.dart';
import 'conversation_data.dart';

// ---------------------------------------------------------------------------
// The listening outbox: every recorded piece waits here, on disk, until the
// server has it. It survives the app going to the background and being
// closed: on the next launch it sends what is left and then does what the
// lawyer chose at Stop (Send to Lisa: `POST /process`; Discard: the discard).
// ---------------------------------------------------------------------------

/// What happens once every piece of a conversation is in.
enum OutboxThen {
  /// Still recording, or the app was closed before Stop: the pieces go up and
  /// nothing more (the conversation stays `recording`; the stuck panel offers
  /// "Stop and process").
  none(''),

  /// Send to Lisa: `POST /conversations/:id/process`.
  process('process'),

  /// Discard: `POST /conversations/:id {action: 'discard'}`.
  discard('discard');

  const OutboxThen(this.wire);

  final String wire;

  static OutboxThen fromWire(Object? raw) => values.firstWhere((v) => v.wire == raw, orElse: () => none);
}

/// One recorded piece waiting to be sent.
@immutable
class OutboxPiece {
  const OutboxPiece({required this.seq, required this.path, this.last = false, this.seconds = 0});

  factory OutboxPiece.fromJson(Map<String, dynamic> j) => OutboxPiece(
    seq: (j['seq'] as num?)?.toInt() ?? 0,
    path: j['path'] as String? ?? '',
    last: j['last'] == true,
    seconds: (j['seconds'] as num?)?.toDouble() ?? 0,
  );

  final int seq;
  final String path;
  final bool last;
  final double seconds;

  Map<String, Object?> toJson() => {'seq': seq, 'path': path, 'last': last, 'seconds': seconds};
}

/// One conversation in the outbox.
@immutable
class OutboxEntry {
  const OutboxEntry({
    required this.conversationId,
    required this.userId,
    required this.baseUrl,
    required this.created,
    this.then = OutboxThen.none,
    this.ended = false,
    this.total = 0,
    this.sent = 0,
    this.pieces = const [],
  });

  factory OutboxEntry.fromJson(Map<String, dynamic> j) => OutboxEntry(
    conversationId: j['id'] as String? ?? '',
    userId: j['user'] as String? ?? '',
    baseUrl: j['base'] as String? ?? '',
    created: DateTime.tryParse(j['created'] as String? ?? '') ?? DateTime.now(),
    then: OutboxThen.fromWire(j['then']),
    ended: j['ended'] == true,
    total: (j['total'] as num?)?.toInt() ?? 0,
    sent: (j['sent'] as num?)?.toInt() ?? 0,
    pieces: [
      for (final p in (j['pieces'] as List?) ?? const [])
        if (p is Map<String, dynamic>) OutboxPiece.fromJson(p),
    ],
  );

  final String conversationId;

  /// Whose recording it is: only they send it (another person signed in on
  /// this phone leaves it alone).
  final String userId;

  /// The server it belongs to (the site the conversation was created on).
  final String baseUrl;
  final DateTime created;
  final OutboxThen then;

  /// The recording has ended: no more pieces will come.
  final bool ended;

  /// Pieces recorded, and of those, pieces the server has.
  final int total;
  final int sent;

  /// Waiting to be sent, in recording order.
  final List<OutboxPiece> pieces;

  int get queued => pieces.length;

  /// The lawyer chose Send to Lisa and it has not all reached the server yet.
  bool get sending => then == OutboxThen.process;

  /// Something is left to do: a piece, or the final call.
  bool get busy => pieces.isNotEmpty || (ended && then != OutboxThen.none);

  OutboxEntry copyWith({OutboxThen? then, bool? ended, int? total, int? sent, List<OutboxPiece>? pieces}) => OutboxEntry(
    conversationId: conversationId,
    userId: userId,
    baseUrl: baseUrl,
    created: created,
    then: then ?? this.then,
    ended: ended ?? this.ended,
    total: total ?? this.total,
    sent: sent ?? this.sent,
    pieces: pieces ?? this.pieces,
  );

  Map<String, Object?> toJson() => {
    'id': conversationId,
    'user': userId,
    'base': baseUrl,
    'created': created.toUtc().toIso8601String(),
    'then': then.wire,
    'ended': ended,
    'total': total,
    'sent': sent,
    'pieces': [for (final p in pieces) p.toJson()],
  };
}

/// An entry this old is given up (its pieces deleted): a week of not being
/// able to reach the server means it never will.
const outboxMaxAge = Duration(days: 7);

/// The outbox as the screens see it.
@immutable
class OutboxState {
  const OutboxState({this.entries = const {}, this.failing = const {}, this.loaded = false, this.notice});

  final Map<String, OutboxEntry> entries;

  /// Conversations whose last try did not get through (it is tried again).
  final Set<String> failing;
  final bool loaded;

  /// The last thing that went wrong, in plain words.
  final String? notice;

  OutboxEntry? operator [](String id) => entries[id];

  OutboxState copyWith({Map<String, OutboxEntry>? entries, Set<String>? failing, bool? loaded, String? notice, bool clearNotice = false}) => OutboxState(
    entries: entries ?? this.entries,
    failing: failing ?? this.failing,
    loaded: loaded ?? this.loaded,
    notice: clearNotice ? null : (notice ?? this.notice),
  );
}

/// Keeps the phone sending after Stop with the app in the background. iPhone:
/// a background task (about 30 seconds of extra time, `AppDelegate.swift`);
/// Android: the recording service stays in the foreground as "sending"
/// (dataSync) until the last piece and the final call are done.
abstract interface class SendKeepAlive {
  /// [busy]: anything is being sent. [finishing]: the lawyer has stopped and
  /// the rest must go even with the app closed.
  Future<void> update({required bool busy, required bool finishing});
}

class PlatformSendKeepAlive implements SendKeepAlive {
  PlatformSendKeepAlive();

  static const iosChannel = MethodChannel('com.councilgpt.os/background_task');
  static const androidChannel = MethodChannel('com.councilgpt.os/recording');

  bool? _held;

  @override
  Future<void> update({required bool busy, required bool finishing}) async {
    // iPhone asks for time whenever something is being sent (a piece cut with
    // the screen locked, too); Android only after Stop (the microphone service
    // already keeps it alive while recording).
    final hold = Platform.isIOS ? busy : (Platform.isAndroid && finishing);
    if (hold == _held) return;
    _held = hold;
    try {
      if (Platform.isIOS) {
        await iosChannel.invokeMethod<void>(hold ? 'begin' : 'end');
      } else if (Platform.isAndroid) {
        await androidChannel.invokeMethod<void>(hold ? 'startSending' : 'stopSending');
      }
    } on PlatformException {
      // Sending still works with the app open.
    } on MissingPluginException {
      // No native handler (tests).
    }
  }
}

final sendKeepAliveProvider = Provider<SendKeepAlive>((ref) => PlatformSendKeepAlive());

/// Where the outbox keeps its pieces and its list: `<app support>/listening_outbox`
/// (not the temporary folder, which the phone and the app's own clean-up empty).
final outboxRootProvider = Provider<Future<Directory> Function()>((ref) {
  return () async {
    final base = await getApplicationSupportDirectory();
    return Directory('${base.path}${Platform.pathSeparator}listening_outbox');
  };
});

/// How long to wait before trying again after the 1st, 2nd... failure.
final outboxRetryDelaysProvider = Provider<List<Duration>>(
  (ref) => const [Duration(seconds: 2), Duration(seconds: 5), Duration(seconds: 10), Duration(seconds: 20), Duration(seconds: 30), Duration(seconds: 60)],
);

/// A failure worth trying again (no network, the server busy, signed out for
/// a moment); anything else is the server's final word.
bool isRetryable(Object e) {
  if (e is! ApiError) return e is SocketException || e is TimeoutException || e is HttpException;
  if (e.status == 408 || e.status == 429) return true;
  return switch (e.kind) {
    ApiErrorKind.network || ApiErrorKind.server || ApiErrorKind.unauthorized => true,
    _ => false,
  };
}

class ListeningOutbox extends Notifier<OutboxState> {
  Directory? _root;
  Future<void>? _loading;
  Future<void> _saving = Future.value();
  bool _draining = false;
  bool _again = false;
  int _failures = 0;
  Timer? _retry;

  @override
  OutboxState build() {
    ref.onDispose(() => _retry?.cancel());
    // A different person signing in: their own entries are sent, nobody else's.
    ref.listen(meProvider.select((u) => u?.id), (prev, next) {
      if (next != null && next != prev) kick();
    });
    _loading = _load();
    return const OutboxState();
  }

  ConversationApi get _api => ref.read(conversationApiProvider);
  OsApi get _os => ref.read(osApiProvider);

  /// Finished loading what was left from last time.
  Future<void> ready() => _loading ?? Future.value();

  Future<Directory> _rootDir() async {
    final root = _root ??= await ref.read(outboxRootProvider)();
    if (!await root.exists()) {
      await root.create(recursive: true);
      // Kept out of iCloud and device backups; readable with the phone locked.
      unawaited(const PlatformFileProtector().protect(root.path));
    }
    return root;
  }

  File _listFile(Directory root) => File('${root.path}${Platform.pathSeparator}outbox.json');

  /// The folder the recorder writes [id]'s pieces into.
  Future<Directory> folderFor(String id) async {
    final dir = Directory('${(await _rootDir()).path}${Platform.pathSeparator}${_safe(id)}');
    await dir.create(recursive: true);
    return dir;
  }

  static String _safe(String id) => id.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');

  Future<void> _load() async {
    final entries = <String, OutboxEntry>{};
    try {
      final file = _listFile(await _rootDir());
      if (await file.exists()) {
        final raw = jsonDecode(await file.readAsString());
        final now = DateTime.now();
        for (final j in (raw is List ? raw : const [])) {
          if (j is! Map<String, dynamic>) continue;
          final e = OutboxEntry.fromJson(j);
          if (e.conversationId.isEmpty) continue;
          if (now.difference(e.created) > outboxMaxAge) {
            unawaited(_deleteFolder(e.conversationId));
            continue;
          }
          // Nothing is recording across a launch: whatever was left has ended.
          entries[e.conversationId] = e.copyWith(ended: true, pieces: [for (final p in e.pieces) if (File(p.path).existsSync()) p]);
        }
      }
    } catch (_) {
      // A list that cannot be read: start empty (the pieces' folders stay until a week has passed).
    }
    if (!ref.mounted) return;
    state = state.copyWith(entries: {...entries, ...state.entries}, loaded: true);
    await _persist();
    if (entries.isNotEmpty) kick();
  }

  Future<void> _persist() {
    final snapshot = [for (final e in state.entries.values) e.toJson()];
    final next = _saving.then((_) async {
      try {
        final root = await _rootDir();
        final file = _listFile(root);
        final tmp = File('${file.path}.tmp');
        await tmp.writeAsString(jsonEncode(snapshot), flush: true);
        await tmp.rename(file.path);
      } catch (_) {
        // Kept in memory; the next change writes it again.
      }
    });
    _saving = next;
    return next;
  }

  void _put(OutboxEntry e) => state = state.copyWith(entries: {...state.entries, e.conversationId: e});

  void _remove(String id) {
    final next = {...state.entries}..remove(id);
    state = state.copyWith(entries: next, failing: {...state.failing}..remove(id));
  }

  /// A new conversation, recorded on this phone by the signed-in person.
  Future<void> open(String id) async {
    await ready();
    _put(OutboxEntry(conversationId: id, userId: ref.read(meProvider)?.id ?? '', baseUrl: _os.baseUrl, created: DateTime.now()));
    await _persist();
  }

  /// A finished piece of [id]: kept until the server has it.
  Future<void> add(String id, OutboxPiece piece) async {
    await ready();
    final e = state.entries[id];
    if (e == null) return;
    _put(e.copyWith(total: e.total + 1, pieces: [...e.pieces, piece]..sort((a, b) => a.seq.compareTo(b.seq)), ended: e.ended || piece.last));
    await _persist();
    kick();
  }

  /// The recording of [id] has ended (no more pieces). With nothing chosen
  /// yet (it stopped by itself at the longest length), it goes to Lisa.
  Future<void> markEnded(String id) async {
    await ready();
    final e = state.entries[id];
    if (e == null) return;
    _put(e.copyWith(ended: true, then: e.then == OutboxThen.none ? OutboxThen.process : e.then));
    await _persist();
    kick();
  }

  /// What to do with [id] once everything is in (the lawyer's choice at Stop).
  Future<void> finish(String id, OutboxThen then) async {
    await ready();
    final e = state.entries[id];
    if (e == null) return;
    _put(e.copyWith(then: then));
    await _persist();
    kick();
  }

  /// The pieces of [id] are no longer wanted here (signed out mid-recording):
  /// what was recorded still goes up, nothing more is asked of Lisa.
  Future<void> abandon(String id) async {
    await ready();
    final e = state.entries[id];
    if (e == null) return;
    _put(e.copyWith(ended: true));
    await _persist();
    kick();
  }

  void dismissNotice() => state = state.copyWith(clearNotice: true);

  /// Tries again now (the network is back, the app came forward, Send again).
  void kick() {
    _retry?.cancel();
    _retry = null;
    unawaited(_drain());
  }

  bool _mine(OutboxEntry e) {
    final me = ref.read(meProvider)?.id;
    return me != null && me.isNotEmpty && e.userId == me && e.baseUrl == _os.baseUrl;
  }

  Future<void> _drain() async {
    if (_draining) {
      _again = true;
      return;
    }
    _draining = true;
    try {
      await ready();
      var failed = false;
      do {
        _again = false;
        await _keepAlive();
        for (final id in state.entries.keys.toList()) {
          if (!ref.mounted) return;
          final e = state.entries[id];
          if (e == null || !_mine(e)) continue;
          if (!await _work(id)) failed = true;
        }
      } while (_again && ref.mounted);
      if (!ref.mounted) return;
      if (failed) {
        final delays = ref.read(outboxRetryDelaysProvider);
        final wait = delays[_failures.clamp(0, delays.length - 1)];
        _failures++;
        _retry?.cancel();
        _retry = Timer(wait, kick);
      } else {
        _failures = 0;
      }
    } finally {
      _draining = false;
      if (ref.mounted) await _keepAlive();
    }
  }

  Future<void> _keepAlive() async {
    final mine = [for (final e in state.entries.values) if (_mine(e) && e.busy) e];
    try {
      await ref.read(sendKeepAliveProvider).update(busy: mine.isNotEmpty, finishing: mine.any((e) => e.then != OutboxThen.none));
    } catch (_) {}
  }

  /// Sends what [id] has waiting, then the final call. False when something
  /// did not get through and is worth trying again.
  Future<bool> _work(String id) async {
    while (ref.mounted) {
      final e = state.entries[id];
      if (e == null) return true;
      if (e.pieces.isNotEmpty) {
        final piece = e.pieces.first;
        try {
          await _api.addAudio(id, seq: piece.seq, path: piece.path, last: piece.last);
        } catch (err) {
          if (err is ApiError && err.kind == ApiErrorKind.validation && !File(piece.path).existsSync()) {
            // The file is gone (cleared by the phone): nothing to send.
          } else if (isRetryable(err)) {
            if (!ref.mounted) return false;
            state = state.copyWith(failing: {...state.failing, id}, notice: err is ApiError ? err.message : 'Part of the conversation did not reach Lisa.');
            return false;
          } else if (ref.mounted) {
            state = state.copyWith(notice: err is ApiError ? err.message : 'Part of the conversation did not reach Lisa.');
          }
        }
        if (!ref.mounted) return true;
        await _deleteFile(piece.path);
        final now = state.entries[id];
        if (now == null) return true;
        _put(now.copyWith(sent: now.sent + 1, pieces: [for (final p in now.pieces) if (p.seq != piece.seq) p]));
        state = state.copyWith(failing: {...state.failing}..remove(id));
        await _persist();
        continue;
      }
      if (!e.ended) return true;
      try {
        switch (e.then) {
          case OutboxThen.process:
            await _api.process(id);
          case OutboxThen.discard:
            await _api.discard(id);
          case OutboxThen.none:
            break;
        }
      } catch (err) {
        if (isRetryable(err)) {
          if (!ref.mounted) return false;
          state = state.copyWith(failing: {...state.failing, id}, notice: err is ApiError ? err.message : 'Lisa could not start reading the conversation.');
          return false;
        }
        // Already processing, already discarded, or gone: nothing more to do here.
      }
      if (!ref.mounted) return true;
      _remove(id);
      await _persist();
      await _deleteFolder(id);
      return true;
    }
    return true;
  }

  Future<void> _deleteFile(String path) async {
    try {
      final f = File(path);
      if (await f.exists()) await f.delete();
    } catch (_) {}
  }

  Future<void> _deleteFolder(String id) async {
    try {
      final dir = Directory('${(await _rootDir()).path}${Platform.pathSeparator}${_safe(id)}');
      if (await dir.exists()) await dir.delete(recursive: true);
    } catch (_) {}
  }
}

final listeningOutboxProvider = NotifierProvider<ListeningOutbox, OutboxState>(ListeningOutbox.new);

/// [id]'s outbox entry, or null when nothing of it is waiting on this phone.
final outboxEntryProvider = Provider.autoDispose.family<OutboxEntry?, String>((ref, id) => ref.watch(listeningOutboxProvider.select((s) => s.entries[id])));

/// Starts the outbox with the app, so what was left last time is sent (and,
/// when the lawyer had chosen Send, Lisa is asked to read it), and tries again
/// the moment the app comes forward or the network is back. Watched once, high up.
final outboxResumeProvider = Provider<void>((ref) {
  final outbox = ref.watch(listeningOutboxProvider.notifier);
  ref.listen(connectivityProvider, (prev, next) {
    if (prev == Connection.offline && next == Connection.online) outbox.kick();
  });
  final listener = AppLifecycleListener(onResume: outbox.kick);
  ref.onDispose(listener.dispose);
});
