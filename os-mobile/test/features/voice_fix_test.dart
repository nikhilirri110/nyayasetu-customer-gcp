import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:councilgpt_os/app/lisa_orb.dart';
import 'package:councilgpt_os/app/routes.dart';
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/files/temp_files.dart' show tempDirectoryProvider;
import 'package:councilgpt_os/core/lifecycle.dart' show ConnectivitySource, connectivitySourceProvider;
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/mic.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/lisa_thread/composer.dart';
import 'package:councilgpt_os/features/matter_tabs/court_tab.dart';
import 'package:councilgpt_os/features/new_matter/intake_controller.dart';
import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_controller.dart' show newMatterListsProvider;
import 'package:councilgpt_os/features/new_matter/new_matter_lists.dart';
import 'package:councilgpt_os/features/voice/audio_io.dart';
import 'package:councilgpt_os/features/voice/voice_controller.dart';
import 'package:councilgpt_os/features/voice/voice_protocol.dart';
import 'package:councilgpt_os/features/voice/voice_session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:image/image.dart' as img;
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';
import '../app_fonts.dart';
import '../ui/harness.dart';
import 'matter_tabs_rig.dart';
import 'voice_fakes.dart';

/// A microphone for dictation that records nothing: the "recording" is a small file.
class _FakeRecorder implements RecorderBackend {
  String? _path;

  @override
  Future<bool> hasPermission() async => true;

  @override
  Future<void> start(String path) async {
    File(path).writeAsBytesSync([1, 2, 3, 4]);
    _path = path;
  }

  @override
  Future<String?> stop() async => _path;

  @override
  Future<double> amplitude() async => -20;

  @override
  Stream<void> get interrupted => const Stream.empty();

  @override
  Future<void> dispose() async {}
}

class _Online implements ConnectivitySource {
  @override
  Future<bool> isUp() async => true;

  @override
  Stream<bool> get changes => const Stream.empty();
}

Map<String, dynamic> _voiceFirm() => {
  'id': 'f1',
  'collectionName': 'firms',
  'name': 'Ashford Keane LLP',
  'settings': {
    'model_policy': {'voice_agent': true, 'email_triage': true, 'hearing_capture': true},
  },
};

/// Real files and sockets in a widget test: real time for them, then a pump for the app.
Future<void> pumpUntil(WidgetTester tester, bool Function() done, {String? what}) async {
  for (var i = 0; i < 1500; i++) {
    if (done()) return;
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await tester.pump(const Duration(milliseconds: 10));
  }
  fail('timed out waiting${what == null ? '' : ' for $what'}');
}

