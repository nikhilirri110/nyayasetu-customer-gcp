import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/file_rules.dart';
import '../../core/files/temp_files.dart' show deleteScratchCopy, downloadFolderPrefix, scratchRootsProvider, tempDirectoryProvider;
import '../../core/format.dart' show clockTime;
import '../../core/mic.dart';
import '../../core/pb/pb_client.dart' show pbProvider;
import 'draft.dart';
import 'intake_fields.dart';
import 'lead_prefill.dart';
import 'live_recorder.dart';
import 'new_matter_controller.dart';

enum IntakeKind { recording, audio, document }

enum IntakeStatus { live, transcribing, reading, ready, failed }

/// One thing Lisa reads for intake: a call recorded here, an uploaded
/// recording, or a document.
@immutable
class IntakeItem {
  const IntakeItem({
    required this.id,
    required this.kind,
    required this.name,
    this.text = '',
    this.status = IntakeStatus.ready,
    this.error,
    this.seconds,
    this.chunks = const {},
    this.pending = 0,
    this.missed = const [],
    this.file,
    this.docKey,
  });

  final String id;
  final IntakeKind kind;
  final String name;

  /// The transcript or the document's text.
  final String text;
  final IntakeStatus status;
  final String? error;

  /// Length of a recording.
  final double? seconds;

  /// A live recording's transcript, piece by piece.
  final Map<int, String> chunks;

  /// Pieces sent and not yet answered.
  final int pending;

  /// Pieces that could not be transcribed, kept to try again.
  final List<RecordedChunk> missed;

  /// The file picked (an uploaded recording or a document).
  final UploadFile? file;

  /// The document's key in the draft, for a document.
  final String? docKey;

  bool get spoken => kind == IntakeKind.recording || kind == IntakeKind.audio;

  IntakeItem copyWith({
    String? text,
    IntakeStatus? status,
    String? error,
    bool clearError = false,
    double? seconds,
    Map<int, String>? chunks,
    int? pending,
    List<RecordedChunk>? missed,
  }) => IntakeItem(
    id: id,
    kind: kind,
    name: name,
    text: text ?? this.text,
    status: status ?? this.status,
    error: clearError ? null : (error ?? this.error),
    seconds: seconds ?? this.seconds,
    chunks: chunks ?? this.chunks,
    pending: pending ?? this.pending,
    missed: missed ?? this.missed,
    file: file,
    docKey: docKey,
  );
}

@immutable
class IntakeMessage {
  const IntakeMessage({required this.fromLawyer, required this.text});

  final bool fromLawyer;
  final String text;
}

@immutable
class IntakeState {
  const IntakeState({
    this.items = const [],
    this.messages = const [],
    this.result,
    this.running = false,
    this.recorder = const RecorderStatus(),
    this.answering,
    this.notice,
  });

  final List<IntakeItem> items;
  final List<IntakeMessage> messages;

  /// Lisa's latest reading of everything.
  final IntakeResult? result;

  /// Lisa is reading (`POST /intake` under way).
  final bool running;
  final RecorderStatus recorder;

  /// The open question the lawyer is answering in the note field.
  final String? answering;

  /// Something that went wrong, in plain words, until dismissed.
  final String? notice;

  /// Nothing has been added yet.
  bool get untouched => items.isEmpty && messages.isEmpty && !recorder.active;

  IntakeItem? get live => items.where((i) => i.status == IntakeStatus.live).firstOrNull;

  IntakeState copyWith({
    List<IntakeItem>? items,
    List<IntakeMessage>? messages,
    IntakeResult? result,
    bool? running,
    RecorderStatus? recorder,
    String? answering,
    bool clearAnswering = false,
    String? notice,
    bool clearNotice = false,
  }) => IntakeState(
    items: items ?? this.items,
    messages: messages ?? this.messages,
    result: result ?? this.result,
    running: running ?? this.running,
    recorder: recorder ?? this.recorder,
    answering: clearAnswering ? null : (answering ?? this.answering),
    notice: clearNotice ? null : (notice ?? this.notice),
  );
}

