import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/foundation.dart';

// The Lisa voice gateway's wire protocol (voice/src/session.ts), as the web's
// use-lisa-voice.ts speaks it.
//
// Phone -> gateway: binary = microphone PCM16 16 kHz mono, at most 32 KB a
// frame (the gateway drops anything larger); JSON
//   {type:'text', text} | {type:'image', data} | {type:'context', text}
//   {type:'history', text} | {type:'note', text}
//   {type:'tool_result', id, name, response} | {type:'end'}
// Gateway -> phone: binary = Lisa's speech PCM16 24 kHz mono; JSON
//   {type:'ready'} | {type:'transcript', role, text} | {type:'interrupted'}
//   {type:'turn_complete'} | {type:'tool_call', id, name, args}
//   {type:'tool_cancel', ids} | {type:'mode', mode} | {type:'reconnecting'}
//   {type:'error', message} | {type:'ended', reason}

/// Microphone audio the gateway takes: 16 kHz, mono, 16-bit little endian.
const int voiceInRate = 16000;

/// Lisa's speech: 24 kHz, mono, 16-bit little endian.
const int voiceOutRate = 24000;

/// One frame of microphone audio: 100 ms, as the web sends it (3200 bytes).
const int voiceFrameBytes = voiceInRate ~/ 10 * 2;

/// The gateway drops a binary frame over this (one second of audio).
const int voiceMaxFrameBytes = 32000;

/// The largest image (base64 characters) the gateway passes on.
const int voiceMaxImageChars = 700000;

/// What a tool call came to, as the gateway expects it in `tool_result`.
@immutable
class ToolReply {
  const ToolReply.ok(this.message, {this.open}) : status = 'ok', retryable = false;
  const ToolReply.error(this.message, {this.retryable = false}) : status = 'error', open = null;

  /// The server's own reply (`POST /voice/tool`): `{status, message, retryable?, open?}`.
  factory ToolReply.fromJson(Object? raw) {
    if (raw is! Map) return const ToolReply.error('No answer came back.', retryable: true);
    final message = raw['message'] is String ? raw['message'] as String : '';
    final open = raw['open'] is String ? raw['open'] as String : null;
    if (raw['status'] == 'error') return ToolReply.error(message, retryable: raw['retryable'] == true);
    return ToolReply.ok(message, open: open);
  }

  final String status;
  final String message;
  final bool retryable;

  /// A page the server asks the app to show (for example the mailbox connect screen).
  final String? open;

  bool get ok => status == 'ok';

  ToolReply withMessage(String m) => ok ? ToolReply.ok(m, open: open) : ToolReply.error(m, retryable: retryable);

  Map<String, Object?> toJson() => {'status': status, 'message': message, 'retryable': retryable, 'open': ?open};

  @override
  String toString() => 'ToolReply($status, $message)';
}

/// Messages the phone sends, as JSON text frames.
abstract final class VoiceOut {
  static String text(String text) => jsonEncode({'type': 'text', 'text': text});

  /// A photo for Lisa to see: base64 JPEG.
  static String image(String base64Jpeg) => jsonEncode({'type': 'image', 'data': base64Jpeg});

  /// Silent screen state: Lisa knows it, it does not make her speak.
  static String context(String text) => jsonEncode({'type': 'context', 'text': text});

  /// A recap of the previous conversation, sent once, silently.
  static String history(String text) => jsonEncode({'type': 'history', 'text': text});

  /// Something that just finished ("the lawyer added 2 files"); Lisa responds to it.
  static String note(String text) => jsonEncode({'type': 'note', 'text': text});

  static String toolResult(String id, String name, ToolReply reply) =>
      jsonEncode({'type': 'tool_result', 'id': id, 'name': name, 'response': reply.toJson()});

  static String end() => jsonEncode({'type': 'end'});
}

enum VoiceRole { user, lisa }

/// One message from the gateway.
sealed class VoiceEvent {
  const VoiceEvent();

  /// Reads a JSON text frame; null for anything that is not one of ours.
  static VoiceEvent? decode(String raw) {
    Object? m;
    try {
      m = jsonDecode(raw);
    } catch (_) {
      return null;
    }
    if (m is! Map) return null;
    String str(Object? v) => v is String ? v : (v == null ? '' : '$v');
    return switch (m['type']) {
      'ready' => const VoiceReady(),
      'transcript' => VoiceTranscript(m['role'] == 'user' ? VoiceRole.user : VoiceRole.lisa, str(m['text'])),
      'interrupted' => const VoiceInterrupted(),
      'turn_complete' => const VoiceTurnComplete(),
      'tool_call' => VoiceToolCall(str(m['id']), str(m['name']), m['args'] is Map ? Map<String, Object?>.from(m['args'] as Map) : const {}),
      'tool_cancel' => VoiceToolCancel([for (final id in m['ids'] is List ? m['ids'] as List : const []) str(id)]),
      'mode' => VoiceModeChange(textReplies: m['mode'] == 'text'),
      'reconnecting' => const VoiceReconnecting(),
      'error' => VoiceServerError(str(m['message']).isEmpty ? 'Voice error' : str(m['message'])),
      'ended' => VoiceEnded(str(m['reason'])),
      _ => null,
    };
  }
}

/// The voice model is connected: the microphone may start.
class VoiceReady extends VoiceEvent {
  const VoiceReady();
}

