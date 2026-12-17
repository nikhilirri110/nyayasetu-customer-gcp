import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/files/temp_files.dart' show downloadFolderPrefix, tempDirectoryProvider;
import '../../core/me.dart';
import '../../core/mic.dart';
import '../../data/models.dart' show Role;
import '../new_matter/intake_controller.dart' show recorderBackendProvider;
import '../new_matter/live_recorder.dart';

/// Where dictation into a text field stands.
enum DictationPhase { idle, recording, transcribing }

@immutable
class DictationState {
  const DictationState({this.phase = DictationPhase.idle, this.target, this.message});

  final DictationPhase phase;

  /// The field the words go into.
  final TextEditingController? target;

  /// Why dictation did not work, in plain words, until the next try.
  final String? message;

  bool busyFor(TextEditingController c) => phase != DictationPhase.idle && identical(target, c);
}

const dictationMicRefused = 'CouncilGPT cannot use the microphone. Allow it in Settings, under CouncilGPT, then try again.';
const dictationFailed = 'The dictation could not be transcribed. Try again, or type it.';

/// The longest dictation; it stops by itself after this.
const dictationMaxLength = Duration(minutes: 5);

/// Dictation into a text field (the Lisa thread composer, the Court tab's
/// hearing note): record with the phone's microphone, transcribe with
/// `POST /api/os/intake/transcribe` (as the web's Court tab does), and put the
/// words in the field. Lisa does not answer; nothing is sent until the lawyer
/// sends it. One field at a time, and never while a conversation with Lisa or
/// a call recording holds the microphone ([micOwnerProvider]).
class DictationController extends Notifier<DictationState> {
  RecorderBackend? _backend;
  String? _folder;
  Timer? _limit;
  StreamSubscription<void>? _interrupts;
  void Function(String text)? _onText;
  void Function(String path)? _onAudio;

  /// Bumped when a dictation is abandoned: a transcription still on its way is dropped.
  int _run = 0;

  late final MicOwner _mic = ref.read(micOwnerProvider);

  @override
  DictationState build() {
    _mic;
    ref.onDispose(() => unawaited(_release()));
    return const DictationState();
  }

  /// Starts dictating into [target], or, when it is already recording into it,
  /// stops and transcribes. [onText] hears the words once they are in the field.
  ///
  /// [onAudio] hears where a copy of the recording is kept once it has been
  /// transcribed (the hearing update keeps the audio with the note).
  Future<void> toggle(TextEditingController target, {void Function(String text)? onText, void Function(String path)? onAudio}) async {
    if (state.phase == DictationPhase.recording && identical(state.target, target)) return stop();
    if (state.phase != DictationPhase.idle) return;
    if (!_mic.claim(MicUser.dictation)) {
      state = DictationState(target: target, message: _mic.busyMessage(MicUser.dictation));
      return;
    }
    final run = ++_run;
    final backend = ref.read(recorderBackendProvider)();
    _backend = backend;
    _onText = onText;
    _onAudio = onAudio;
    state = DictationState(phase: DictationPhase.recording, target: target);
    try {
      if (!await backend.hasPermission()) {
        await _release();
        if (run == _run) _put(DictationState(target: target, message: dictationMicRefused));
        return;
      }
      final dir = await (await ref.read(tempDirectoryProvider)()).createTemp('${downloadFolderPrefix}dictation_');
      _folder = dir.path;
      if (run != _run) {
        await _release();
        return;
      }
      await backend.start('${dir.path}${Platform.pathSeparator}dictation.m4a');
    } catch (_) {
      await _release();
      if (run == _run) _put(DictationState(target: target, message: 'The microphone could not start. Try again.'));
      return;
    }
    if (run != _run) return;
    HapticFeedback.lightImpact();
    _limit = Timer(dictationMaxLength, () => unawaited(stop()));
    // A call coming in ends the dictation; what was said so far is kept.
    _interrupts = backend.interrupted.listen((_) => unawaited(stop()));
  }

  /// Stops recording and puts the words into the field.
  Future<void> stop() async {
    if (state.phase != DictationPhase.recording) return;
    final run = _run;
    final target = state.target!;
    _limit?.cancel();
    await _interrupts?.cancel();
    _interrupts = null;
    _put(DictationState(phase: DictationPhase.transcribing, target: target));
    String? path;
    try {
      path = await _backend?.stop();
    } catch (_) {}
    // Discarded meanwhile: discard() let go of this run, and whatever holds
    // the microphone and the recorder now is a newer dictation's.
    if (run != _run) return;
    // Recording is over: the microphone is free while the words come back.
    _mic.release(MicUser.dictation);
    if (path == null) {
      await _release();
      _put(DictationState(target: target, message: dictationFailed));
      return;
    }
    try {
      final res = await ref.read(osApiProvider).upload<Object?>('/intake/transcribe', files: [UploadFile(name: 'dictation.m4a', path: path, field: 'audio')]);
      if (run != _run || !ref.mounted) return; // the field went away meanwhile
      final words = res is Map && res['text'] is String ? (res['text'] as String).trim() : '';
      if (words.isNotEmpty) {
        final before = target.text.trimRight();
        final text = before.isEmpty ? words : '$before $words';
        target.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
        _onText?.call(words);
        final keep = _onAudio;
        if (keep != null) {
          try {
            final dir = await (await ref.read(tempDirectoryProvider)()).createTemp('${downloadFolderPrefix}dictation_kept_');
            final copy = await File(path).copy('${dir.path}${Platform.pathSeparator}dictation.m4a');
            keep(copy.path);
          } catch (_) {
            // The words are in; only the recording is lost.
          }
        }
      }
      _put(DictationState(target: target, message: words.isEmpty ? 'No words were heard. Try again a little closer to the phone.' : null));
    } catch (e) {
      if (run == _run) _put(DictationState(target: target, message: e is ApiError && e.kind == ApiErrorKind.network ? e.message : dictationFailed));
    } finally {
      // Only this run's own recorder and folder: a discard already released them otherwise.
      if (run == _run) await _release();
    }
  }