/// The microphone and the Android keep-alive; tests give fakes.
final recorderBackendProvider = Provider<RecorderBackend Function()>((ref) => RecordPluginBackend.new);
final recordingKeepAliveProvider = Provider<RecordingKeepAlive>((ref) => const PlatformRecordingKeepAlive());
final recorderTimingProvider = Provider<RecorderTiming>((ref) => const RecorderTiming());

/// How long Lisa waits after the last change before reading again.
final intakeDebounceProvider = Provider<Duration>((ref) => const Duration(milliseconds: 900));

/// The longest recording `POST /intake/transcribe` takes.
const maxRecordingBytes = 500 * 1024 * 1024;

/// The recordings the transcription service takes (`AUDIO` in the route).
final audioFileName = RegExp(r'\.(webm|weba|wav|mp3|m4a|mp4|m4v|mov|aac|ogg|oga|opus|flac|amr|3gp|wma|mkv|avi)$', caseSensitive: false);

/// During a call Lisa reads again once the transcript has grown this much.
const liveRefreshChars = 450;

/// Intake for the new-matter form: record the call, add recordings and
/// documents, and Lisa fills the form as she reads them (`POST /api/os/intake`).
/// The form stays the one place a matter is opened.
class IntakeController extends Notifier<IntakeState> {
  LiveRecorder? _recorder;
  String? _liveId;
  int _nextId = 0;
  Timer? _debounce;
  ({String sig, int chars}) _lastRun = (sig: '', chars: 0);
  bool _disposed = false;

  /// Every folder a recording here wrote its pieces into: all of it goes when intake does.
  final _callFolders = <String>[];
  IntakeState _last = const IntakeState();

  @override
  IntakeState build() {
    // The form Lisa fills stays open as long as intake does.
    ref.listen(newMatterProvider, (_, _) {});
    _roots = ref.read(scratchRootsProvider);
    ref.onDispose(_dispose);
    // The state cannot be read while the provider is being disposed: keep the last one.
    listenSelf((_, next) => _last = next);
    return const IntakeState();
  }

  OsApi get _api => ref.read(osApiProvider);
  NewMatterController get _form => ref.read(newMatterProvider.notifier);

  void _set(IntakeState s) {
    if (!_disposed) state = s;
  }

  void _update(String id, IntakeItem Function(IntakeItem i) change) {
    if (_disposed) return;
    _set(
      state.copyWith(
        items: [
          for (final i in state.items)
            if (i.id == id) change(i) else i,
        ],
      ),
    );
  }

  IntakeItem? _item(String id) => state.items.where((i) => i.id == id).firstOrNull;

  void dismissNotice() => _set(state.copyWith(clearNotice: true));

  /// Names the transcription should spell the way the firm does.
  String _hint() {
    final form = ref.read(newMatterProvider);
    final dir = ref.read(newMatterDirectoryProvider).dir;
    final names = <String>{
      currentValue(form.draft, IntakeField.clientName, dir),
      form.draft.name,
      for (final p in state.result?.parties ?? const <IntakeParty>[]) p.name,
    }.where((n) => n.trim().isNotEmpty).take(12).toList();
    return 'Legal intake call with a law firm client.${names.isEmpty ? '' : ' Names: ${names.join(', ')}.'}';
  }

  // ---------------------------------------------------------------- recording

