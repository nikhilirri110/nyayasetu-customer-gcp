import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:record/record.dart';

/// Where Lisa's voice comes out.
enum AudioRoute { speaker, receiver, bluetooth, headphones, unknown }

/// Something the phone did to the conversation's audio.
sealed class AudioEvent {
  const AudioEvent();
}

/// A call came in, Siri started, or another app took the microphone and the
/// speaker (iOS interruption; Android audio focus lost).
class AudioInterrupted extends AudioEvent {
  const AudioInterrupted();
}

/// The output moved: headphones in or out, a Bluetooth headset connected, the
/// lawyer switched between speaker and earpiece.
class AudioRouteChanged extends AudioEvent {
  const AudioRouteChanged(this.route);
  final AudioRoute route;
}

/// The phone could not turn on its echo cancellation: on the loudspeaker the
/// microphone hears Lisa, so headphones or the earpiece work better.
class AudioNoEchoCancellation extends AudioEvent {
  const AudioNoEchoCancellation();
}

/// The audio engine stopped by itself and could not be restarted.
class AudioFailed extends AudioEvent {
  const AudioFailed(this.message);
  final String message;
}

/// The microphone and speaker for a voice conversation with Lisa.
///
/// The phone's own voice processing does the echo cancellation, so capture and
/// playback run in ONE audio unit: on iOS an `AVAudioEngine` with voice
/// processing on its input (Lisa's voice plays through the same engine, so it
/// is the echo reference and is not ducked), on Android an `AudioRecord` with
/// the voice-communication source plus `AcousticEchoCanceler` and
/// `NoiseSuppressor`, and an `AudioTrack` for voice communication, with audio
/// focus held while the conversation runs. Tests use a fake.
abstract interface class VoiceAudio {
  /// Asks for the microphone the first time; false when refused.
  Future<bool> requestPermission();

  /// Takes the audio session (iOS `playAndRecord`, voice chat, default to
  /// speaker, Bluetooth allowed; Android communication mode and audio focus)
  /// and starts the microphone. Throws when the microphone cannot start.
  Future<void> start();

  /// Microphone audio: PCM16, 16 kHz, mono, in pieces of any size.
  Stream<Uint8List> get frames;

  Stream<AudioEvent> get events;

  /// Queues PCM16 24 kHz mono speech to play right after what is queued.
  Future<void> play(Uint8List pcm24k);

  /// Stops Lisa mid-sentence: drops everything queued.
  Future<void> flush();

  /// Speaker (true) or the earpiece (false). Bluetooth and headphones win while connected.
  Future<void> setSpeaker(bool on);

  /// Lets go of the microphone and the audio session.
  Future<void> stop();

  /// The phone's settings page for this app (to allow the microphone).
  Future<void> openSettings();
}

/// The real [VoiceAudio], over `com.councilgpt.os/voice_audio`
/// (ios/Runner/VoiceAudio.swift, android/.../VoiceAudio.kt). The microphone
/// permission is asked through the `record` plugin, which already owns that
/// prompt for call recording.
class PlatformVoiceAudio implements VoiceAudio {
  PlatformVoiceAudio();

  static const _methods = MethodChannel('com.councilgpt.os/voice_audio');
  static const _eventChannel = EventChannel('com.councilgpt.os/voice_audio/events');

  final _frames = StreamController<Uint8List>.broadcast();
  final _events = StreamController<AudioEvent>.broadcast();
  StreamSubscription<Object?>? _native;

  @override
  Stream<Uint8List> get frames => _frames.stream;

  @override
  Stream<AudioEvent> get events => _events.stream;

  @override
  Future<bool> requestPermission() async {
    final recorder = AudioRecorder();
    try {
      return await recorder.hasPermission();
    } catch (_) {
      return false;
    } finally {
      unawaited(recorder.dispose());
    }
  }

  @override
  Future<void> start() async {
    _native ??= _eventChannel.receiveBroadcastStream().listen(_onNative, onError: (Object e) => _events.add(AudioFailed('$e')));
    try {
      await _methods.invokeMethod<void>('start', {'inRate': 16000, 'outRate': 24000});
    } on PlatformException catch (e) {
      await _native?.cancel();
      _native = null;
      throw StateError(e.message ?? 'The microphone could not start.');
    }
  }

  void _onNative(Object? raw) {
    if (raw is Uint8List) {
      _frames.add(raw);
      return;
    }
    if (raw is! Map) return;
    switch (raw['type']) {
      case 'interrupted':
        _events.add(const AudioInterrupted());
      case 'route':
        _events.add(AudioRouteChanged(_route(raw['route'])));
      case 'noEchoCancellation':
        _events.add(const AudioNoEchoCancellation());
      case 'failed':
        _events.add(AudioFailed('${raw['message'] ?? 'Audio stopped.'}'));
    }
  }

  static AudioRoute _route(Object? raw) => switch (raw) {
    'speaker' => AudioRoute.speaker,
    'receiver' => AudioRoute.receiver,
    'bluetooth' => AudioRoute.bluetooth,
    'headphones' => AudioRoute.headphones,
    _ => AudioRoute.unknown,
  };

  @override
  Future<void> play(Uint8List pcm24k) => _call('play', pcm24k);

  @override
  Future<void> flush() => _call('flush');

  @override
  Future<void> setSpeaker(bool on) => _call('speaker', on);

  @override
  Future<void> stop() async {
    await _call('stop');
    await _native?.cancel();
    _native = null;
  }

  @override
  Future<void> openSettings() => _call('openSettings');

  Future<void> _call(String method, [Object? args]) async {
    try {
      await _methods.invokeMethod<void>(method, args);
    } on PlatformException catch (e) {
      debugPrint('[voice] $method failed: ${e.code}');
    } on MissingPluginException {
      // No native side (tests, or a platform without one).
    }
  }
}

/// Makes the [VoiceAudio] for a conversation. Tests override it with a fake.
final voiceAudioProvider = Provider<VoiceAudio Function()>((ref) {
  if (kIsWeb || !(Platform.isIOS || Platform.isAndroid)) return _UnsupportedAudio.new;
  return PlatformVoiceAudio.new;
});

/// A platform with no microphone path (desktop test runs).
class _UnsupportedAudio implements VoiceAudio {
  @override
  Future<bool> requestPermission() async => false;
  @override
  Future<void> start() async => throw StateError('No microphone on this device.');
  @override
  Stream<Uint8List> get frames => const Stream.empty();
  @override
  Stream<AudioEvent> get events => const Stream.empty();
  @override
  Future<void> play(Uint8List pcm24k) async {}
  @override
  Future<void> flush() async {}
  @override
  Future<void> setSpeaker(bool on) async {}
  @override
  Future<void> stop() async {}
  @override
  Future<void> openSettings() async {}
}
