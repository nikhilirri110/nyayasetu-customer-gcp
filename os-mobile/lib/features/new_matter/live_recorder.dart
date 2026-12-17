import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:record/record.dart';

/// What the microphone plugin does for [LiveRecorder]: the real one is
/// [RecordPluginBackend]; tests give a fake, as no test machine has a mic.
abstract interface class RecorderBackend {
  /// Asks for the microphone the first time; false when refused.
  Future<bool> hasPermission();

  /// Starts writing AAC audio to [path] (an `.m4a` file).
  Future<void> start(String path);

  /// Finishes the file being written and returns its path (null when nothing was recording).
  Future<String?> stop();

  /// The current input level in dBFS (0 is loudest, -160 when unknown).
  Future<double> amplitude();

  /// Fires when the phone paused the recording itself: a call came in, or
  /// another app took the microphone.
  Stream<void> get interrupted;

  Future<void> dispose();
}

/// Keeps the app allowed to use the microphone with the screen locked. iPhone
/// needs nothing at run time (the `audio` background mode in Info.plist does
/// it, and the phone shows its recording indicator); Android needs a
/// foreground service of type microphone, with its notification, while a
/// recording is under way (`RecordingService.kt`).
abstract interface class RecordingKeepAlive {
  Future<void> start();
  Future<void> stop();
}

/// One piece of a recording, ready to transcribe.
@immutable
class RecordedChunk {
  const RecordedChunk({required this.seq, required this.path, required this.last, required this.seconds});

  /// 0, 1, 2... in recording order.
  final int seq;

  /// The `.m4a` file, or null when there is nothing worth sending (silence, or
  /// a stop a moment after the last piece) and this only marks the end.
  final String? path;

  /// The recording ended with this piece.
  final bool last;

  /// How long the piece is.
  final double seconds;
}

enum RecorderPhase { idle, starting, recording, paused }

/// What the recording controls show.
@immutable
class RecorderStatus {
  const RecorderStatus({this.phase = RecorderPhase.idle, this.seconds = 0, this.level = 0, this.message});

  final RecorderPhase phase;

  /// Seconds recorded so far (pauses not counted).
  final int seconds;

  /// Input level, 0 to 1, for the meter.
  final double level;

  /// Why the recording paused or did not start, in plain words.
  final String? message;

  bool get active => phase == RecorderPhase.recording || phase == RecorderPhase.paused || phase == RecorderPhase.starting;

  RecorderStatus copyWith({RecorderPhase? phase, int? seconds, double? level, String? message, bool clearMessage = false}) => RecorderStatus(
    phase: phase ?? this.phase,
    seconds: seconds ?? this.seconds,
    level: level ?? this.level,
    message: clearMessage ? null : (message ?? this.message),
  );
}

/// How the recording is cut.
@immutable
class RecorderTiming {
  const RecorderTiming({this.chunk = const Duration(seconds: 15), this.tick = const Duration(milliseconds: 250), this.max = const Duration(minutes: 90)});

  /// Each piece sent for transcription is this long.
  final Duration chunk;

  /// How often the clock, the meter and the cut are checked.
  final Duration tick;

  /// The longest a recording runs before it stops by itself (as on the web).
  final Duration max;
}

const micRefusedMessage = 'CouncilGPT cannot use the microphone. Allow it in Settings, under CouncilGPT, then try again.';
const interruptedMessage = 'Recording paused: a call or another app took the microphone. Tap Resume to carry on.';
const recorderFailedMessage = 'The recording stopped unexpectedly. Tap Resume to carry on.';

/// Below this (dBFS) for a whole piece, the piece is silence and is not sent.
const _silenceDb = -50.0;

/// Records a call in pieces of [RecorderTiming.chunk] (AAC in `.m4a`, mono
/// 16 kHz), handing each finished piece to [onChunk] while the next one is
/// already recording, so the transcript grows as the call goes on. Pausing
/// finishes the current piece and lets go of the microphone; resuming starts
/// a new piece.
class LiveRecorder {
  LiveRecorder({required this.backend, required this.newFolder, required this.onChunk, this.keepAlive, this.timing = const RecorderTiming()});

  final RecorderBackend backend;

  /// A fresh folder for this recording's pieces.
  final Future<String> Function() newFolder;
  final void Function(RecordedChunk chunk) onChunk;
  final RecordingKeepAlive? keepAlive;
  final RecorderTiming timing;

  final status = ValueNotifier(const RecorderStatus());

  String? _folder;
  int _seq = 0;

  /// Wall time recorded in all (pauses not counted) and in the current piece.
  final _total = Stopwatch();
  final _piece = Stopwatch();
  bool _disposed = false;
  double _chunkPeak = -160;
  bool _metering = false;
  bool _polling = false;
  Timer? _ticker;
  StreamSubscription<void>? _interruptions;

  /// Serializes start, cut, pause, resume and stop: a cut running while the
  /// person taps Stop must finish first.
  Future<void> _queue = Future.value();