  /// Starts recording the call. False when the microphone was refused (the
  /// reason is in `recorder.message`).
  Future<bool> startRecording() async {
    if (state.recorder.active) return true;
    // One microphone user at a time (a conversation with Lisa, a dictation).
    final mic = _mic;
    if (!mic.claim(MicUser.recording)) {
      _set(state.copyWith(notice: mic.busyMessage(MicUser.recording)));
      return false;
    }
    final recorder = _recorder ??= _makeRecorder();
    _watchMic(recorder);
    final id = 'rec-${_nextId++}';
    _liveId = id;
    _set(
      state.copyWith(
        items: [
          ...state.items,
          IntakeItem(id: id, kind: IntakeKind.recording, name: 'Call recording, ${clockTime(DateTime.now())}', status: IntakeStatus.live),
        ],
      ),
    );
    final ok = await recorder.start();
    if (!ok) {
      mic.release(MicUser.recording);
      // Nothing was recorded: the empty row goes.
      _liveId = null;
      _set(
        state.copyWith(
          items: [
            for (final i in state.items)
              if (i.id != id) i,
          ],
        ),
      );
    }
    return ok;
  }

  /// The microphone owner, read once (it cannot be read while intake is disposed).
  late final MicOwner _mic = ref.read(micOwnerProvider);
  LiveRecorder? _micWatched;

  /// Gives the microphone back once the recording has ended (paused still holds it).
  void _watchMic(LiveRecorder recorder) {
    if (identical(_micWatched, recorder)) return;
    _micWatched = recorder;
    recorder.status.addListener(() {
      if (recorder.status.value.phase == RecorderPhase.idle) _mic.release(MicUser.recording);
    });
  }

  Future<void> pauseRecording() async => _recorder?.pause();
  Future<void> resumeRecording() async => _recorder?.resume();

  /// Ends the recording; the transcript finishes as the last pieces come back.
  Future<void> stopRecording() async => _recorder?.stop();

  LiveRecorder _makeRecorder() {
    final temp = ref.read(tempDirectoryProvider);
    final recorder = LiveRecorder(
      backend: ref.read(recorderBackendProvider)(),
      keepAlive: ref.read(recordingKeepAliveProvider),
      timing: ref.read(recorderTimingProvider),
      newFolder: () async {
        final dir = await (await temp()).createTemp('${downloadFolderPrefix}call_');
        _callFolders.add(dir.path);
        return dir.path;
      },
      onChunk: _onChunk,
    );
    recorder.status.addListener(() {
      if (_disposed) return;
      _set(state.copyWith(recorder: recorder.status.value));
    });
    return recorder;
  }

  void _onChunk(RecordedChunk chunk) {
    // Intake is closing: the piece is deleted with the call folder.
    if (_disposed) return;
    final id = _liveId;
    if (id == null) return;
    final seconds = chunk.last ? _recorder?.status.value.seconds.toDouble() : null;
    if (chunk.last) _liveId = null;
    if (chunk.path == null) {
      if (chunk.last) _update(id, (i) => i.copyWith(seconds: seconds, status: i.pending > 0 ? IntakeStatus.transcribing : IntakeStatus.ready));
      _changed();
      return;
    }
    _update(id, (i) => i.copyWith(seconds: seconds, pending: i.pending + 1, status: chunk.last ? IntakeStatus.transcribing : i.status));
    unawaited(_transcribeChunk(id, chunk));
  }

  /// Sends one piece of a live recording (`live=1`) and puts its words in place.
  Future<void> _transcribeChunk(String id, RecordedChunk chunk) async {
    try {
      final res = await _api.upload<Object?>(
        '/intake/transcribe',
        files: [UploadFile(name: 'chunk-${chunk.seq}.m4a', path: chunk.path, field: 'audio')],
        fields: {'live': '1', 'hint': _hint()},
      );
      final text = res is Map && res['text'] is String ? (res['text'] as String).trim() : '';
      _update(id, (i) {
        final chunks = {...i.chunks, chunk.seq: text};
        final ordered = (chunks.keys.toList()..sort()).map((k) => chunks[k]!).where((t) => t.isNotEmpty);
        return i.copyWith(chunks: chunks, text: ordered.join(' '));
      });
      await _deleteCopy(chunk.path!);
    } catch (e) {
      _update(id, (i) => i.copyWith(missed: [...i.missed, chunk], error: e is ApiError ? e.message : 'Part of the recording was not transcribed.'));
    } finally {
      _update(id, (i) {
        final pending = i.pending > 0 ? i.pending - 1 : 0;
        return i.copyWith(pending: pending, status: pending == 0 && i.status == IntakeStatus.transcribing ? IntakeStatus.ready : i.status);
      });
      _changed();
    }
  }

