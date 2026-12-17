import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../../core/api/api_client.dart';
import '../../core/api/api_error.dart';
import '../../core/terms.dart';
import 'audio_io.dart';
import 'voice_protocol.dart';

/// Where a conversation with Lisa stands.
enum VoiceStatus { idle, connecting, listening, thinking, speaking, reconnecting, ended, error }

/// One line of the live transcript.
@immutable
class VoiceLine {
  const VoiceLine(this.id, this.role, this.text);

  final int id;

  /// `user`, `lisa`, `tool` (what Lisa did, such as "Opening the page") or
  /// `divider` (where a new conversation starts).
  final VoiceLineRole role;
  final String text;

  VoiceLine withText(String t) => VoiceLine(id, role, t);
}

enum VoiceLineRole { user, lisa, tool, divider }

/// Runs one tool call as the signed-in lawyer.
typedef VoiceToolRun = Future<ToolReply> Function(String name, Map<String, Object?> args);

/// Opens the socket to the gateway.
typedef VoiceSocketConnector = Future<WebSocket> Function(Uri uri);

Future<WebSocket> _defaultConnect(Uri uri) async {
  final ws = await WebSocket.connect(uri.toString()).timeout(const Duration(seconds: 15));
  // A phone moving between networks can leave a socket open on our side and
  // gone on the other: pings find that out within half a minute.
  ws.pingInterval = const Duration(seconds: 15);
  return ws;
}

/// What the screen shows while Lisa works on a tool call.
Map<String, String> get voiceToolLabels => <String, String>{
  'navigate': 'Opening the page',
  'open_document': 'Opening the document',
  'open_new_matter': 'Opening a new ${terms.matter}',
  'fill_new_matter': 'Filling the form',
  'new_matter_step': 'Moving through the form',
  'submit_new_matter': 'Opening the ${terms.matter}',
  'request_documents': 'Asking for documents',
  'list_matters': 'Checking your ${terms.matters}',
  'get_matter': 'Reading the ${terms.matter}',
  'list_issues': 'Reading the issues',
  'ask_lisa': 'Asking Lisa',
  'build_graph': 'Building the knowledge graph',
  'schedule_call': 'Booking the call',
  'call_when_ready': 'Booking the call back',
  'browse_web': "Opening Lisa's browser",
  'start_objective': 'Giving Lisa the objective',
  'pending_approvals': 'Checking approvals',
  'my_calendar': 'Checking your calendar',
  'next_hearing': 'Checking hearings',
  'my_tasks': 'Checking your tasks',
  'get_brief': 'Reading your brief',
  'my_email': 'Checking your email',
  'add_hearing_note': 'Saving the hearing note',
  'end_conversation': 'Ending',
};

const micRefusedVoiceMessage = 'CouncilGPT cannot use the microphone. Allow it in Settings, under CouncilGPT, to talk with Lisa.';
const micFailedVoiceMessage = 'The microphone could not start. Try again.';
const interruptedVoiceMessage = 'Lisa stopped because a call or another app took the microphone. Tap Talk again when you are ready.';
const droppedVoiceMessage = 'The connection to Lisa dropped. Check your signal and tap Talk again.';
const unreachableVoiceMessage = 'Could not reach Lisa. Check your connection and try again.';

/// One conversation with Lisa at a time, as the web's `useLisaVoice`: the
/// ticket (`POST /voice/session`), the socket to the gateway, the microphone,
/// Lisa's voice, the transcript and the tool calls.
///
/// Unlike the web, a dropped socket (a phone changing networks) is not the
/// end: the session asks for a fresh ticket (they are single use) and opens a
/// new socket, up to [maxReconnects] times, and the new gateway session gets a
/// short recap of what was said.
class VoiceSession extends ChangeNotifier {
  VoiceSession({
    required this.api,
    required this.siteBaseUrl,
    required this.audio,
    required this.runTool,
    VoiceSocketConnector? connect,
    this.onTurnComplete,
    this.maxReconnects = 3,
    this.reconnectDelay = const Duration(seconds: 1),
    this.stableAfter = const Duration(minutes: 1),
    this.waitingToneFirst = const Duration(milliseconds: 1200),
    this.waitingToneEvery = const Duration(milliseconds: 2600),
    List<VoiceLine> lines = const [],
  }) : _connect = connect ?? _defaultConnect,
       _lines = [...lines],
       _seq = lines.fold(0, (m, l) => math.max(m, l.id));

