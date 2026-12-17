import 'dart:convert';
import 'dart:io';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/mic.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/listening/listening_controller.dart';
import 'package:councilgpt_os/features/listening/listening_outbox.dart';
import 'package:councilgpt_os/features/new_matter/intake_controller.dart' show recorderBackendProvider, recorderTimingProvider;
import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'new_matter_controller_test.dart' show FakeBackend, FakeKeepAlive, Seen;

class FakeSendKeepAlive implements SendKeepAlive {
  final updates = <(bool, bool)>[];

  bool get busy => updates.isNotEmpty && updates.last.$1;
  bool get everFinishing => updates.any((u) => u.$2);

  @override
  Future<void> update({required bool busy, required bool finishing}) async {
    if (updates.isEmpty || updates.last != (busy, finishing)) updates.add((busy, finishing));
  }
}

void main() {
  late Directory tmp;
  late Directory outboxDir;
  late List<Seen> seen;
  late FakeBackend backend;
  late FakeKeepAlive keepAlive;
  late FakeSendKeepAlive sendKeepAlive;

  setUp(() {
    tmp = Directory.systemTemp.createTempSync('listen_test_');
    outboxDir = Directory('${tmp.path}/outbox');
    backend = FakeBackend();
    keepAlive = FakeKeepAlive();
    sendKeepAlive = FakeSendKeepAlive();
    seen = [];
  });
  tearDown(() {
    try {
      tmp.deleteSync(recursive: true);
    } catch (_) {}
  });

  ProviderContainer rig(Future<(int, Object)> Function(Seen s) respond, {String me = 'u1'}) {
    final container = ProviderContainer(
      overrides: [
        outboxRootProvider.overrideWithValue(() async => outboxDir),
        outboxRetryDelaysProvider.overrideWithValue(const [Duration(milliseconds: 30)]),
        sendKeepAliveProvider.overrideWithValue(sendKeepAlive),
        meProvider.overrideWithValue(OsUser(id: me, name: 'Ravi Kumar', role: Role.partner, firm: 'f1')),
        recorderBackendProvider.overrideWithValue(() => backend),
        listeningKeepAliveProvider.overrideWithValue(keepAlive),
        recorderTimingProvider.overrideWithValue(const RecorderTiming(chunk: Duration(milliseconds: 600), tick: Duration(milliseconds: 10))),
        osApiProvider.overrideWithValue(
          OsApi(
            baseUrl: 'https://site.test',
            client: MockClient.streaming((req, stream) async {
              final raw = await stream.toBytes();
              final body = latin1.decode(raw);
              final multipart = (req.headers['content-type'] ?? '').startsWith('multipart/');
              final s = Seen(
                req.method,
                req.url.path,
                multipart ? {for (final m in RegExp(r'form-data; name="([^"]+)"\r\n\r\n([^\r]*)').allMatches(body)) m.group(1)!: m.group(2)!} : const {},
                multipart ? [for (final m in RegExp(r'name="([^"]+)"; filename="([^"]*)"').allMatches(body)) (m.group(1)!, m.group(2)!)] : const [],
                !multipart && raw.isNotEmpty ? jsonDecode(utf8.decode(raw)) : null,
              );
              seen.add(s);
              final (status, json) = await respond(s);
              return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode(json))), status, headers: {'content-type': 'application/json'});
            }),
            token: () => 't',
            refresh: () async => true,
            onSignedOut: () {},
          ),
        ),
      ],
    );
    addTearDown(container.dispose);
    container.listen(listeningProvider, (_, _) {});
    container.listen(listeningOutboxProvider, (_, _) {});
    return container;
  }

  Future<void> until(bool Function() done) async {
    final end = DateTime.now().add(const Duration(seconds: 5));
    while (!done()) {
      if (DateTime.now().isAfter(end)) fail('timed out waiting');
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }
  }

  Future<(int, Object)> server(Seen s) async {
    if (s.path == '/api/os/conversations') return (200, {'id': 'c1'});
    if (s.path == '/api/os/conversations/c1/audio') return (200, {'segments_added': 2});
    if (s.path == '/api/os/conversations/c1/process') return (202, {'ok': true});
    if (s.path == '/api/os/conversations/c1') return (200, {'ok': true});
    return (404, {'error': 'not scripted: ${s.path}'});
  }

  List<Map<String, dynamic>> onDisk() {
    final f = File('${outboxDir.path}/outbox.json');
    if (!f.existsSync()) return const [];
    return [for (final e in jsonDecode(f.readAsStringSync()) as List) e as Map<String, dynamic>];
  }

  List<String> pieceFiles() => outboxDir.existsSync() ? [for (final e in outboxDir.listSync(recursive: true)) if (e.path.endsWith('.m4a')) e.path] : const [];

  test('listening posts pieces in order with seq, the last marked final, then asks Lisa to read it', () async {
    final c = rig(server);
    final listening = c.read(listeningProvider.notifier);
    expect(await listening.start(matter: 'm1'), 'c1');
    final create = seen.first;
    expect(create.path, '/api/os/conversations');
    expect(create.json, {'mode': 'listening', 'matter': 'm1'});
    expect(keepAlive.running, isTrue, reason: 'the phone may be locked while Lisa listens');
    expect(c.read(micOwnerProvider).holder, MicUser.listening);
    expect(pieceFiles().every((p) => p.startsWith(outboxDir.path)), isTrue, reason: 'pieces are written where the outbox keeps them, not the temporary folder');

    await until(() => seen.where((s) => s.path.endsWith('/audio')).length >= 2);
    await Future<void>.delayed(const Duration(milliseconds: 700));
    await listening.stop();
    expect(c.read(listeningProvider).stopped, StopChoice.send);
    await until(() => seen.any((s) => s.path.endsWith('/process')));

    final pieces = seen.where((s) => s.path == '/api/os/conversations/c1/audio').toList();
    expect(pieces.length, greaterThanOrEqualTo(3));
    for (final (i, p) in pieces.indexed) {
      expect(p.fields['seq'], '$i');
      expect(p.files.single.$1, 'audio');
      if (i < pieces.length - 1) expect(p.fields.containsKey('final'), isFalse, reason: 'only the last piece is final');
    }
    expect(seen.last.path, '/api/os/conversations/c1/process', reason: 'Lisa reads it after every piece is in');
    expect(c.read(micOwnerProvider).holder, isNull, reason: 'the microphone is given back');
    expect(keepAlive.running, isFalse);
    await until(() => pieceFiles().isEmpty && c.read(listeningOutboxProvider).entries.isEmpty);
    expect(onDisk(), isEmpty, reason: 'nothing is left in the outbox');
    expect(sendKeepAlive.everFinishing, isTrue, reason: 'after Stop the phone keeps sending in the background');
    await until(() => !sendKeepAlive.busy);
  });

  test('a piece that does not go through stays on disk and is sent again before Lisa reads', () async {
    var down = true;
    final c = rig((s) async {
      if (s.path.endsWith('/audio') && down) return (503, {'error': 'Busy'});
      return server(s);
    });
    final listening = c.read(listeningProvider.notifier);
    await listening.start();
    await Future<void>.delayed(const Duration(milliseconds: 750));
    await listening.stop();
    await until(() => c.read(listeningOutboxProvider).failing.contains('c1'));
    expect(seen.any((s) => s.path.endsWith('/process')), isFalse, reason: 'not while a piece is missing');
    final entry = onDisk().single;
    expect(entry['then'], 'process', reason: 'the choice is kept on disk');
    expect((entry['pieces'] as List), isNotEmpty);
    expect(pieceFiles(), isNotEmpty);
    down = false;
    // Tried again by itself (the next retry), no tap needed.
    await until(() => seen.any((s) => s.path.endsWith('/process')));
    expect(c.read(listeningOutboxProvider).entries, isEmpty);
    expect(c.read(listeningOutboxProvider).failing, isEmpty);
  });

  test('closed before everything was sent: the next launch sends the rest, then asks Lisa to read it', () async {
    var down = true;
    Future<(int, Object)> flaky(Seen s) async {
      if (down && (s.path.endsWith('/audio') || s.path.endsWith('/process'))) return (503, {'error': 'Busy'});
      return server(s);
    }

    final first = rig(flaky);
    final listening = first.read(listeningProvider.notifier);
    await listening.start();
    await Future<void>.delayed(const Duration(milliseconds: 700));
    await listening.stop();
    await until(() => onDisk().isNotEmpty && onDisk().single['ended'] == true && (onDisk().single['pieces'] as List).isNotEmpty);
    final queued = (onDisk().single['pieces'] as List).length;
    // The app is killed (a request already on its way still lands first).
    first.dispose();
    await Future<void>.delayed(const Duration(milliseconds: 150));
    seen.clear();

    down = false;
    final next = rig(flaky);
    // Only the outbox starts at launch (LifecycleHost watches it); nothing is recording.
    await next.read(listeningOutboxProvider.notifier).ready();
    await until(() => seen.any((s) => s.path.endsWith('/process')));
    final sent = seen.where((s) => s.path.endsWith('/audio')).toList();
    expect(sent, hasLength(queued));
    expect(seen.last.path, '/api/os/conversations/c1/process', reason: 'the lawyer already chose Send');
    expect(next.read(listeningOutboxProvider).entries, isEmpty);
    expect(pieceFiles(), isEmpty);
  });

  test('closed while still recording: the pieces go up on the next launch, and nothing more is asked', () async {
    outboxDir.createSync(recursive: true);
    final folder = Directory('${outboxDir.path}/c1')..createSync();
    final piece = File('${folder.path}/piece-0000.m4a')..writeAsBytesSync([1, 2, 3]);
    File('${outboxDir.path}/outbox.json').writeAsStringSync(jsonEncode([
      OutboxEntry(
        conversationId: 'c1',
        userId: 'u1',
        baseUrl: 'https://site.test',
        created: DateTime.now(),
        total: 1,
        pieces: [OutboxPiece(seq: 0, path: piece.path, seconds: 15)],
      ).toJson(),
    ]));
    final c = rig(server);
    await c.read(listeningOutboxProvider.notifier).ready();
    await until(() => c.read(listeningOutboxProvider).entries.isEmpty);
    expect(seen.map((s) => s.path), ['/api/os/conversations/c1/audio']);
    expect(seen.single.fields['seq'], '0');
    expect(folder.existsSync(), isFalse);
  });

  test("someone else's recording on this phone is left alone", () async {
    outboxDir.createSync(recursive: true);
    final piece = File('${outboxDir.path}/piece.m4a')..writeAsBytesSync([1]);
    File('${outboxDir.path}/outbox.json').writeAsStringSync(jsonEncode([
      OutboxEntry(conversationId: 'c9', userId: 'u2', baseUrl: 'https://site.test', created: DateTime.now(), then: OutboxThen.process, total: 1, pieces: [OutboxPiece(seq: 0, path: piece.path)]).toJson(),
    ]));
    final c = rig(server);
    await c.read(listeningOutboxProvider.notifier).ready();
    await Future<void>.delayed(const Duration(milliseconds: 80));
    expect(seen, isEmpty);
    expect(c.read(listeningOutboxProvider).entries.keys, ['c9']);
    expect(piece.existsSync(), isTrue);
  });

  test('Stop, Discard: what was recorded still goes up, then it moves to Recently discarded; Lisa is not asked', () async {
    final c = rig(server);
    final listening = c.read(listeningProvider.notifier);
    await listening.start();
    await Future<void>.delayed(const Duration(milliseconds: 700));
    await listening.discard();
    expect(c.read(listeningProvider).stopped, StopChoice.discard);
    await until(() => seen.any((s) => s.json is Map && (s.json as Map)['action'] == 'discard'));
    expect(seen.any((s) => s.path.endsWith('/process')), isFalse);
    final discardAt = seen.indexWhere((s) => s.json is Map && (s.json as Map)['action'] == 'discard');
    expect(seen.lastIndexWhere((s) => s.path.endsWith('/audio')), lessThan(discardAt), reason: 'the pieces first, so a restore can still be sent');
    await until(() => c.read(listeningOutboxProvider).entries.isEmpty);
  });

  test('one microphone user at a time: a call recording blocks listening, with the reason', () async {
    final c = rig(server);
    c.read(micOwnerProvider).claim(MicUser.recording);
    expect(await c.read(listeningProvider.notifier).start(), isNull);
    expect(c.read(listeningProvider).notice, 'Stop the call recording first.');
    expect(seen, isEmpty, reason: 'no conversation is created');
  });

  test('a refused microphone sets the empty conversation aside', () async {
    backend.allow = false;
    final c = rig(server);
    expect(await c.read(listeningProvider.notifier).start(), isNull);
    expect(c.read(listeningProvider).notice, micRefusedMessage);
    await until(() => seen.any((s) => s.path == '/api/os/conversations/c1'));
    expect(seen.last.json, {'action': 'discard'});
    expect(c.read(micOwnerProvider).holder, isNull);
  });

  test('no network, a busy server, too many requests and signed out a moment are tried again; the server saying no is final', () {
    expect(isRetryable(const SocketException('down')), isTrue);
    expect(isRetryable(ApiError.fromResponse(503, '')), isTrue);
    expect(isRetryable(ApiError.fromResponse(429, '')), isTrue);
    expect(isRetryable(ApiError.fromResponse(401, '')), isTrue);
    expect(isRetryable(ApiError.fromResponse(409, '')), isFalse);
    expect(isRetryable(ApiError.fromResponse(404, '')), isFalse);
    expect(isRetryable(ApiError.fromResponse(400, '')), isFalse);
  });
}