  /// Sends the pieces of a recording that did not go through again.
  Future<void> retryMissed(String id) async {
    final item = _item(id);
    if (item == null || item.missed.isEmpty) return;
    final missed = item.missed;
    _update(
      id,
      (i) => i.copyWith(
        missed: const [],
        clearError: true,
        pending: i.pending + missed.length,
        status: i.status == IntakeStatus.live ? IntakeStatus.live : IntakeStatus.transcribing,
      ),
    );
    await Future.wait([for (final c in missed) _transcribeChunk(id, c)]);
  }

  // ---------------------------------------------------------------- files

  /// An uploaded recording (a voicemail, a call recorded elsewhere): checked
  /// here, then transcribed whole.
  Future<void> addRecording(UploadFile file) async {
    final size = await _sizeOf(file);
    if (_disposed) return;
    String? reason;
    if (!audioFileName.hasMatch(file.name)) reason = '${file.name} is not a recording CouncilGPT can transcribe';
    if (size == null) reason = '${file.name} could not be read. It may have been moved or deleted.';
    if (size != null && size <= 0) reason = '${file.name} is empty';
    if (size != null && size > maxRecordingBytes) reason = '${file.name} is larger than 500 MB. Split the recording and try again.';
    if (reason != null) {
      _set(state.copyWith(notice: reason));
      await _deleteCopy(file.path);
      return;
    }
    final id = 'audio-${_nextId++}';
    _set(
      state.copyWith(
        items: [
          ...state.items,
          IntakeItem(id: id, kind: IntakeKind.audio, name: file.name, status: IntakeStatus.transcribing, file: file),
        ],
      ),
    );
    try {
      final res = await _api.upload<Object?>(
        '/intake/transcribe',
        files: [UploadFile(name: file.name, path: file.path, bytes: file.bytes, field: 'audio')],
        fields: {'hint': _hint()},
      );
      final text = res is Map && res['text'] is String ? (res['text'] as String).trim() : '';
      final seconds = res is Map && res['duration'] is num ? (res['duration'] as num).toDouble() : null;
      _update(id, (i) => i.copyWith(text: text, seconds: seconds, status: IntakeStatus.ready));
      // The words are kept; the audio is not.
      await _deleteCopy(file.path);
    } catch (e) {
      _update(id, (i) => i.copyWith(status: IntakeStatus.failed, error: e is ApiError ? e.message : 'The recording could not be transcribed. Try again.'));
    }
    _changed();
  }

  /// Documents for Lisa to read. Each is checked first (type, size); the ones
  /// that pass are read and also join the matter record when it opens.
  Future<void> addDocuments(List<UploadFile> files) async {
    final turnedDown = <String>[];
    final reads = <Future<void>>[];
    for (final f in files) {
      final size = await _sizeOf(f);
      if (_disposed) return;
      final reason = size == null ? '${f.name} could not be read. It may have been moved or deleted.' : FileRule.check(f.name, size);
      if (reason != null) {
        turnedDown.add(reason);
        await _deleteCopy(f.path);
        continue;
      }
      final key = 'intake-doc:${f.name}:$size:${_nextId++}';
      final id = 'doc-${_nextId++}';
      final folder = RegExp(r'\.(eml|msg)$', caseSensitive: false).hasMatch(f.name) ? 'correspondence' : 'uploads';
      _form.addFiles([DraftFile(key: key, file: f, size: size!, folder: folder)]);
      _set(
        state.copyWith(
          items: [
            ...state.items,
            IntakeItem(id: id, kind: IntakeKind.document, name: f.name, status: IntakeStatus.reading, file: f, docKey: key),
          ],
        ),
      );
      reads.add(_read(id, f));
    }
    if (turnedDown.isNotEmpty && !_disposed) _set(state.copyWith(notice: turnedDown.join('\n')));
    await Future.wait(reads);
  }

