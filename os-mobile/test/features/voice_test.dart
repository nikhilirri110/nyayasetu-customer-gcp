import 'dart:typed_data';

import 'package:councilgpt_os/features/voice/audio_io.dart';
import 'package:councilgpt_os/features/voice/voice_protocol.dart';
import 'package:councilgpt_os/features/voice/voice_session.dart';
import 'package:councilgpt_os/features/voice/voice_tools.dart';
import 'package:flutter_test/flutter_test.dart';

import 'voice_fakes.dart';

/// [n] bytes of a quiet tone, PCM16.
Uint8List pcm(int n, {int value = 800}) {
  final b = ByteData(n);
  for (var i = 0; i + 1 < n; i += 2) {
    b.setInt16(i, (i ~/ 2).isEven ? value : -value, Endian.little);
  }
  return b.buffer.asUint8List();
}

void main() {
  group('protocol', () {
    test('encodes_pcm_frames_under_32kb', () {
      final framer = PcmFramer();
      // Pieces of awkward sizes, one of them far over the gateway's 32 KB cap.
      final frames = [
        ...framer.add(pcm(1001)),
        ...framer.add(pcm(70001)),
        ...framer.add(pcm(5)),
        ...framer.add(pcm(2593)),
      ];
      expect(frames, isNotEmpty);
      for (final f in frames) {
        expect(f.length, voiceFrameBytes, reason: '100 ms of 16 kHz mono PCM16');
        expect(f.length, lessThanOrEqualTo(voiceMaxFrameBytes));
      }
      // Nothing lost and nothing split mid-sample: 73600 bytes = 23 whole frames, none left over.
      expect(frames.length * voiceFrameBytes, 1001 + 70001 + 5 + 2593);
      expect(voiceFrameBytes, 3200);
    });

    test('client messages are the gateway\'s JSON shapes', () {
      expect(VoiceOut.text('hi'), '{"type":"text","text":"hi"}');
      expect(VoiceOut.end(), '{"type":"end"}');
      expect(VoiceOut.context('Page: Today.'), '{"type":"context","text":"Page: Today."}');
      expect(VoiceOut.history('recap'), '{"type":"history","text":"recap"}');
      expect(VoiceOut.note('done'), '{"type":"note","text":"done"}');
      expect(VoiceOut.image('AAAA'), '{"type":"image","data":"AAAA"}');
      expect(
        VoiceOut.toolResult('c1', 'navigate', const ToolReply.ok('Opened today.')),
        '{"type":"tool_result","id":"c1","name":"navigate","response":{"status":"ok","message":"Opened today.","retryable":false}}',
      );
    });

    test('server messages decode to events; anything else is ignored', () {
      expect(VoiceEvent.decode('{"type":"ready"}'), isA<VoiceReady>());
      final t = VoiceEvent.decode('{"type":"transcript","role":"user","text":"hello"}') as VoiceTranscript;
      expect((t.role, t.text), (VoiceRole.user, 'hello'));
      expect((VoiceEvent.decode('{"type":"transcript","role":"lisa","text":"Hi"}') as VoiceTranscript).role, VoiceRole.lisa);
      final call = VoiceEvent.decode('{"type":"tool_call","id":"7","name":"get_matter","args":{"matter":"Halden"}}') as VoiceToolCall;
      expect((call.id, call.name), ('7', 'get_matter'));
      expect(call.args, <String, Object?>{'matter': 'Halden'});
      expect((VoiceEvent.decode('{"type":"tool_cancel","ids":["1","2"]}') as VoiceToolCancel).ids, ['1', '2']);
      expect((VoiceEvent.decode('{"type":"mode","mode":"text"}') as VoiceModeChange).textReplies, isTrue);
      expect(VoiceEvent.decode('{"type":"interrupted"}'), isA<VoiceInterrupted>());
      expect(VoiceEvent.decode('{"type":"turn_complete"}'), isA<VoiceTurnComplete>());
      expect(VoiceEvent.decode('{"type":"reconnecting"}'), isA<VoiceReconnecting>());
      expect((VoiceEvent.decode('{"type":"error","message":"Voice service error"}') as VoiceServerError).message, 'Voice service error');
      expect((VoiceEvent.decode('{"type":"ended","reason":"idle"}') as VoiceEnded).reason, 'idle');
      expect(VoiceEvent.decode('{"type":"nope"}'), isNull);
      expect(VoiceEvent.decode('not json'), isNull);
      expect(cleanTranscript('<no speech>Yes {pause}please'), 'Yes please');
    });

    test('the socket address: a path takes the site\'s scheme, an absolute URL is kept, the ticket rides along', () {
      expect(voiceSocketUri('https://app.us.councilgpt.com', '/voice/ws', 'a.b').toString(), 'wss://app.us.councilgpt.com/voice/ws?t=a.b');
      expect(voiceSocketUri('http://localhost:3100', '/voice/ws', 'x').toString(), 'ws://localhost:3100/voice/ws?t=x');
      expect(voiceSocketUri('https://app.in.councilgpt.com', 'wss://voice.example/voice/ws', 'x').toString(), 'wss://voice.example/voice/ws?t=x');
    });
  });

  group('tools', () {
    const halden = VoiceMatter(id: 'm1', name: 'Halden Systems acquisition', number: '23-0412', client: 'Halden');
    const brook = VoiceMatter(id: 'm2', name: 'Brookfield lease review', number: '24-0101', client: 'Brookfield');

    test('ui_tool_navigates_and_returns_result', () async {
      final host = FakeHost(matters: [halden, brook]);
      final runner = VoiceToolRunner(host);

      final r = await runner.run('navigate', {'page': 'matter', 'matter': 'the Halden deal', 'tab': 'plan'});
      expect(r.ok, isTrue);
      expect(r.message, 'Opened Halden Systems acquisition, plan tab.');
      expect(host.opened, ['/matters/m1?tab=plan']);

      // Already there: nothing opens again.
      final again = await runner.run('navigate', {'page': 'matter', 'matter': '23-0412', 'tab': 'plan'});
      expect(again.message, 'Already showing Halden Systems acquisition, plan tab.');
      expect(host.opened, hasLength(1));

      final page = await runner.run('navigate', {'page': 'approvals'});
      expect((page.ok, page.message), (true, 'Opened approvals.'));
      expect(host.opened.last, '/approvals');

      final unknown = await runner.run('navigate', {'page': 'matter', 'matter': 'Zebra'});
      expect(unknown.ok, isFalse);
      expect(unknown.message, contains('No matter of yours matches "Zebra"'));
    });

    test('matters are found by number, name words or client; a tie asks which one', () {
      expect((findMatter([halden, brook], '24-0101') as MatterFound).matter.id, 'm2');
      expect((findMatter([halden, brook], 'brookfield') as MatterFound).matter.id, 'm2');
      expect(findMatter([halden, brook], 'review acquisition'), isA<MatterAmbiguous>());
      expect(findMatter([halden, brook], ''), isA<MatterNotFound>());
    });

    test('placeholders never reach the form', () {
      expect(isPlaceholder('client_name', 'client_name'), isTrue);
      expect(isPlaceholder('client_name', '<client>'), isTrue);
      expect(isPlaceholder('matter_number', 'unknown'), isTrue);
      expect(isPlaceholder('client_name', 'Halden Systems'), isFalse);
    });

    test('the new-matter form moves on only after the lawyer confirmed the read-back', () async {
      final host = FakeHost(here: '/matters/new')..formOnScreen = _FakeForm();
      final runner = VoiceToolRunner(host);
      final filled = await runner.run('fill_new_matter', {
        'fields': [
          {'field': 'client_name', 'value': 'Halden Systems'},
          {'field': 'matter_number', 'value': 'unknown'},
        ],
      });
      expect(filled.ok, isTrue);
      expect(filled.message, contains('Not filled (no real value given): matter_number'));
      expect((host.formOnScreen! as _FakeForm).filled, [(field: 'client_name', value: 'Halden Systems')]);

      // Lisa tries to move on before reading back: refused.
      expect((await runner.run('new_matter_step', {'action': 'next', 'confirmed': true})).ok, isFalse);
      runner.onTurnComplete(); // the read-back
      await Future<void>.delayed(const Duration(milliseconds: 2));
      host.lastUserAt = DateTime.now(); // "yes"
      final next = await runner.run('new_matter_step', {'action': 'next', 'confirmed': true});
      expect((next.ok, next.message), (true, 'Now on People.'));
    });
  });

  group('session against the gateway', () {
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
      '/api/os/voice/tool' => (200, {'status': 'ok', 'retryable': false, 'message': 'You are staffed on 2 matters: Halden Systems acquisition; Brookfield lease review.'}),
      _ => (404, {'error': 'not scripted'}),
    };

    VoiceSession session({VoiceToolRun? run}) {
      final api = fakeApi(seen, server);
      final s = VoiceSession(
        api: api,
        siteBaseUrl: 'https://site.test',
        audio: audio,
        runTool: run ?? VoiceToolRunner(FakeHost(api: api)).run,
        reconnectDelay: const Duration(milliseconds: 10),
      );
      addTearDown(s.dispose);
      return s;
    }

    test('starts: ticket, socket, microphone in 100 ms frames under 32 KB', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening && audio.started, what: 'listening');
      expect(seen.single.path, '/api/os/voice/session');
      expect(seen.single.json, {'language': 'auto', 'page': 'Today'});
      expect(gateway.tickets, ['ticket-1']);

      audio.hear(pcm(40000)); // a big piece from the microphone
      await until(() => gateway.audioFrames.length >= 12);
      for (final f in gateway.audioFrames) {
        expect(f.length, lessThanOrEqualTo(voiceMaxFrameBytes));
      }

      s.setMuted(true);
      audio.hear(pcm(3200));
      await until(() => gateway.audioFrames.length >= 13);
      expect(gateway.audioFrames.last.every((b) => b == 0), isTrue, reason: 'muted sends silence');
    });

    test('tool_call_round_trip_server_tool', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);

      gateway.send({'type': 'tool_call', 'id': 'call-1', 'name': 'list_matters', 'args': <String, Object?>{}});
      await until(() => gateway.sent('tool_result').isNotEmpty, what: 'tool_result');

      final post = seen.singleWhere((r) => r.path == '/api/os/voice/tool');
      expect(post.method, 'POST');
      expect(post.json, {'name': 'list_matters', 'args': <String, Object?>{}});
      final result = gateway.sent('tool_result').single;
      expect(result['id'], 'call-1');
      expect(result['name'], 'list_matters');
      expect(result['response'], {
        'status': 'ok',
        'message': 'You are staffed on 2 matters: Halden Systems acquisition; Brookfield lease review.',
        'retryable': false,
      });
      expect(s.lines.last.role, VoiceLineRole.tool);
      expect(s.lines.last.text, 'Checking your matters');
      expect(s.status, VoiceStatus.listening);
    });

    test('a cancelled tool call sends no result', () async {
      final s = session(run: (name, args) => Future.delayed(const Duration(milliseconds: 80), () => const ToolReply.ok('late')));
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      gateway.send({'type': 'tool_call', 'id': 'c9', 'name': 'navigate', 'args': {'page': 'today'}});
      await until(() => s.status == VoiceStatus.thinking);
      gateway.send({'type': 'tool_cancel', 'ids': ['c9']});
      await Future<void>.delayed(const Duration(milliseconds: 150));
      expect(gateway.sent('tool_result'), isEmpty);
      expect(s.status, VoiceStatus.listening);
    });

    test('interrupted_flushes_playback', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);

      gateway.sendAudio(pcm(24000)); // half a second of Lisa
      await until(() => audio.played.isNotEmpty && s.status == VoiceStatus.speaking, what: 'speaking');
      expect(audio.flushes, 0);

      gateway.send({'type': 'interrupted'});
      await until(() => audio.flushes == 1, what: 'flush');
      expect(s.status, VoiceStatus.listening, reason: 'the lawyer has the floor at once');
    });

    test('transcripts build lines; a turn boundary starts a new one', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      gateway
        ..send({'type': 'transcript', 'role': 'user', 'text': 'What needs'})
        ..send({'type': 'transcript', 'role': 'user', 'text': ' my approval?'})
        ..send({'type': 'transcript', 'role': 'lisa', 'text': 'Two items.<no speech>'})
        ..send({'type': 'turn_complete'})
        ..send({'type': 'transcript', 'role': 'lisa', 'text': 'Anything else?'});
      await until(() => s.lines.length == 3);
      expect([for (final l in s.lines) (l.role, l.text)], [
        (VoiceLineRole.user, 'What needs my approval?'),
        (VoiceLineRole.lisa, 'Two items.'),
        (VoiceLineRole.lisa, 'Anything else?'),
      ]);
    });

    test('socket_drop_requests_new_ticket', () async {
      final s = session();
      await s.start(page: 'Matter');
      await until(() => s.status == VoiceStatus.listening);
      gateway.send({'type': 'transcript', 'role': 'user', 'text': 'Open the Halden matter'});
      await until(() => s.lines.isNotEmpty);

      // The phone changed networks: the socket goes without a normal close.
      await gateway.sockets.single.close(1011, 'gone');
      await until(() => s.status == VoiceStatus.reconnecting || gateway.tickets.length == 2, what: 'reconnecting');
      await until(() => gateway.tickets.length == 2 && s.status == VoiceStatus.listening, what: 'reconnected');

      expect(seen.where((r) => r.path == '/api/os/voice/session'), hasLength(2), reason: 'tickets are single use: a fresh one');
      expect(gateway.tickets, ['ticket-1', 'ticket-2']);
      // The new gateway session hears what was said.
      await until(() => gateway.sent('history').isNotEmpty);
      expect(gateway.sent('history').single['text'], contains('Lawyer: Open the Halden matter'));
      expect(audio.stopped, isFalse, reason: 'the microphone stays with the conversation');
    });

    test('a drop that cannot reconnect ends cleanly with a plain message', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      await gateway.close(); // the gateway is gone for good
      await until(() => s.status == VoiceStatus.error, timeout: const Duration(seconds: 5), what: 'error');
      expect(s.error, droppedVoiceMessage);
      expect(audio.stopped, isTrue, reason: 'the microphone is released');
    });

    test('interruption_releases_mic', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening && audio.started);

      audio.emit(const AudioInterrupted()); // a phone call comes in
      await until(() => s.status == VoiceStatus.ended, what: 'ended');
      expect(audio.stopped, isTrue);
      expect(s.error, interruptedVoiceMessage);
      await until(() => gateway.sent('end').isNotEmpty, what: 'end sent');
    });

    test('the gateway ending the session says why', () async {
      final s = session();
      await s.start(page: 'Today');
      await until(() => s.status == VoiceStatus.listening);
      gateway.send({'type': 'ended', 'reason': 'idle'});
      await until(() => s.status == VoiceStatus.ended);
      expect(s.error, 'Ended after a quiet spell.');
      expect(audio.stopped, isTrue);
    });

    test('a refused microphone asks for no ticket', () async {
      audio.allow = false;
      final s = session();
      await s.start(page: 'Today');
      expect(s.status, VoiceStatus.error);
      expect(s.micRefused, isTrue);
      expect(s.error, micRefusedVoiceMessage);
      expect(seen, isEmpty);
    });

    test('voice turned off for the firm shows the server\'s reason', () async {
      final s = VoiceSession(
        api: fakeApi(seen, (r) async => (403, {'error': 'Lisa voice is turned off for this firm.'})),
        siteBaseUrl: 'https://site.test',
        audio: audio,
        runTool: (_, _) async => const ToolReply.ok(''),
      );
      addTearDown(s.dispose);
      await s.start(page: 'Today');
      expect(s.status, VoiceStatus.error);
      expect(s.error, isNotEmpty);
      expect(gateway.tickets, isEmpty);
    });
  });
}

class _FakeForm implements VoiceForm {
  final filled = <({String field, String value})>[];

  @override
  String fill(List<({String field, String value})> fields) {
    filled.addAll(fields);
    return 'Filled ${fields.map((f) => f.field).join(', ')}.';
  }

  @override
  String step(String action) => action == 'next' ? 'Now on People.' : 'On step 1 of 6.';

  @override
  Future<String> submit() async => 'Opened.';

  @override
  String snapshot() => 'New matter form.';
}