  final OsApi api;
  final String siteBaseUrl;
  final VoiceAudio audio;
  final VoiceToolRun runTool;
  final VoiceSocketConnector _connect;
  final VoidCallback? onTurnComplete;
  final int maxReconnects;

  /// Before the first retry; doubled for each one after.
  final Duration reconnectDelay;

  /// A connection that held this long gets its retries back when it drops.
  final Duration stableAfter;

  /// The waiting chime: first after this, then every [waitingToneEvery].
  final Duration waitingToneFirst;
  final Duration waitingToneEvery;

  bool _noEchoCancellation = false;

  /// The phone could not turn on echo cancellation: the screen suggests headphones.
  bool get noEchoCancellation => _noEchoCancellation;

  static const maxLines = 120;

  VoiceStatus _status = VoiceStatus.idle;
  VoiceStatus get status => _status;

  String? _error;

  /// What went wrong or why it ended, in plain words.
  String? get error => _error;

  /// The microphone was refused: the screen offers Settings.
  bool _micRefused = false;
  bool get micRefused => _micRefused;

  String? _activity;

  /// What Lisa is doing right now ("Checking your matters"), while a tool runs.
  String? get activity => _activity;

  bool _muted = false;
  bool get muted => _muted;

  bool _textReplies = false;

  /// Lisa answers in text (the lawyer typed last) rather than aloud.
  bool get textReplies => _textReplies;

  AudioRoute _route = AudioRoute.speaker;
  AudioRoute get route => _route;

  final List<VoiceLine> _lines;
  List<VoiceLine> get lines => List.unmodifiable(_lines);
  int _seq;

  /// Microphone and speech loudness, 0 to 1, for the orb (they change many times a second).
  final micLevel = ValueNotifier<double>(0);
  final outLevel = ValueNotifier<double>(0);

  /// When the lawyer last said or typed something (the new-matter confirmation gate reads it).
  DateTime lastUserAt = DateTime.fromMillisecondsSinceEpoch(0);

  bool get live => _status == VoiceStatus.listening || _status == VoiceStatus.thinking || _status == VoiceStatus.speaking;

  /// A conversation is under way or starting: the microphone is Lisa's.
  bool get active => live || _status == VoiceStatus.connecting || _status == VoiceStatus.reconnecting;

  WebSocket? _ws;
  StreamSubscription<Object?>? _wsSub;
  StreamSubscription<Uint8List>? _micSub;
  StreamSubscription<AudioEvent>? _audioSub;
  bool _audioOn = false;
  bool _ready = false;
  final _framer = PcmFramer();
  final _openCalls = <String>{};
  bool _sealed = false;
  int _generation = 0;
  int _reconnects = 0;
  String _page = 'Today';
  String _language = 'auto';
  String? _history;
  DateTime _playUntil = DateTime.fromMillisecondsSinceEpoch(0);
  Timer? _speakingTimer;
  Timer? _waitTimer;
  DateTime? _readyAt;
  bool _disposed = false;