  Future<void> _read(String id, UploadFile f) async {
    try {
      final res = await _api.upload<Object?>(
        '/intake/read',
        files: [UploadFile(name: f.name, path: f.path, bytes: f.bytes, field: 'file')],
      );
      final text = res is Map && res['text'] is String ? res['text'] as String : '';
      _update(id, (i) => i.copyWith(text: text, status: IntakeStatus.ready));
    } catch (e) {
      _update(id, (i) => i.copyWith(status: IntakeStatus.failed, error: e is ApiError ? e.message : 'Lisa could not read this file.'));
    }
    _changed();
  }

  /// A new matter from an email lead: the email goes to Lisa as a document,
  /// and the lead is marked converted once the matter opens. Does nothing
  /// when the lead cannot be read.
  Future<void> prefillFromLead(String leadId) async {
    if (_leads.contains(leadId)) return;
    _leads.add(leadId);
    final file = await leadEmailFile(ref.read(pbProvider), leadId);
    if (_disposed || file == null) return;
    _form.lead = leadId;
    await addDocuments([file]);
  }

  final _leads = <String>{};

  /// Takes something off intake (a document leaves the matter record too).
  void remove(String id) {
    final item = _item(id);
    if (item == null || item.status == IntakeStatus.live) return;
    _set(
      state.copyWith(
        items: [
          for (final i in state.items)
            if (i.id != id) i,
        ],
      ),
    );
    if (item.docKey != null) {
      _form.removeFile(item.docKey!);
    } else if (item.file != null) {
      unawaited(_deleteCopy(item.file!.path));
    }
    for (final c in item.missed) {
      unawaited(_deleteCopy(c.path));
    }
    _changed();
  }

  // ---------------------------------------------------------------- notes and questions

  void answer(String? question) => _set(question == null ? state.copyWith(clearAnswering: true) : state.copyWith(answering: question));

  /// A note for the record, or a question for Lisa; she reads everything again with it.
  Future<void> send(String note) async {
    final t = note.trim();
    if (t.isEmpty || state.running) return;
    final m = IntakeMessage(fromLawyer: true, text: state.answering == null ? t : '${state.answering} $t');
    _set(state.copyWith(messages: [...state.messages, m], clearAnswering: true));
    _syncRecordFiles();
    await _run(asked: true);
  }

  // ---------------------------------------------------------------- Lisa reads

  List<IntakeItem> get _usable => [
    for (final i in state.items)
      if ((i.status == IntakeStatus.ready || i.status == IntakeStatus.live) && i.text.trim().isNotEmpty) i,
  ];

  /// Something changed: keep the record files current and read again when it is worth it.
  void _changed() {
    if (_disposed) return;
    _syncRecordFiles();
    _schedule();
  }

  void _schedule() {
    _debounce?.cancel();
    if (state.running) return;
    final usable = _usable;
    if (usable.isEmpty) return;
    final sig = usable.map((i) => '${i.id}:${i.text.length}').join('|');
    if (sig == _lastRun.sig) return;
    final busy = state.items.any((i) => i.status == IntakeStatus.transcribing || i.status == IntakeStatus.reading);
    final live = state.live != null;
    if (busy && !live) return;
    final chars = usable.fold<int>(0, (n, i) => n + i.text.length);
    if (live && chars - _lastRun.chars < liveRefreshChars) return;
    _debounce = Timer(ref.read(intakeDebounceProvider), () => unawaited(_run(asked: false)));
  }