  /// A step that comes up after [dispose] does not run; it answers [ifDisposed].
  Future<T> _serial<T>(Future<T> Function() step, T ifDisposed) {
    final done = Completer<T>();
    _queue = _queue.then((_) async {
      if (_disposed) {
        done.complete(ifDisposed);
        return;
      }
      try {
        done.complete(await step());
      } catch (e, s) {
        done.completeError(e, s);
      }
    });
    return done.future;
  }

  RecorderPhase get phase => status.value.phase;

  /// Status changes stop once the recorder is disposed (a step still running then has no one to tell).
  set _status(RecorderStatus value) {
    if (!_disposed) status.value = value;
  }

  /// Starts recording. False, with the reason in [status], when the microphone
  /// was refused or could not start.
  Future<bool> start() => _serial(() async {
    if (phase != RecorderPhase.idle) return true;
    _status = const RecorderStatus(phase: RecorderPhase.starting);
    final bool allowed;
    try {
      allowed = await backend.hasPermission();
    } catch (_) {
      _status = const RecorderStatus(message: 'Could not start recording. Try again.');
      return false;
    }
    if (!allowed) {
      _status = const RecorderStatus(message: micRefusedMessage);
      return false;
    }
    try {
      _folder = await newFolder();
      _seq = 0;
      _total.reset();
      await _beginPiece();
      _total.start();
    } catch (_) {
      _status = const RecorderStatus(message: 'Could not start recording. Try again.');
      return false;
    }
    _interruptions ??= backend.interrupted.listen((_) => unawaited(_interrupt()));
    _ticker = Timer.periodic(timing.tick, (_) => _onTick());
    try {
      await keepAlive?.start();
    } catch (_) {
      // Recording still works with the app open.
    }
    _status = const RecorderStatus(phase: RecorderPhase.recording);
    return true;
  }, false);

  /// Finishes the current piece and lets go of the microphone.
  Future<void> pause() => _serial(() async {
    if (phase != RecorderPhase.recording) return;
    await _endPiece(last: false);
    _status = status.value.copyWith(phase: RecorderPhase.paused, level: 0, clearMessage: true);
    await _keepAlive(false);
  }, null);

  /// Carries on after [pause] (or after the phone paused it), in a new piece.
  Future<void> resume() => _serial(() async {
    if (phase != RecorderPhase.paused) return;
    try {
      await _keepAlive(true);
      await _beginPiece();
      _total.start();
    } catch (_) {
      // Nothing is recording: no recording notification either.
      await _keepAlive(false);
      _status = status.value.copyWith(message: recorderFailedMessage);
      return;
    }
    _status = status.value.copyWith(phase: RecorderPhase.recording, clearMessage: true);
  }, null);

  /// Ends the recording; the last piece goes to [onChunk] marked `last`.
  Future<void> stop({String? message}) => _serial(() => _stop(message: message), null);

  Future<void> _stop({String? message}) async {
    if (phase == RecorderPhase.idle) return;
    _ticker?.cancel();
    _ticker = null;
    if (phase == RecorderPhase.recording) {
      await _endPiece(last: true);
    } else {
      onChunk(RecordedChunk(seq: _seq++, path: null, last: true, seconds: 0));
    }
    await _keepAlive(false);
    _status = RecorderStatus(seconds: _total.elapsed.inSeconds, message: message);
  }

  /// Stops without handing anything on (the screen is going away) and lets go of the plugin.
  Future<void> dispose() async {
    final wasRecording = phase == RecorderPhase.recording;
    _disposed = true;
    _ticker?.cancel();
    _ticker = null;
    _total.stop();
    _piece.stop();
    await _interruptions?.cancel();
    _interruptions = null;
    // The piece being recorded is client audio no one will transcribe: it goes.
    try {
      final path = wasRecording ? await backend.stop() : null;
      if (path != null) await File(path).delete();
    } catch (_) {}
    try {
      await keepAlive?.stop();
    } catch (_) {}
    try {
      await backend.dispose();
    } catch (_) {}
    status.dispose();
  }

  Future<void> _keepAlive(bool on) async {
    try {
      await (on ? keepAlive?.start() : keepAlive?.stop());
    } catch (_) {
      // Recording still works with the app open.
    }
  }

  Future<void> _beginPiece() async {
    // Gone: the screen's clean-up may already have taken the call folder away.
    if (_disposed) throw StateError('disposed');
    _piece
      ..stop()
      ..reset();
    _chunkPeak = -160;
    // Each piece is deleted once it is transcribed, and its folder with the last one: make sure it is there.
    await Directory(_folder!).create(recursive: true);
    if (_disposed) throw StateError('disposed');
    await backend.start('$_folder${Platform.pathSeparator}piece-${_seq.toString().padLeft(4, '0')}.m4a');
    _piece.start();
  }

