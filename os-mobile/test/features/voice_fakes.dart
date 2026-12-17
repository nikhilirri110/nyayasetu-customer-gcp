import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/features/voice/audio_io.dart';
import 'package:councilgpt_os/features/voice/voice_tools.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// A local stand-in for the voice gateway (voice/src/index.ts + session.ts):
/// `/voice/ws?t=<ticket>` with single-use tickets, JSON control frames and
/// binary audio, speaking the exact protocol.
class FakeGateway {
  late HttpServer _server;
  final sockets = <WebSocket>[];

  /// Tickets presented, in order.
  final tickets = <String>[];

  /// What the phone sent: decoded JSON maps, or the bytes of binary frames.
  final received = <Object>[];

  /// Sends `{type:'ready'}` as soon as a socket opens (the model connected).
  bool autoReady = true;

  Future<void> start() async {
    _server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    _server.listen((req) async {
      final t = req.uri.queryParameters['t'] ?? '';
      if (req.uri.path != '/voice/ws' || t.isEmpty || tickets.contains(t)) {
        // Bad, replayed or missing ticket: refused before the upgrade, as the gateway does.
        req.response.statusCode = HttpStatus.unauthorized;
        await req.response.close();
        return;
      }
      tickets.add(t);
      final ws = await WebSocketTransformer.upgrade(req);
      sockets.add(ws);
      ws.listen((d) => received.add(d is String ? jsonDecode(d) as Object : Uint8List.fromList(d as List<int>)), onError: (_) {});
      if (autoReady) ws.add(jsonEncode({'type': 'ready'}));
    });
  }

  String get url => 'ws://127.0.0.1:${_server.port}/voice/ws';

  void send(Map<String, Object?> message) => sockets.last.add(jsonEncode(message));

  void sendAudio(Uint8List pcm) => sockets.last.add(pcm);

  /// The JSON messages the phone sent of [type].
  List<Map<String, Object?>> sent(String type) => [
    for (final m in received)
      if (m is Map && m['type'] == type) Map<String, Object?>.from(m),
  ];

  List<Uint8List> get audioFrames => [for (final m in received) if (m is Uint8List) m];

  Future<void> close() async {
    for (final s in sockets) {
      try {
        await s.close();
      } catch (_) {}
    }
    await _server.close(force: true);
  }
}

/// A microphone and speaker that only remember what was asked of them.
class FakeAudio implements VoiceAudio {
  FakeAudio({this.allow = true, this.failStart = false});

  bool allow;
  bool failStart;
  bool started = false;
  bool stopped = false;
  int flushes = 0;
  int settingsOpened = 0;
  bool? speaker;
  final played = <Uint8List>[];
  final _frames = StreamController<Uint8List>.broadcast();
  final _events = StreamController<AudioEvent>.broadcast();

  /// The microphone hears [pcm].
  void hear(Uint8List pcm) => _frames.add(pcm);

  void emit(AudioEvent e) => _events.add(e);

  @override
  Future<bool> requestPermission() async => allow;

  @override
  Future<void> start() async {
    if (failStart) throw StateError('no mic');
    started = true;
    stopped = false;
  }

  @override
  Stream<Uint8List> get frames => _frames.stream;

  @override
  Stream<AudioEvent> get events => _events.stream;

  @override
  Future<void> play(Uint8List pcm24k) async => played.add(pcm24k);

  @override
  Future<void> flush() async => flushes++;

  /// The route the phone reports after a speaker change (a headset wins), if set.
  AudioRoute? routeAfterSpeaker;

  @override
  Future<void> setSpeaker(bool on) async {
    speaker = on;
    final route = routeAfterSpeaker;
    if (route != null) _events.add(AudioRouteChanged(route));
  }

  @override
  Future<void> stop() async {
    stopped = true;
    started = false;
  }

  @override
  Future<void> openSettings() async => settingsOpened++;
}

/// One request to `/api/os/*` as the server saw it.
typedef SeenRequest = ({String method, String path, Object? json});

/// An [OsApi] whose server is [respond]; every request lands in [seen].
OsApi fakeApi(List<SeenRequest> seen, Future<(int, Object)> Function(SeenRequest r) respond) => OsApi(
  baseUrl: 'https://site.test',
  client: MockClient((req) async {
    final isJson = (req.headers['content-type'] ?? '').contains('json');
    final r = (method: req.method, path: req.url.path, json: isJson && req.body.isNotEmpty ? jsonDecode(req.body) : null);
    seen.add(r);
    final (status, body) = await respond(r);
    return http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});
  }),
  token: () => 't',
  refresh: () async => true,
  onSignedOut: () {},
);

/// The app as the tools see it, from memory.
class FakeHost implements VoiceToolHost {
  FakeHost({this.api, List<VoiceMatter>? matters, this.here = '/today'}) : matters = matters ?? const [];

  final OsApi? api;
  String here;
  final opened = <String>[];
  final fileRequests = <String>[];
  int ended = 0;
  VoiceForm? formOnScreen;

  @override
  final List<VoiceMatter> matters;

  @override
  String get location => here;

  @override
  void open(String location) {
    opened.add(location);
    here = location;
  }

  @override
  Future<List<VoiceMatter>> searchMatters(String key) async => const [];

  @override
  Future<VoiceMatter?> matterById(String id) async => matters.where((m) => m.id == id).firstOrNull;

  @override
  Future<List<VoiceDoc>> documents(String matterId, {required bool documents, required bool workProducts}) async => const [];

  @override
  List<({String title, String matter})> get pendingApprovals => const [];

  @override
  Future<Object?> post(String path, Object body, {Duration? timeout}) => api!.post<Object?>(path, body, timeout: timeout);

  @override
  VoiceForm? get form => formOnScreen;

  @override
  Future<VoiceForm?> waitForForm() async => formOnScreen;

  @override
  VoiceMatter? get lastOpened => null;

  @override
  void requestDocuments(String purpose, VoiceMatter? matter) => fileRequests.add(purpose);

  @override
  void endConversation() => ended++;

  @override
  DateTime lastUserAt = DateTime.fromMillisecondsSinceEpoch(0);
}

/// Waits (in real time) until [done] holds.
Future<void> until(bool Function() done, {Duration timeout = const Duration(seconds: 5), String? what}) async {
  final end = DateTime.now().add(timeout);
  while (!done()) {
    if (DateTime.now().isAfter(end)) throw TimeoutException('timed out waiting${what == null ? '' : ' for $what'}');
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
}