  Future<void> _run({required bool asked}) async {
    if (_disposed) return;
    final usable = _usable;
    _lastRun = (sig: usable.map((i) => '${i.id}:${i.text.length}').join('|'), chars: usable.fold<int>(0, (n, i) => n + i.text.length));
    _set(state.copyWith(running: true));
    final form = ref.read(newMatterProvider);
    final dir = ref.read(newMatterDirectoryProvider).dir;
    final blank = NewMatterDraft.empty(ref.read(newMatterListsProvider), DateTime.now());
    try {
      final res = await _api.post<Object?>('/intake', {
        'sources': [
          for (final i in usable) {'kind': i.spoken ? 'Call or recording transcript' : 'Document', 'name': i.name, 'text': i.text},
        ],
        'messages': [
          for (final m in state.messages) {'role': m.fromLawyer ? 'lawyer' : 'lisa', 'text': m.text},
        ],
        // Only what someone entered: starting values are not facts about this case.
        'draft': {
          for (final f in IntakeField.values)
            if (!isDefault(form.draft, f, dir, blank)) f.wire: currentValue(form.draft, f, dir),
        },
        if (form.draft.clientMode == ClientMode.existing && form.draft.clientId.isNotEmpty) 'client_id': form.draft.clientId,
      }, timeout: const Duration(minutes: 5));
      if (_disposed) return;
      final r = IntakeResult.fromJson(res);
      _form.applyLisa(r.fields);
      _set(
        state.copyWith(
          result: r,
          running: false,
          messages: asked && r.reply.isNotEmpty ? [...state.messages, IntakeMessage(fromLawyer: false, text: r.reply)] : null,
        ),
      );
    } catch (e) {
      if (_disposed) return;
      final why = e is ApiError ? e.message : 'Try again in a moment.';
      _set(
        state.copyWith(
          running: false,
          notice: 'Lisa could not read the intake. $why',
          messages: asked ? [...state.messages, const IntakeMessage(fromLawyer: false, text: 'I could not read that just now. Try again in a moment.')] : null,
        ),
      );
    }
    _syncRecordFiles();
    // Something new may have arrived while she was reading.
    _schedule();
  }

  /// The transcript and Lisa's summary join the matter record with the documents.
  void _syncRecordFiles() {
    if (_disposed) return;
    final spoken = [
      for (final i in state.items)
        if (i.spoken && i.status == IntakeStatus.ready) (name: i.name, text: i.text, seconds: i.seconds),
    ];
    final notes = [
      for (final m in state.messages)
        if (m.fromLawyer) m.text,
    ];
    _form.setIntakeFiles(intakeFiles(spoken, state.result, notes, DateTime.now(), ref.read(newMatterListsProvider)));
  }

  // ---------------------------------------------------------------- housekeeping

  Future<int?> _sizeOf(UploadFile f) async {
    if (f.bytes != null) return f.bytes!.length;
    try {
      return await File(f.path!).length();
    } on FileSystemException {
      return null;
    }
  }

  Future<void> _deleteCopy(String? path) async {
    if (path == null) return;
    try {
      await deleteScratchCopy(path, await _roots());
    } catch (_) {
      // The purge on start and sign-out gets it.
    }
  }

  late Future<List<Directory>> Function() _roots;

  void _dispose() {
    _disposed = true;
    if (_micWatched != null) _mic.release(MicUser.recording);
    _debounce?.cancel();
    final recorder = _recorder;
    _recorder = null;
    final leftovers = [
      for (final i in _last.items) ...[for (final c in i.missed) c.path, if (i.kind == IntakeKind.audio) i.file?.path],
    ];
    final folders = [..._callFolders];
    unawaited(() async {
      await recorder?.dispose();
      for (final p in leftovers) {
        await _deleteCopy(p);
      }
      // Pieces still on their way to the server, or that failed after this point, are client audio too.
      for (final f in folders) {
        try {
          await Directory(f).delete(recursive: true);
        } catch (_) {}
      }
    }());
  }
}

final intakeProvider = NotifierProvider.autoDispose<IntakeController, IntakeState>(IntakeController.new);