  /// Finishes the piece being recorded and hands it on.
  Future<void> _endPiece({required bool last}) async {
    _piece.stop();
    _total.stop();
    final seconds = _piece.elapsedMilliseconds / 1000;
    final silent = _metering && _chunkPeak < _silenceDb;
    String? path;
    try {
      path = await backend.stop();
    } catch (_) {
      path = null;
    }
    // Ended after the screen went away: client audio no one will transcribe.
    if (_disposed) {
      if (path != null) {
        try {
          await File(path).delete();
        } catch (_) {}
      }
      return;
    }
    // A piece under half a second is a tap on Stop just after a cut: nothing to transcribe.
    final worthSending = path != null && seconds >= 0.5 && !silent;
    if (!worthSending && path != null) {
      try {
        await File(path).delete();
      } catch (_) {}
    }
    if (worthSending || last) onChunk(RecordedChunk(seq: _seq++, path: worthSending ? path : null, last: last, seconds: seconds));
  }

  void _onTick() {
    if (_disposed || phase != RecorderPhase.recording) return;
    _pollLevel();
    _status = status.value.copyWith(seconds: _total.elapsed.inSeconds);
    if (_total.elapsed >= timing.max) {
      unawaited(stop(message: 'Recording stopped at ${timing.max.inMinutes} minutes. Start another to carry on.'));
    } else if (_piece.elapsed >= timing.chunk) {
      unawaited(_serial(_cut, null));
    }
  }

  /// The piece is long enough: hand it on and keep recording in the next one.
  Future<void> _cut() async {
    if (_disposed || phase != RecorderPhase.recording || _piece.elapsed < timing.chunk) return;
    await _endPiece(last: false);
    if (_disposed) return;
    try {
      await _beginPiece();
      _total.start();
    } catch (_) {
      _status = status.value.copyWith(phase: RecorderPhase.paused, level: 0, message: recorderFailedMessage);
      await _keepAlive(false);
    }
  }

  Future<void> _interrupt() => _serial(() async {
    if (phase != RecorderPhase.recording) return;
    await _endPiece(last: false);
    _status = status.value.copyWith(phase: RecorderPhase.paused, level: 0, message: interruptedMessage);
    await _keepAlive(false);
  }, null);

  void _pollLevel() {
    if (_polling) return;
    _polling = true;
    backend
        .amplitude()
        .then((db) {
          if (_disposed) return;
          if (db > -160) _metering = true;
          if (db > _chunkPeak) _chunkPeak = db;
          if (phase == RecorderPhase.recording) {
            _status = status.value.copyWith(level: ((db + 60) / 60).clamp(0.0, 1.0));
          }
        }, onError: (_) {})
        .whenComplete(() => _polling = false);
  }
}

// ---------------------------------------------------------------- the real thing

/// The `record` plugin: AAC-LC, mono, 16 kHz (all speech needs), with the
/// phone's echo and noise handling on. A ringing phone does not interrupt the
/// recording; answering the call does, and the recording pauses.
class RecordPluginBackend implements RecorderBackend {
  RecordPluginBackend() : _recorder = AudioRecorder();

  final AudioRecorder _recorder;

  static const config = RecordConfig(
    encoder: AudioEncoder.aacLc,
    sampleRate: 16000,
    bitRate: 32000,
    numChannels: 1,
    autoGain: true,
    echoCancel: true,
    noiseSuppress: true,
    audioInterruption: AudioInterruptionMode.pause,
    iosConfig: IosRecordConfig(allowHapticsAndSystemSoundsDuringRecording: true),
  );

  @override
  Future<bool> hasPermission() => _recorder.hasPermission();

  @override
  Future<void> start(String path) => _recorder.start(config, path: path);

  @override
  Future<String?> stop() => _recorder.stop();

  @override
  Future<double> amplitude() async => (await _recorder.getAmplitude()).current;

  @override
  Stream<void> get interrupted => _recorder.onStateChanged().where((s) => s == RecordState.pause);

  @override
  Future<void> dispose() => _recorder.dispose();
}

/// Starts and stops `RecordingService` on Android (MainActivity's
/// `com.councilgpt.os/recording` channel). Nothing to do elsewhere.
class PlatformRecordingKeepAlive implements RecordingKeepAlive {
  const PlatformRecordingKeepAlive({this.owner = 'recording'});

  static const channel = MethodChannel('com.councilgpt.os/recording');

  /// Who holds the service: `recording` (a call into intake) or `listening`
  /// (Lisa listening in the room); the notification words follow it.
  final String owner;

  @override
  Future<void> start() => _call('start');

  @override
  Future<void> stop() => _call('stop');

  Future<void> _call(String method) async {
    if (!Platform.isAndroid) return;
    try {
      await channel.invokeMethod<void>(method, {'owner': owner});
    } on PlatformException {
      // Recording still works while the app is open.
    } on MissingPluginException {
      // No native handler (tests).
    }
  }
}