  /// The field is going away: stop recording, drop the recording and any
  /// transcription still on its way, and give the microphone back.
  Future<void> discard(TextEditingController target) async {
    // The whole app (or a test's scope) went away with the field: onDispose released everything.
    if (!ref.mounted || !identical(state.target, target)) return;
    _run++;
    final wasRecording = state.phase == DictationPhase.recording;
    state = const DictationState();
    if (wasRecording) {
      try {
        await _backend?.stop();
      } catch (_) {}
    }
    await _release();
  }

  /// State after an async gap: nothing to tell once the provider is gone.
  void _put(DictationState s) {
    if (ref.mounted) state = s;
  }

  void clearMessage() {
    if (state.message != null) state = DictationState(phase: state.phase, target: state.target);
  }

  Future<void> _release() async {
    _limit?.cancel();
    _limit = null;
    await _interrupts?.cancel();
    _interrupts = null;
    _mic.release(MicUser.dictation);
    final b = _backend;
    _backend = null;
    try {
      await b?.dispose();
    } catch (_) {}
    final folder = _folder;
    _folder = null;
    if (folder != null) {
      try {
        await Directory(folder).delete(recursive: true);
      } catch (_) {
        // The download clean-up gets it.
      }
    }
  }
}

final dictationProvider = NotifierProvider<DictationController, DictationState>(DictationController.new);

/// The microphone button beside a text field: tap to dictate, tap again to
/// stop; the words go into [controller]. Only for lawyers and administrators
/// (the transcription route's rule); hidden for everyone else. When the
/// button goes (its screen closes), a dictation into its field is discarded.
class DictateButton extends ConsumerStatefulWidget {
  const DictateButton({super.key, required this.controller, this.onText, this.onAudio, this.enabled = true});

  final TextEditingController controller;
  final void Function(String text)? onText;

  /// Hears a kept copy of each recording, when the screen keeps the audio.
  final void Function(String path)? onAudio;
  final bool enabled;

  @override
  ConsumerState<DictateButton> createState() => _DictateButtonState();
}

class _DictateButtonState extends ConsumerState<DictateButton> {
  late final DictationController _dictation = ref.read(dictationProvider.notifier);

  @override
  void initState() {
    super.initState();
    _dictation;
  }

  @override
  void dispose() {
    final field = widget.controller;
    final dictation = _dictation;
    // After this frame: the provider cannot change while the tree is being torn down.
    Future.microtask(() => dictation.discard(field));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final role = ref.watch(meProvider.select((u) => u?.role));
    if (!const {Role.partner, Role.associate, Role.admin}.contains(role)) return const SizedBox.shrink();
    final s = ref.watch(dictationProvider);
    final mine = s.busyFor(widget.controller);
    final status = StatusColors.of(context);
    final recording = mine && s.phase == DictationPhase.recording;
    final transcribing = mine && s.phase == DictationPhase.transcribing;
    final otherBusy = s.phase != DictationPhase.idle && !mine;
    return SizedBox(
      width: kMinTouchTarget,
      height: kMinTouchTarget,
      child: Semantics(
        button: true,
        label: recording ? 'Stop dictating' : (transcribing ? 'Transcribing' : 'Dictate'),
        excludeSemantics: true,
        child: IconButton(
          key: const Key('dictate'),
          onPressed: !widget.enabled || transcribing || otherBusy ? null : () => _dictation.toggle(widget.controller, onText: widget.onText, onAudio: widget.onAudio),
          color: recording ? status.lisaAccent : status.mutedFg,
          icon: transcribing
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(recording ? Icons.stop_circle_outlined : Icons.mic_none_rounded, size: 22),
        ),
      ),
    );
  }
}

/// The reason dictation into [controller] did not work, shown under the field until the next try.
class DictationNotice extends ConsumerWidget {
  const DictationNotice({super.key, required this.controller});

  final TextEditingController controller;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(dictationProvider);
    final message = identical(s.target, controller) ? s.message : null;
    final recording = s.busyFor(controller) && s.phase == DictationPhase.recording;
    if (message == null && !recording) return const SizedBox.shrink();
    final status = StatusColors.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 4, 8, 0),
      child: Semantics(
        liveRegion: true,
        child: Text(
          recording ? 'Listening. Tap the microphone again when you are done.' : message!,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(color: recording ? status.mutedFg : status.blocked),
        ),
      ),
    );
  }
}