  void _set(VoiceStatus s) {
    if (_status == s) return;
    _status = s;
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  // ---------------------------------------------------------------- starting

  /// Starts a conversation. [page] is what the lawyer is looking at ("Matter",
  /// "Today"); [history] a recap of the last conversation, if recent.
  Future<void> start({required String page, String language = 'auto', String? history}) async {
    if (active) return;
    _generation++;
    _page = page;
    _language = language;
    _history = history;
    _error = null;
    _micRefused = false;
    _muted = false;
    _textReplies = false;
    _noEchoCancellation = false;
    _reconnects = 0;
    _openCalls.clear();
    _activity = null;
    if (_lines.any((l) => l.role != VoiceLineRole.divider)) {
      if (_lines.last.role == VoiceLineRole.divider) _lines.removeLast();
      _addLine(VoiceLineRole.divider, 'New conversation, ${_clock(DateTime.now())}');
    }
    _sealed = true;
    _set(VoiceStatus.connecting);

    final gen = _generation;
    final bool allowed;
    try {
      allowed = await audio.requestPermission();
    } catch (_) {
      return _fail(micFailedVoiceMessage);
    }
    // Ended while the permission prompt was up.
    if (gen != _generation) return;
    if (!allowed) {
      _micRefused = true;
      return _fail(micRefusedVoiceMessage);
    }
    final opened = await _open(gen);
    if (gen != _generation) return;
    if (opened != null) {
      await _teardown();
      _fail(opened);
    }
  }

  /// Asks for a ticket and opens the socket. The reason it could not, or null.
  Future<String?> _open(int gen) async {
    final String url;
    final String ticket;
    try {
      final res = await api.post<Object?>('/voice/session', {'language': _language, 'page': _page});
      if (res is! Map || res['ticket'] is! String || res['url'] is! String) return unreachableVoiceMessage;
      url = res['url'] as String;
      ticket = res['ticket'] as String;
    } on ApiError catch (e) {
      return e.kind == ApiErrorKind.network ? unreachableVoiceMessage : e.message;
    } catch (_) {
      return unreachableVoiceMessage;
    }
    if (gen != _generation) return null;
    final WebSocket ws;
    try {
      ws = await _connect(voiceSocketUri(siteBaseUrl, url, ticket));
    } catch (_) {
      return unreachableVoiceMessage;
    }
    if (gen != _generation || !active) {
      unawaited(ws.close(1000));
      return null;
    }
    _ws = ws;
    _ready = false;
    _wsSub = ws.listen(
      (data) => _onMessage(ws, data),
      onDone: () => _onClosed(ws),
      onError: (_) {},
      cancelOnError: false,
    );
    return null;
  }

  // ---------------------------------------------------------------- the socket

  void _send(Object frame) {
    final ws = _ws;
    if (ws == null || ws.readyState != WebSocket.open) return;
    ws.add(frame);
  }

  Future<void> _onMessage(WebSocket ws, Object? data) async {
    if (ws != _ws) return;
    if (data is List<int>) {
      final pcm = data is Uint8List ? data : Uint8List.fromList(data);
      if (pcm.isEmpty) return;
      _playSpeech(pcm);
      return;
    }
    if (data is! String) return;
    final event = VoiceEvent.decode(data);
    switch (event) {
      case null:
        return;
      case VoiceReady():
        await _onReady(ws);
      case VoiceTranscript(:final role, :final text):
        final t = cleanTranscript(text);
        if (t.trim().isNotEmpty || RegExp(r'\s').hasMatch(t)) _append(role == VoiceRole.user ? VoiceLineRole.user : VoiceLineRole.lisa, t);
      case VoiceInterrupted():
        await _flushSpeech();
        onTurnComplete?.call();
        _sealed = true;
        _set(VoiceStatus.listening);
      case VoiceTurnComplete():
        onTurnComplete?.call();
        _sealed = true;
        // "Let me check" ends a turn while the tool still runs: keep showing the work.
        if (_openCalls.isNotEmpty) return;
        _activity = null;
        _set(_speaking ? VoiceStatus.speaking : VoiceStatus.listening);
        _notify();
      case VoiceReconnecting():
        _activity = 'Reconnecting';
        _notify();
      case VoiceToolCancel(:final ids):
        _openCalls.removeAll(ids);
        _settleTone();
        if (_openCalls.isEmpty) {
          _activity = null;
          if (_status == VoiceStatus.thinking) _set(VoiceStatus.listening);
        }
        _notify();
      case VoiceModeChange(:final textReplies):
        _textReplies = textReplies;
        _notify();
      case VoiceToolCall():
        await _onToolCall(ws, event);
      case VoiceEnded(:final reason):
        await _teardown();
        _error = switch (reason) {
          'idle' => 'Ended after a quiet spell.',
          'time_limit' => 'Voice sessions end after 20 minutes. Start a new one any time.',
          'reconnect_limit' || 'connect_failed' => 'Lisa lost the line to the voice service. Tap Talk again.',
          _ => null,
        };
        _set(VoiceStatus.ended);
        _notify();
      case VoiceServerError(:final message):
        _openCalls.clear();
        _error = message;
        _notify();
    }
  }

  Future<void> _onReady(WebSocket ws) async {
    _ready = true;
    _activity = null;
    _readyAt = DateTime.now();
    final reconnected = _status == VoiceStatus.reconnecting;
    _set(VoiceStatus.listening);
    final recap = reconnected ? _recap() : _history;
    if (recap != null && recap.isNotEmpty) _send(VoiceOut.history(recap));
    if (_audioOn) return;
    try {
      _audioSub ??= audio.events.listen(_onAudioEvent);
      await audio.start();
      _audioOn = true;
      _framer.reset();
      _micSub = audio.frames.listen(_onMic);
    } catch (_) {
      if (ws != _ws) return;
      await _end(micFailedVoiceMessage, VoiceStatus.error);
    }
  }

  /// What was said lately, for a fresh gateway session after a dropped socket.
  String? _recap() {
    // Only this conversation's lines (after the last divider); the one before it rides along as history.
    final from = _lines.lastIndexWhere((l) => l.role == VoiceLineRole.divider) + 1;
    final said = _lines.skip(from).where((l) => (l.role == VoiceLineRole.user || l.role == VoiceLineRole.lisa) && l.text.trim().isNotEmpty).toList();
    if (said.isEmpty) return _history;
    final recent = said.sublist(math.max(0, said.length - 8));
    final text = recent.map((l) => '${l.role == VoiceLineRole.user ? 'Lawyer' : 'Lisa'}: ${_clip(l.text.trim(), 300)}').join('\n');
    final earlier = _history == null || _history!.isEmpty ? '' : '${_clip(_history!, 700)}\n\n';
    return '${earlier}Moments ago, before the connection dropped, on the $_page page:\n$text';
  }

  void _onMic(Uint8List piece) {
    for (final frame in _framer.add(piece)) {
      final level = pcmLevel(frame);
      micLevel.value = micLevel.value * 0.6 + (_muted ? 0 : level) * 0.4;
      if (!_ready) continue;
      // Muted still sends silence, as the web does: the gateway hears a quiet room, not a hang.
      _send(_muted ? Uint8List(frame.length) : frame);
    }
  }

  void _onAudioEvent(AudioEvent e) {
    switch (e) {
      case AudioInterrupted():
        // A phone call or Siri: end cleanly and give the microphone back.
        if (active) unawaited(_end(interruptedVoiceMessage, VoiceStatus.ended));
      case AudioRouteChanged(:final route):
        _route = route;
        _notify();
      case AudioNoEchoCancellation():
        _noEchoCancellation = true;
        _notify();
      case AudioFailed():
        if (active) unawaited(_end(micFailedVoiceMessage, VoiceStatus.error));
    }
  }

  Future<void> _onToolCall(WebSocket ws, VoiceToolCall call) async {
    _set(VoiceStatus.thinking);
    _activity = voiceToolLabels[call.name] ?? 'Working';
    _openCalls.add(call.id);
    _settleTone();
    _notify();
    ToolReply reply;
    try {
      reply = await runTool(call.name, call.args);
    } catch (e) {
      reply = ToolReply.error(e is ApiError ? e.message : 'That did not work.', retryable: true);
    }
    final stillOpen = _openCalls.remove(call.id);
    _settleTone();
    if (_openCalls.isEmpty) {
      _activity = null;
      if (_status == VoiceStatus.thinking) _set(VoiceStatus.listening);
    }
    _notify();
    // Cancelled, or the conversation moved on (a new socket never saw this call).
    if (!stillOpen || ws != _ws) return;
    if (call.name != 'end_conversation') _addLine(VoiceLineRole.tool, voiceToolLabels[call.name] ?? call.name);
    _sealed = true;
    _send(VoiceOut.toolResult(call.id, call.name, reply));
  }

  void _onClosed(WebSocket ws) {
    if (ws != _ws) return;
    final code = ws.closeCode;
    _ws = null;
    _ready = false;
    unawaited(_wsSub?.cancel());
    _wsSub = null;
    if (!active) return;
    if (code == 1000) {
      unawaited(_teardown().then((_) => _set(VoiceStatus.ended)));
      return;
    }
    unawaited(_reconnect());
  }

  /// The socket dropped: a fresh ticket and a new socket, a few times, then give up.
  Future<void> _reconnect() async {
    final gen = _generation;
    // Lisa's queued words and open calls belong to the old session.
    await _flushSpeech();
    _openCalls.clear();
    _settleTone();
    _activity = 'Reconnecting';
    _set(VoiceStatus.reconnecting);
    _notify();
    // A line that held for a while has earned its retries back.
    final readyAt = _readyAt;
    if (readyAt != null && DateTime.now().difference(readyAt) >= stableAfter) _reconnects = 0;
    while (_reconnects < maxReconnects) {
      final wait = reconnectDelay * math.pow(2, _reconnects).toInt();
      _reconnects++;
      await Future<void>.delayed(wait);
      if (gen != _generation || _status != VoiceStatus.reconnecting) return;
      final failed = await _open(gen);
      if (gen != _generation) return;
      if (failed == null && _ws != null) return; // ready arrives on the new socket
    }
    if (gen != _generation) return;
    await _end(droppedVoiceMessage, VoiceStatus.error, sendEnd: false);
  }

  // ---------------------------------------------------------------- speech out

  bool get _speaking => DateTime.now().isBefore(_playUntil);

  void _playSpeech(Uint8List pcm) {
    unawaited(audio.play(pcm));
    final now = DateTime.now();
    _playUntil = (_playUntil.isAfter(now) ? _playUntil : now).add(speechDuration(pcm.length));
    outLevel.value = math.max(outLevel.value * 0.5, pcmLevel(pcm) * 0.6);
    if (_status != VoiceStatus.speaking && _status != VoiceStatus.reconnecting) _set(VoiceStatus.speaking);
    // Keep the status honest while Lisa talks.
    _speakingTimer ??= Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (_speaking) {
        outLevel.value *= 0.85;
        return;
      }
      outLevel.value = 0;
      _speakingTimer?.cancel();
      _speakingTimer = null;
      if (_status == VoiceStatus.speaking) _set(VoiceStatus.listening);
    });
  }

  Future<void> _flushSpeech() async {
    _playUntil = DateTime.fromMillisecondsSinceEpoch(0);
    outLevel.value = 0;
    if (_audioOn) await audio.flush();
  }

  /// A soft two-note chime every few seconds while a tool call is open, so
  /// silence never sounds like a hang (the web's `SpeechPlayer.setWaiting`).
  /// Never over Lisa's speech, and kept out of the orb's level.
  void _settleTone() {
    if (_openCalls.isEmpty || !live) {
      _waitTimer?.cancel();
      _waitTimer = null;
      return;
    }
    if (_waitTimer != null) return;
    void tick() {
      if (_openCalls.isEmpty || !live) {
        _waitTimer = null;
        return;
      }
      if (_audioOn && !_speaking) unawaited(audio.play(waitingChime));
      _waitTimer = Timer(waitingToneEvery, tick);
    }

    _waitTimer = Timer(waitingToneFirst, tick);
  }

  // ---------------------------------------------------------------- what the lawyer does

  void setMuted(bool v) {
    _muted = v;
    if (v) micLevel.value = 0;
    _notify();
  }

  /// Speaker or earpiece. Shown at once; the phone's own route event, which
  /// follows (a headset may win), has the last word.
  Future<void> setSpeaker(bool on) async {
    _route = on ? AudioRoute.speaker : AudioRoute.receiver;
    _notify();
    await audio.setSpeaker(on);
  }

  /// Something the lawyer typed or tapped (a suggestion).
  void say(String text) {
    _sealed = true;
    _append(VoiceLineRole.user, text);
    _sealed = true;
    _set(VoiceStatus.thinking);
    _send(VoiceOut.text(text));
  }

  void note(String text) => _send(VoiceOut.note(text));

  /// Silent screen state.
  void context(String text) => _send(VoiceOut.context(text));

  void image(String base64Jpeg) => _send(VoiceOut.image(base64Jpeg));

  /// Ends the conversation (the lawyer tapped End, or Lisa said goodbye).
  Future<void> stop() async {
    if (!active) return;
    await _end(null, VoiceStatus.ended);
  }

  Future<void> _end(String? message, VoiceStatus status, {bool sendEnd = true}) async {
    _generation++;
    if (sendEnd) _send(VoiceOut.end());
    await _teardown();
    _error = message;
    _set(status);
    _notify();
  }

  void _fail(String message) {
    _error = message;
    _set(VoiceStatus.error);
    _notify();
  }

  Future<void> _teardown() async {
    final ws = _ws;
    _ws = null;
    _ready = false;
    await _wsSub?.cancel();
    _wsSub = null;
    try {
      await ws?.close(1000);
    } catch (_) {}
    await _micSub?.cancel();
    _micSub = null;
    _speakingTimer?.cancel();
    _speakingTimer = null;
    _waitTimer?.cancel();
    _waitTimer = null;
    _playUntil = DateTime.fromMillisecondsSinceEpoch(0);
    _openCalls.clear();
    _activity = null;
    _readyAt = null;
    micLevel.value = 0;
    outLevel.value = 0;
    if (_audioOn) {
      _audioOn = false;
      // Stop alone: after an interruption the engine is already stopped, and
      // nothing may be played or flushed on it then.
      try {
        await audio.stop();
      } catch (_) {}
    }
    await _audioSub?.cancel();
    _audioSub = null;
  }

  // ---------------------------------------------------------------- the transcript

  /// A turn boundary (turn complete, a tool call) starts a new line.
  void _append(VoiceLineRole role, String text) {
    if (role == VoiceLineRole.user) lastUserAt = DateTime.now();
    final brk = _sealed;
    _sealed = false;
    final last = _lines.isEmpty ? null : _lines.last;
    if (!brk && last != null && last.role == role && role != VoiceLineRole.tool) {
      _lines[_lines.length - 1] = last.withText(last.text + text);
    } else {
      _addLine(role, role == VoiceLineRole.tool ? text : text.trimLeft(), notify: false);
    }
    _notify();
  }

  void _addLine(VoiceLineRole role, String text, {bool notify = true}) {
    _lines.add(VoiceLine(++_seq, role, text));
    if (_lines.length > maxLines) _lines.removeRange(0, _lines.length - maxLines);
    if (notify) _notify();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    if (active) _send(VoiceOut.end());
    // The levels go once the microphone has stopped feeding them.
    unawaited(
      _teardown().whenComplete(() {
        micLevel.dispose();
        outLevel.dispose();
      }),
    );
    super.dispose();
  }
}

String _clip(String t, int n) => t.length > n ? t.substring(0, n) : t;

/// "9:05 AM", for the divider between conversations.
String _clock(DateTime t) {
  final h = t.hour % 12 == 0 ? 12 : t.hour % 12;
  return '$h:${t.minute.toString().padLeft(2, '0')} ${t.hour < 12 ? 'AM' : 'PM'}';
}
