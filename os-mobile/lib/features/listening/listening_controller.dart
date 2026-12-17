import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_error.dart';
import '../../core/mic.dart';
import '../../core/me.dart';
import '../new_matter/intake_controller.dart' show recorderBackendProvider, recorderTimingProvider;
import '../new_matter/live_recorder.dart';
import 'conversation_data.dart';
import 'listening_outbox.dart';

/// The consent line on every listening screen, exactly as the spec words it.
const consentReminder = "Remember to take your client's consent before recording.";

/// Keeps the microphone working with the screen locked while Lisa listens
/// (Android's recording service, with "Lisa is listening" words; nothing to
/// do on iPhone, where the `audio` background mode does it).
final listeningKeepAliveProvider = Provider<RecordingKeepAlive>((ref) => const PlatformRecordingKeepAlive(owner: 'listening'));

/// What the lawyer chose at Stop.
enum StopChoice { send, discard }

/// Listening as the screens see it.
@immutable
class ListeningState {
  const ListeningState({
    this.conversationId,
    this.matterId,
    this.recorder = const RecorderStatus(),
    this.starting = false,
    this.stopped,
    this.consentDismissed = false,
    this.notice,
  });

  /// The conversation being recorded (kept after Stop until the next one starts).
  final String? conversationId;

  /// The matter it was started in, if any.
  final String? matterId;
  final RecorderStatus recorder;

  /// The conversation is being created and the microphone opened.
  final bool starting;

  /// Stop was tapped, and what the lawyer chose; null while recording.
  final StopChoice? stopped;

  /// The consent line was closed for this conversation.
  final bool consentDismissed;

  /// Something went wrong, in plain words, until dismissed.
  final String? notice;

  /// The microphone is open (recording or paused) or about to be.
  bool get active => starting || recorder.active;

  /// [active] for [id].
  bool isLive(String id) => active && conversationId == id;

  ListeningState copyWith({
    String? conversationId,
    String? matterId,
    bool clearMatter = false,
    RecorderStatus? recorder,
    bool? starting,
    StopChoice? stopped,
    bool? consentDismissed,
    String? notice,
    bool clearNotice = false,
  }) => ListeningState(
    conversationId: conversationId ?? this.conversationId,
    matterId: clearMatter ? null : (matterId ?? this.matterId),
    recorder: recorder ?? this.recorder,
    starting: starting ?? this.starting,
    stopped: stopped ?? this.stopped,
    consentDismissed: consentDismissed ?? this.consentDismissed,
    notice: clearNotice ? null : (notice ?? this.notice),
  );
}

/// Lisa listening in the room (spec 2.1): one conversation at a time,
/// recorded with the M20 recorder (15 s AAC pieces, the phone may be locked).
/// Every piece goes into the [ListeningOutbox] (on disk), which sends it to
/// `POST /conversations/:id/audio` with its `seq` and keeps it until the
/// server has it. Stop asks Send to Lisa or Discard; the outbox does that once
/// the last piece is in, even if the app was closed in between. Lives as long
/// as the app (the person moves around while it records); signing out ends it.
class ListeningController extends Notifier<ListeningState> {
  LiveRecorder? _recorder;

  @override
  ListeningState build() {
    _mic = ref.read(micOwnerProvider);
    ref.listen(meProvider.select((u) => u?.id), (prev, next) {
      if (prev != null && prev != next) unawaited(_endSilently());
    });
    ref.onDispose(() => unawaited(_endSilently(disposing: true)));
    return const ListeningState();
  }

  ConversationApi get _api => ref.read(conversationApiProvider);
  ListeningOutbox get _outbox => ref.read(listeningOutboxProvider.notifier);
  late MicOwner _mic;

  /// The latest notice, for a caller holding only the controller.
  String? get notice => state.notice;

  void dismissNotice() {
    state = state.copyWith(clearNotice: true);
    _outbox.dismissNotice();
  }

  void dismissConsent() => state = state.copyWith(consentDismissed: true);

