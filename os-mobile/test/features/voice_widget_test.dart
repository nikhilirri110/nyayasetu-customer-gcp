import 'dart:async';
import 'dart:io';

import 'package:councilgpt_os/app/ask_sheet.dart';
import 'package:councilgpt_os/app/lisa_orb.dart';
import 'package:councilgpt_os/app/routes.dart';
import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/files/temp_files.dart' show tempDirectoryProvider;
import 'package:councilgpt_os/core/lifecycle.dart' show ConnectivitySource, connectivitySourceProvider;
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/mic.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/new_matter/intake_controller.dart' show recorderBackendProvider;
import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:councilgpt_os/features/voice/audio_io.dart';
import 'package:councilgpt_os/features/voice/dictation.dart';
import 'package:councilgpt_os/features/voice/voice_controller.dart';
import 'package:councilgpt_os/features/voice/voice_pill.dart';
import 'package:councilgpt_os/features/voice/voice_session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app/app_rig.dart';
import 'voice_fakes.dart';

Map<String, dynamic> voiceFirm({bool voice = true}) => {
  'id': 'f1',
  'collectionName': 'firms',
  'name': 'Ashford Keane LLP',
  'settings': {
    'model_policy': {'voice_agent': voice, 'email_triage': true},
  },
};

/// A microphone for dictation that records nothing: the "recording" is a small file.
class _FakeRecorder implements RecorderBackend {
  _FakeRecorder({this.allow = true});
  final bool allow;
  String? _path;
  final _interrupts = StreamController<void>.broadcast();

  @override
  Future<bool> hasPermission() async => allow;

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
  Stream<void> get interrupted => _interrupts.stream;

  @override
  Future<void> dispose() async {}
}

/// Always online (the connectivity plugin has no test double of its own).
class _Online implements ConnectivitySource {
  @override
  Future<bool> isUp() async => true;

  @override
  Stream<bool> get changes => const Stream.empty();
}

/// Real sockets inside a widget test: let real time pass for the network, then
/// pump so the app's own (fake-time) work runs, until [done] holds.
Future<void> pumpUntil(WidgetTester tester, bool Function() done, {String? what}) async {
  for (var i = 0; i < 1500; i++) {
    if (done()) return;
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await tester.pump(const Duration(milliseconds: 10));
  }
  fail('timed out waiting${what == null ? '' : ' for $what'}');
}