/// Words heard from the lawyer or said by Lisa, a piece at a time.
class VoiceTranscript extends VoiceEvent {
  const VoiceTranscript(this.role, this.text);
  final VoiceRole role;
  final String text;
}

/// The lawyer spoke over Lisa: stop her at once.
class VoiceInterrupted extends VoiceEvent {
  const VoiceInterrupted();
}

class VoiceTurnComplete extends VoiceEvent {
  const VoiceTurnComplete();
}

class VoiceToolCall extends VoiceEvent {
  const VoiceToolCall(this.id, this.name, this.args);
  final String id;
  final String name;
  final Map<String, Object?> args;
}

/// The model gave up on these calls: their answers would go nowhere.
class VoiceToolCancel extends VoiceEvent {
  const VoiceToolCancel(this.ids);
  final List<String> ids;
}

/// Lisa answers in the mode the lawyer used last: speech, or text.
class VoiceModeChange extends VoiceEvent {
  const VoiceModeChange({required this.textReplies});
  final bool textReplies;
}

/// The gateway is opening a fresh model session (about every ten minutes).
class VoiceReconnecting extends VoiceEvent {
  const VoiceReconnecting();
}

class VoiceServerError extends VoiceEvent {
  const VoiceServerError(this.message);
  final String message;
}

/// The gateway ended the session: `idle`, `time_limit`, `user_ended`, ...
class VoiceEnded extends VoiceEvent {
  const VoiceEnded(this.reason);
  final String reason;
}

/// Drops the model's non-speech markers (`<no speech>`, `{pause}`) from a transcript piece.
String cleanTranscript(String text) => text.replaceAll(RegExp(r'<[^<>]{1,24}>|\{[a-z _-]{1,24}\}', caseSensitive: false), '');

/// The socket address for a session: the gateway URL from `POST /voice/session`
/// (absolute `ws://`/`wss://`, or a path such as `/voice/ws` on the site) with
/// the ticket. A path takes the site's scheme: `wss` on `https`.
Uri voiceSocketUri(String siteBaseUrl, String url, String ticket) {
  final Uri base;
  if (RegExp(r'^wss?://', caseSensitive: false).hasMatch(url)) {
    base = Uri.parse(url);
  } else {
    final site = Uri.parse(siteBaseUrl);
    final resolved = site.resolve(url);
    base = resolved.replace(scheme: site.scheme == 'https' ? 'wss' : 'ws');
  }
  return base.replace(queryParameters: {...base.queryParameters, 't': ticket});
}

/// Cuts the microphone stream into 100 ms frames ([voiceFrameBytes]), whatever
/// size the pieces arrive in. Never emits a frame over [voiceMaxFrameBytes],
/// and never splits a 16-bit sample.
class PcmFramer {
  PcmFramer({this.frameBytes = voiceFrameBytes}) : assert(frameBytes > 0 && frameBytes.isEven && frameBytes <= voiceMaxFrameBytes);

  final int frameBytes;
  final _pending = BytesBuilder(copy: true);

  /// The whole frames [chunk] completes; the rest waits for the next piece.
  List<Uint8List> add(Uint8List chunk) {
    _pending.add(chunk);
    if (_pending.length < frameBytes) return const [];
    final all = _pending.takeBytes();
    final out = <Uint8List>[];
    var at = 0;
    while (all.length - at >= frameBytes) {
      out.add(Uint8List.sublistView(all, at, at + frameBytes));
      at += frameBytes;
    }
    if (at < all.length) _pending.add(Uint8List.sublistView(all, at));
    return out;
  }

  void reset() => _pending.clear();
}

/// The loudness of a PCM16 piece, 0 to 1 (the web's `rms * 10`, clamped), for the orb.
double pcmLevel(Uint8List pcm16) {
  final n = pcm16.length ~/ 2;
  if (n == 0) return 0;
  final data = ByteData.sublistView(pcm16);
  var energy = 0.0;
  for (var i = 0; i < n; i++) {
    final v = data.getInt16(i * 2, Endian.little) / 32768.0;
    energy += v * v;
  }
  return math.min(1, math.sqrt(energy / n) * 10);
}

/// How long a piece of Lisa's speech plays.
Duration speechDuration(int bytes) => Duration(microseconds: (bytes ~/ 2) * 1000000 ~/ voiceOutRate);

/// The soft two-note chime (C5 then E5) played while a tool call is open,
/// as PCM16 24 kHz mono: the web's `SpeechPlayer.chime` pair, quiet (peak
/// 0.045) with a fast rise and a long fade.
final Uint8List waitingChime = _chime();

Uint8List _chime() {
  const rate = voiceOutRate;
  final n = (rate * 0.70).round();
  final out = ByteData(n * 2);
  double note(double t, double start, double freq) {
    final u = t - start;
    if (u < 0 || u > 0.5) return 0;
    // Exponential rise to 0.045 in 20 ms, then down to silence by 450 ms.
    final env = u < 0.02 ? 0.0001 * math.pow(450, u / 0.02) : 0.045 * math.pow(0.0001 / 0.045, (u - 0.02) / 0.43);
    return env * math.sin(2 * math.pi * freq * u);
  }

  for (var i = 0; i < n; i++) {
    final t = i / rate;
    final v = note(t, 0.02, 523.25) + note(t, 0.18, 659.25);
    out.setInt16(i * 2, (v.clamp(-1.0, 1.0) * 32767).round(), Endian.little);
  }
  return out.buffer.asUint8List();
}