  /// Starts listening, in [matter] when given. The conversation's id, or null
  /// when it could not start (the reason is in [ListeningState.notice]). While
  /// one is already being recorded, that one's id.
  Future<String?> start({String? matter}) async {
    if (state.active) return state.conversationId;
    if (!_mic.claim(MicUser.listening)) {
      state = state.copyWith(notice: _mic.busyMessage(MicUser.listening));
      return null;
    }
    state = ListeningState(starting: true, matterId: matter);
    final String id;
    try {
      id = await _api.create(matter: matter);
    } catch (e) {
      _mic.release(MicUser.listening);
      state = ListeningState(notice: e is ApiError ? e.message : 'Lisa could not start listening. Try again.');
      return null;
    }
    final old = _recorder;
    if (old != null) unawaited(old.dispose());
    await _outbox.open(id);
    final recorder = _recorder = _makeRecorder(id);
    state = state.copyWith(conversationId: id);
    final ok = await recorder.start();
    if (!ok) {
      _mic.release(MicUser.listening);
      final why = recorder.status.value.message ?? 'Could not start recording. Try again.';
      _recorder = null;
      unawaited(recorder.dispose());
      // Nothing was recorded: the empty conversation is set aside.
      unawaited(_outbox.finish(id, OutboxThen.discard).then((_) => _outbox.markEnded(id)));
      state = ListeningState(notice: why);
      return null;
    }
    state = state.copyWith(starting: false);
    return id;
  }

  Future<void> pause() async => _recorder?.pause();
  Future<void> resume() async => _recorder?.resume();

  /// Stop, Send to Lisa: the last piece goes in, then Lisa reads the
  /// conversation (the outbox calls `/process` once everything is in).
  Future<void> stop() => _stop(StopChoice.send);

  /// Stop, Discard: the pieces still go up (nothing is deleted in the pilot),
  /// then the conversation moves to Recently discarded.
  Future<void> discard() => _stop(StopChoice.discard);

  Future<void> _stop(StopChoice choice) async {
    final recorder = _recorder;
    final id = state.conversationId;
    if (recorder == null || id == null) return;
    state = state.copyWith(stopped: choice);
    // The choice is on disk before the last piece is cut: if the app dies now,
    // the next launch still does what the lawyer chose.
    await _outbox.finish(id, choice == StopChoice.send ? OutboxThen.process : OutboxThen.discard);
    await recorder.stop();
    if (identical(_recorder, recorder)) {
      _recorder = null;
      await recorder.dispose();
    }
  }

  /// Tries the pieces that did not go through again now.
  Future<void> retry() async {
    state = state.copyWith(clearNotice: true);
    _outbox
      ..dismissNotice()
      ..kick();
  }

  LiveRecorder _makeRecorder(String id) {
    final recorder = LiveRecorder(
      backend: ref.read(recorderBackendProvider)(),
      keepAlive: ref.read(listeningKeepAliveProvider),
      timing: ref.read(recorderTimingProvider),
      newFolder: () async => (await _outbox.folderFor(id)).path,
      onChunk: (chunk) => unawaited(_onChunk(id, chunk)),
    );
    recorder.status.addListener(() {
      final s = recorder.status.value;
      if (!identical(_recorder, recorder)) return;
      // The microphone is given back once the recording has ended (paused still holds it).
      if (s.phase == RecorderPhase.idle) _mic.release(MicUser.listening);
      state = state.copyWith(recorder: s);
    });
    return recorder;
  }

  Future<void> _onChunk(String id, RecordedChunk chunk) async {
    final path = chunk.path;
    if (path != null) await _outbox.add(id, OutboxPiece(seq: chunk.seq, path: path, last: chunk.last, seconds: chunk.seconds));
    // Ended by itself (the longest recording) with no choice made: it goes to Lisa.
    if (chunk.last) await _outbox.markEnded(id);
  }

  /// Signed out (or the app is closing): the recording ends; what was recorded
  /// still goes up for its owner, nothing more is asked of Lisa.
  Future<void> _endSilently({bool disposing = false}) async {
    final recorder = _recorder;
    _recorder = null;
    _mic.release(MicUser.listening);
    // While the provider itself goes away, neither its state nor another provider may be touched.
    if (!disposing && ref.mounted) {
      final id = state.conversationId;
      state = const ListeningState();
      if (id != null && recorder != null) unawaited(_outbox.abandon(id));
    }
    await recorder?.dispose();
  }
}

final listeningProvider = NotifierProvider<ListeningController, ListeningState>(ListeningController.new);