void main() {
  testWidgets('mic_denied_shows_settings_prompt: the Ask sheet stays, says so in one line, and offers Settings', (tester) async {
    final audio = FakeAudio(allow: false);
    final rig = await pumpApp(tester, firmRecord: voiceFirm(), overrides: [voiceAudioProvider.overrideWithValue(() => audio), connectivitySourceProvider.overrideWithValue(_Online())]);

    await tester.tap(find.byType(LisaOrb));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ask-voice')));
    await tester.pumpAndSettle();

    expect(topLocation(rig.router), '/today', reason: 'never a page that opens on an error');
    expect(find.byType(AskContent), findsOneWidget);
    expect(find.text(voiceMicLine), findsOneWidget);
    expect(find.text(micRefusedVoiceMessage), findsNothing);
    expect(audio.started, isFalse, reason: 'the microphone was never opened');
    await tester.tap(find.byKey(const Key('ask-open-settings')));
    await tester.pumpAndSettle();
    expect(audio.settingsOpened, 1);
    expect(rig.requests.where((r) => r.$2 == '/api/os/voice/session'), isEmpty, reason: 'no ticket without a microphone');
  });

  testWidgets('voice unreachable: the sheet stays in text with one quiet line, and no pill follows', (tester) async {
    final audio = FakeAudio();
    final rig = await pumpApp(
      tester,
      firmRecord: voiceFirm(),
      api: (req) async => req.url.path == '/api/os/voice/session' ? (503, {'error': 'Voice is down'}) : (404, {'error': 'no'}),
      overrides: [voiceAudioProvider.overrideWithValue(() => audio), connectivitySourceProvider.overrideWithValue(_Online())],
    );

    await tester.tap(find.byType(LisaOrb));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ask-voice')));
    await tester.pumpAndSettle();

    expect(topLocation(rig.router), '/today');
    expect(find.byType(AskContent), findsOneWidget);
    expect(find.text(voiceUnavailableLine), findsOneWidget);
    expect(find.text(unreachableVoiceMessage), findsNothing);
    expect(find.byKey(const Key('voice-pill')), findsNothing);
    expect(find.byKey(const Key('voice-pill-parting')), findsNothing);
    // Typing still works, and the microphone can be tried again.
    await tester.enterText(find.byType(TextField), 'Status?');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ask-send')), findsOneWidget);
  });

  testWidgets('a long press on the Lisa button opens the sheet already starting to talk', (tester) async {
    final audio = FakeAudio(allow: false);
    await pumpApp(tester, firmRecord: voiceFirm(), overrides: [voiceAudioProvider.overrideWithValue(() => audio), connectivitySourceProvider.overrideWithValue(_Online())]);
    await tester.longPress(find.byType(LisaOrb));
    await tester.pumpAndSettle();
    expect(find.byType(AskContent), findsOneWidget);
    expect(find.text(voiceMicLine), findsOneWidget, reason: 'it tried at once');
  });

  testWidgets('with voice off for the firm the orb still opens the Ask sheet', (tester) async {
    await pumpApp(tester, firmRecord: voiceFirm(voice: false), overrides: [voiceAudioProvider.overrideWithValue(FakeAudio.new), connectivitySourceProvider.overrideWithValue(_Online())]);
    await tester.tap(find.byType(LisaOrb));
    await tester.pumpAndSettle();
    expect(find.text('Ask Lisa'), findsWidgets);
  });

  testWidgets('the minimised pill stays across navigation and opens the conversation again', (tester) async {
    final gateway = FakeGateway();
    await tester.runAsync(gateway.start);
    addTearDown(() => tester.runAsync(gateway.close));
    final audio = FakeAudio();
    var tickets = 0;
    final rig = await pumpApp(
      tester,
      firmRecord: voiceFirm(),
      api: (req) async => req.url.path == '/api/os/voice/session' ? (200, {'url': gateway.url, 'ticket': 'ticket-${++tickets}'}) : (404, {'error': 'no'}),
      overrides: [
        voiceAudioProvider.overrideWithValue(() => audio),
        connectivitySourceProvider.overrideWithValue(_Online()),
        // No keep-alive pings: their timer would outlive the test.
        voiceSocketConnectorProvider.overrideWithValue((uri) => WebSocket.connect(uri.toString())),
      ],
    );

    await tester.tap(find.byType(LisaOrb));
    await tester.pumpAndSettle();
    expect(topLocation(rig.router), '/today', reason: 'the sheet first');
    await tester.tap(find.byKey(const Key('ask-voice')));
    await tester.pump();
    await pumpUntil(tester, () => rig.container.read(voiceControllerProvider).status == VoiceStatus.listening, what: 'listening');
    await tester.pump(const Duration(milliseconds: 400));
    expect(topLocation(rig.router), '/voice');
    expect(find.text('Listening'), findsOneWidget);
    expect(find.byKey(const Key('voice-pill')), findsNothing);

    // Minimise: back to Today, the pill above the tab bar.
    await tester.tap(find.byKey(const Key('voice-minimise')));
    await tester.pump(const Duration(milliseconds: 400));
    expect(topLocation(rig.router), '/today');
    expect(find.byKey(const Key('voice-pill')), findsOneWidget);
    expect(find.byType(VoicePill), findsOneWidget);

    // Another tab: still there.
    rig.router.go('/matters');
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byKey(const Key('voice-pill')), findsOneWidget);

    // A page without the tab bar: the slim bar at the top instead.
    rig.router.push('/library');
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byWidgetPredicate((w) => w is VoicePill && w.banner), findsOneWidget);

    // Tap it: the conversation full screen again.
    await tester.tap(find.byKey(const Key('voice-pill')));
    await tester.pump(const Duration(milliseconds: 400));
    expect(topLocation(rig.router), '/voice');

    // End: the microphone goes back and the pill is gone.
    await tester.tap(find.byKey(const Key('voice-end')));
    await pumpUntil(tester, () => audio.stopped && rig.container.read(voiceControllerProvider).status == VoiceStatus.ended, what: 'mic released');
    await tester.pump(const Duration(milliseconds: 400));
    expect(rig.container.read(voiceControllerProvider).status, VoiceStatus.ended);
    expect(find.text('Talk again'), findsOneWidget);
    await pumpUntil(tester, () => gateway.sent('end').isNotEmpty, what: 'end sent');
    // Real sockets ran in fake time: let the timers they left (a closing handshake) run out.
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(minutes: 5));
  });

  group('dictation', () {
    late Directory tmp;
    setUp(() => tmp = Directory.systemTemp.createTempSync('dictation_'));
    tearDown(() {
      try {
        tmp.deleteSync(recursive: true);
      } catch (_) {}
    });

    ProviderContainer rig(List<SeenRequest> seen, {bool allow = true}) {
      final c = ProviderContainer(
        overrides: [
          meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith', role: Role.partner, firm: 'f1')),
          recorderBackendProvider.overrideWithValue(() => _FakeRecorder(allow: allow)),
          tempDirectoryProvider.overrideWithValue(() async => tmp),
          osApiProvider.overrideWithValue(
            fakeApi(seen, (r) async => r.path == '/api/os/intake/transcribe' ? (200, {'text': 'Next date 12 March; respondent to file reply.'}) : (404, {'error': 'no'})),
          ),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    test('dictation puts the transcript in the field and sends nothing to Lisa', () async {
      final seen = <SeenRequest>[];
      final c = rig(seen);
      final field = TextEditingController(text: 'Hearing went well.');
      addTearDown(field.dispose);
      String? heard;
      final d = c.read(dictationProvider.notifier);

      await d.toggle(field, onText: (t) => heard = t);
      expect(c.read(dictationProvider).phase, DictationPhase.recording);
      await d.toggle(field);
      expect(c.read(dictationProvider).phase, DictationPhase.idle);
      expect(field.text, 'Hearing went well. Next date 12 March; respondent to file reply.');
      expect(heard, 'Next date 12 March; respondent to file reply.');
      expect(seen.single.path, '/api/os/intake/transcribe');
      expect(tmp.listSync(), isEmpty, reason: 'the recording is deleted once transcribed');
    });

    test('no dictation while a conversation with Lisa holds the microphone', () async {
      final seen = <SeenRequest>[];
      final c = rig(seen);
      final field = TextEditingController();
      addTearDown(field.dispose);
      expect(c.read(micOwnerProvider).claim(MicUser.voice), isTrue);
      await c.read(dictationProvider.notifier).toggle(field);
      expect(c.read(dictationProvider).phase, DictationPhase.idle);
      expect(c.read(dictationProvider).message, 'End the conversation with Lisa first.');
      expect(seen, isEmpty);
    });

    test('a dictation holds the microphone until it stops, then gives it back', () async {
      final c = rig(<SeenRequest>[]);
      final field = TextEditingController();
      addTearDown(field.dispose);
      final d = c.read(dictationProvider.notifier);
      await d.toggle(field);
      final mic = c.read(micOwnerProvider);
      expect(mic.holder, MicUser.dictation);
      expect(mic.claim(MicUser.voice), isFalse);
      expect(mic.busyMessage(MicUser.voice), 'Finish the dictation first.');
      await d.toggle(field);
      expect(mic.holder, isNull);
    });

    test('a discarded transcription landing late does not tear down a newer dictation', () async {
      final seen = <SeenRequest>[];
      final gate = Completer<void>();
      final c = ProviderContainer(
        overrides: [
          meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith', role: Role.partner, firm: 'f1')),
          recorderBackendProvider.overrideWithValue(() => _FakeRecorder()),
          tempDirectoryProvider.overrideWithValue(() async => tmp),
          osApiProvider.overrideWithValue(
            fakeApi(seen, (r) async {
              await gate.future;
              return (200, {'text': 'Old words.'});
            }),
          ),
        ],
      );
      addTearDown(c.dispose);
      final first = TextEditingController(text: 'First field.');
      final second = TextEditingController();
      addTearDown(first.dispose);
      addTearDown(second.dispose);
      final d = c.read(dictationProvider.notifier);
      await d.toggle(first);
      final stopping = d.toggle(first); // stops; the words are on their way
      for (var i = 0; i < 50 && seen.isEmpty; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      expect(seen, hasLength(1));
      await d.discard(first); // its screen closed
      await d.toggle(second); // a new dictation elsewhere
      expect(c.read(dictationProvider).phase, DictationPhase.recording);

      gate.complete();
      await stopping;
      expect(first.text, 'First field.', reason: 'the discarded words go nowhere');
      expect(c.read(dictationProvider).phase, DictationPhase.recording, reason: 'the new dictation carries on');
      expect(c.read(micOwnerProvider).holder, MicUser.dictation, reason: 'it still holds the microphone');
      expect(tmp.listSync(recursive: true).where((f) => f.path.endsWith('dictation.m4a')), hasLength(1), reason: 'its recording is still there');
      await d.toggle(second);
    });

    test('a dictation whose field goes away is discarded: nothing typed, recording deleted, mic free', () async {
      final seen = <SeenRequest>[];
      final c = rig(seen);
      final field = TextEditingController(text: 'Before.');
      addTearDown(field.dispose);
      final d = c.read(dictationProvider.notifier);
      await d.toggle(field);
      await d.discard(field);
      expect(c.read(dictationProvider).phase, DictationPhase.idle);
      expect(c.read(micOwnerProvider).holder, isNull);
      expect(field.text, 'Before.');
      expect(seen, isEmpty, reason: 'nothing transcribed');
      expect(tmp.listSync(), isEmpty, reason: 'the recording is deleted');
    });

    test('a refused microphone says how to allow it', () async {
      final c = rig(<SeenRequest>[], allow: false);
      final field = TextEditingController();
      addTearDown(field.dispose);
      await c.read(dictationProvider.notifier).toggle(field);
      expect(c.read(dictationProvider).message, dictationMicRefused);
    });
  });
}