void main() {
  group('a photo for Lisa', () {
    test('PNG becomes a JPEG small enough for the gateway', () {
      final big = img.Image(width: 2400, height: 1600);
      for (final p in big) {
        p
          ..r = (p.x * 7 + p.y * 13) % 256
          ..g = (p.x * p.y) % 256
          ..b = (p.y * 3) % 256;
      }
      final png = img.encodePng(big);
      final out = jpegForLisa(png)!;
      expect(out.sublist(0, 3), [0xFF, 0xD8, 0xFF], reason: 'JPEG');
      expect((out.length + 2) ~/ 3 * 4, lessThan(voiceMaxImageChars));
      expect(img.decodeJpg(out)!.width, lessThanOrEqualTo(1280));
    });

    test('a small JPEG goes as it is; something that is not an image is refused', () {
      final jpeg = img.encodeJpg(img.Image(width: 64, height: 48), quality: 80);
      expect(identical(jpegForLisa(jpeg), jpeg), isTrue);
      expect(jpegForLisa(Uint8List.fromList(List.filled(500, 7))), isNull);
    });

    test('a small JPEG taken sideways is turned upright, not sent on its side', () {
      final sideways = img.Image(width: 64, height: 48);
      sideways.exif.imageIfd.orientation = 6; // rotate 90 degrees to view
      final jpeg = img.encodeJpg(sideways, quality: 80);
      final out = jpegForLisa(jpeg)!;
      final seen = img.decodeJpg(out)!;
      expect((seen.width, seen.height), (48, 64));
      expect(img.decodeJpgExif(out)?.imageIfd.orientation ?? 1, 1);
    });
  });

  group('session', () {
    late FakeGateway gateway;
    late FakeAudio audio;
    late List<SeenRequest> seen;
    var ticket = 0;

    setUp(() async {
      gateway = FakeGateway();
      await gateway.start();
      audio = FakeAudio();
      seen = [];
      ticket = 0;
    });
    tearDown(() => gateway.close());

    Future<(int, Object)> server(SeenRequest r) async => switch (r.path) {
      '/api/os/voice/session' => (200, {'url': gateway.url, 'ticket': 'ticket-${++ticket}'}),
      _ => (200, {'status': 'ok', 'message': 'Done.'}),
    };

    VoiceSession session({VoiceToolRun? run, int maxReconnects = 3, Duration stableAfter = const Duration(minutes: 1)}) {
      final s = VoiceSession(
        api: fakeApi(seen, server),
        siteBaseUrl: 'https://site.test',
        audio: audio,
        runTool: run ?? (_, _) async => const ToolReply.ok('Done.'),
        reconnectDelay: const Duration(milliseconds: 10),
        maxReconnects: maxReconnects,
        stableAfter: stableAfter,
        waitingToneFirst: const Duration(milliseconds: 20),
        waitingToneEvery: const Duration(milliseconds: 30),
      );
      addTearDown(s.dispose);
      return s;
    }

    test('a gentle chime plays while a tool call is open, and stops with it', () async {
      final answer = Completer<ToolReply>();
      final s = session(run: (_, _) => answer.future);
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening && audio.started);
      gateway.send({'type': 'tool_call', 'id': 'c1', 'name': 'list_matters', 'args': <String, Object?>{}});
      await until(() => audio.played.where((p) => identical(p, waitingChime)).length >= 2, what: 'chimes');
      expect(s.outLevel.value, 0, reason: 'the chime is not Lisa speaking');
      answer.complete(const ToolReply.ok('Two matters.'));
      await until(() => gateway.sent('tool_result').isNotEmpty);
      final chimes = audio.played.where((p) => identical(p, waitingChime)).length;
      await Future<void>.delayed(const Duration(milliseconds: 120));
      expect(audio.played.where((p) => identical(p, waitingChime)).length, chimes, reason: 'no chime once the call is answered');
    });

    test('a phone call ends the session without playing or flushing on the stopped engine', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening && audio.started);
      audio.emit(const AudioInterrupted());
      await until(() => s.status == VoiceStatus.ended);
      expect(audio.stopped, isTrue);
      expect(audio.flushes, 0);
    });

    test('a connection that held for a while gets its retries back', () async {
      // One retry each: with no reset the second drop would end the session.
      final s = session(maxReconnects: 1, stableAfter: Duration.zero);
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      await gateway.sockets.last.close(1011);
      await until(() => gateway.tickets.length == 2 && s.status == VoiceStatus.listening, what: 'first reconnect');
      await gateway.sockets.last.close(1011);
      await until(() => gateway.tickets.length == 3 && s.status == VoiceStatus.listening, what: 'second reconnect');
    });

    test('without a stable spell the retries run out', () async {
      final s = session(maxReconnects: 1);
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      await gateway.sockets.last.close(1011);
      await until(() => gateway.tickets.length == 2 && s.status == VoiceStatus.listening);
      await gateway.sockets.last.close(1011);
      await until(() => s.status == VoiceStatus.error, what: 'gave up');
      expect(s.error, droppedVoiceMessage);
    });

    test('the recap after a drop carries the earlier conversation too', () async {
      final s = session();
      await s.start(page: 'Matter', history: 'About 5 minute(s) ago, on the Today page:\nLawyer: Call me at 9');
      await until(() => s.status == VoiceStatus.listening);
      gateway.send({'type': 'transcript', 'role': 'user', 'text': 'Open the Halden matter'});
      await until(() => s.lines.isNotEmpty);
      await gateway.sockets.last.close(1011);
      await until(() => gateway.sent('history').length == 2, what: 'second history');
      final recap = gateway.sent('history').last['text'] as String;
      expect(recap, contains('Lawyer: Call me at 9'));
      expect(recap, contains('Lawyer: Open the Halden matter'));
    });

    test('the phone\'s route has the last word over the speaker button', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      audio.routeAfterSpeaker = AudioRoute.bluetooth;
      await s.setSpeaker(true);
      await until(() => s.route == AudioRoute.bluetooth);
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(s.route, AudioRoute.bluetooth);
    });

    test('no echo cancellation is surfaced', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening && audio.started);
      audio.emit(const AudioNoEchoCancellation());
      await until(() => s.noEchoCancellation);
    });
  });

  group('one microphone', () {
    test('intake will not record over a conversation with Lisa', () async {
      final c = ProviderContainer(
        overrides: [
          meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith', role: Role.partner, firm: 'f1')),
          newMatterListsProvider.overrideWithValue(CountryLists.us),
          liveListProvider.overrideWith((ref, q) => Stream.value(const <RecordModel>[])),
        ],
      );
      addTearDown(c.dispose);
      c.listen(intakeProvider, (_, _) {});
      expect(c.read(micOwnerProvider).claim(MicUser.voice), isTrue);
      expect(await c.read(intakeProvider.notifier).startRecording(), isFalse);
      expect(c.read(intakeProvider).notice, 'End the conversation with Lisa first.');
      expect(c.read(intakeProvider).items, isEmpty);
    });

    testWidgets('Lisa will not start over a call recording', (tester) async {
      final audio = FakeAudio();
      final rig = await pumpApp(tester, firmRecord: _voiceFirm(), overrides: [voiceAudioProvider.overrideWithValue(() => audio), connectivitySourceProvider.overrideWithValue(_Online())]);
      rig.container.read(micOwnerProvider).claim(MicUser.recording);
      await tester.tap(find.byType(LisaOrb));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ask-voice')));
      await tester.pumpAndSettle();
      expect(find.text('Stop the call recording first.'), findsOneWidget, reason: 'in the Ask sheet, which stays');
      expect(audio.started, isFalse);
      expect(rig.requests.where((r) => r.$2 == '/api/os/voice/session'), isEmpty);
    });
  });

  testWidgets('a /voice link opens the view without starting the microphone', (tester) async {
    final audio = FakeAudio();
    final rig = await pumpApp(tester, firmRecord: _voiceFirm(), overrides: [voiceAudioProvider.overrideWithValue(() => audio), connectivitySourceProvider.overrideWithValue(_Online())]);
    rig.router.push(AppRoutes.voice);
    await tester.pumpAndSettle();
    expect(topLocation(rig.router), '/voice');
    expect(rig.container.read(voiceControllerProvider).status, VoiceStatus.idle);
    expect(find.text('Talk to Lisa'), findsOneWidget);
    expect(audio.started, isFalse);
    expect(rig.requests.where((r) => r.$2 == '/api/os/voice/session'), isEmpty);
  });

  testWidgets('a conversation that ends while minimised says why on the pill', (tester) async {
    final gateway = FakeGateway();
    await tester.runAsync(gateway.start);
    addTearDown(() => tester.runAsync(gateway.close));
    final audio = FakeAudio();
    var tickets = 0;
    final rig = await pumpApp(
      tester,
      firmRecord: _voiceFirm(),
      api: (req) async => req.url.path == '/api/os/voice/session' ? (200, {'url': gateway.url, 'ticket': 'ticket-${++tickets}'}) : (404, {'error': 'no'}),
      overrides: [
        voiceAudioProvider.overrideWithValue(() => audio),
        connectivitySourceProvider.overrideWithValue(_Online()),
        voiceSocketConnectorProvider.overrideWithValue((uri) => WebSocket.connect(uri.toString())),
      ],
    );
    unawaited(rig.container.read(voiceControllerProvider.notifier).start());
    await pumpUntil(tester, () => rig.container.read(voiceControllerProvider).status == VoiceStatus.listening, what: 'listening');
    expect(topLocation(rig.router), '/today');
    expect(find.byKey(const Key('voice-pill')), findsOneWidget);

    gateway.send({'type': 'ended', 'reason': 'idle'});
    await pumpUntil(tester, () => rig.container.read(voiceControllerProvider).status == VoiceStatus.ended, what: 'ended');
    await tester.pump();
    expect(find.byKey(const Key('voice-pill-parting')), findsOneWidget);
    expect(find.text('Ended after a quiet spell.'), findsOneWidget);
    expect(find.byKey(const Key('voice-pill-end')), findsNothing);

    await tester.tap(find.byKey(const Key('voice-pill-dismiss')));
    await tester.pump();
    expect(find.byKey(const Key('voice-pill')), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(minutes: 1));
  });

  group('dictation in the screens', () {
    late Directory tmp;
    setUp(() => tmp = Directory.systemTemp.createTempSync('dictate_ui_'));
    tearDown(() {
      try {
        tmp.deleteSync(recursive: true);
      } catch (_) {}
    });

    testWidgets('the Lisa composer: the words go in the field and Send turns on', (tester) async {
      await loadAppFonts();
      usePhone(tester);
      final seen = <SeenRequest>[];
      final field = TextEditingController();
      final focus = FocusNode();
      addTearDown(field.dispose);
      addTearDown(focus.dispose);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith', role: Role.partner, firm: 'f1')),
            recorderBackendProvider.overrideWithValue(_FakeRecorder.new),
            tempDirectoryProvider.overrideWithValue(() async => tmp),
            osApiProvider.overrideWithValue(
              fakeApi(seen, (r) async => r.path == '/api/os/intake/transcribe' ? (200, {'text': 'Which documents mention assignment?'}) : (404, {'error': 'no'})),
            ),
          ],
          child: themed(
            Scaffold(
              body: Align(
                alignment: Alignment.bottomCenter,
                child: LisaComposer(matterId: 'm1', controller: field, focus: focus, onAttach: () {}, onSend: () {}),
              ),
            ),
            scaffold: false,
            disableAnimations: true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      bool sendOn() => tester.widget<IconButton>(find.byKey(const Key('lisa-send'))).onPressed != null;
      expect(sendOn(), isFalse);

      await tester.tap(find.byKey(const Key('dictate')));
      await pumpUntil(tester, () => tmp.listSync(recursive: true).any((f) => f.path.endsWith('dictation.m4a')), what: 'recording');
      await tester.pump();
      expect(find.text('Listening. Tap the microphone again when you are done.'), findsOneWidget);
      await tester.tap(find.byKey(const Key('dictate')));
      await pumpUntil(tester, () => field.text.isNotEmpty, what: 'transcript');
      await tester.pump();
      expect(field.text, 'Which documents mention assignment?');
      expect(sendOn(), isTrue, reason: 'the draft knows about the dictated words');
      expect(seen.single.path, '/api/os/intake/transcribe');
    });

    testWidgets('the Court hearing note: dictated words are saved as dictated', (tester) async {
      await loadAppFonts();
      final rig = TabRig(
        firm: _voiceFirm(),
        api: (req) async => req.url.path == '/api/os/intake/transcribe'
            ? http.Response('{"text":"Interim relief granted. Next date 4 November."}', 200, headers: {'content-type': 'application/json'})
            : http.Response('{"ok":true}', 200, headers: {'content-type': 'application/json'}),
        extra: [recorderBackendProvider.overrideWithValue(_FakeRecorder.new), tempDirectoryProvider.overrideWithValue(() async => tmp)],
      );
      await pumpTab(tester, rig, const CourtTab(matterId: 'm1'));
      await tester.ensureVisible(find.byKey(const Key('dictate')));
      await tester.tap(find.byKey(const Key('dictate')));
      await pumpUntil(tester, () => tmp.listSync(recursive: true).any((f) => f.path.endsWith('dictation.m4a')), what: 'recording');
      await tester.tap(find.byKey(const Key('dictate')));
      final noteField = find.byType(TextField).first;
      await pumpUntil(tester, () => tester.widget<TextField>(noteField).controller!.text.isNotEmpty, what: 'transcript');
      await tester.pumpAndSettle();
      final save = find.widgetWithText(FilledButton, 'Save and extract');
      await reveal(tester, save);
      final saved = rig.writes.where((w) => w.path == '/api/os/matters/m1/hearing-notes').single;
      expect((saved.body as Map)['origin'], 'dictated');
      expect((saved.body as Map)['text'], 'Interim relief granted. Next date 4 November.');
    });
  });
}
