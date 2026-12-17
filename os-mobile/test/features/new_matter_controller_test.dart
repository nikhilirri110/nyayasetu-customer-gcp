import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:councilgpt_os/core/api/api_client.dart';
import 'package:councilgpt_os/core/files/temp_files.dart' show scratchRootsProvider, tempDirectoryProvider;
import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/new_matter/draft.dart';
import 'package:councilgpt_os/features/new_matter/intake_controller.dart';
import 'package:councilgpt_os/features/new_matter/intake_fields.dart';
import 'package:councilgpt_os/features/new_matter/lead_prefill.dart';
import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_controller.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_lists.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pocketbase/pocketbase.dart';

/// One request as the server saw it.
class Seen {
  Seen(this.method, this.path, this.fields, this.files, this.json);

  final String method;
  final String path;

  /// Multipart text fields.
  final Map<String, String> fields;

  /// Multipart files: field name and file name.
  final List<(String, String)> files;
  final Object? json;
}

/// A microphone that records nothing: each piece is a small file on disk.
class FakeBackend implements RecorderBackend {
  bool allow = true;
  double db = -20;
  final started = <String>[];
  String? _current;
  final interrupts = StreamController<void>.broadcast();

  @override
  Future<bool> hasPermission() async => allow;

  @override
  Future<void> start(String path) async {
    File(path).writeAsBytesSync([0, 1, 2, 3]);
    started.add(path);
    _current = path;
  }

  @override
  Future<String?> stop() async {
    final p = _current;
    _current = null;
    return p;
  }

  @override
  Future<double> amplitude() async => db;

  @override
  Stream<void> get interrupted => interrupts.stream;

  @override
  Future<void> dispose() async {}
}

class FakeKeepAlive implements RecordingKeepAlive {
  var running = false;

  @override
  Future<void> start() async => running = true;

  @override
  Future<void> stop() async => running = false;
}

Map<String, dynamic> user(String id, String name, String role) => {'id': id, 'collectionName': 'users', 'name': name, 'role': role, 'title': role};

void main() {
  late Directory tmp;
  late List<Seen> seen;
  late FakeBackend backend;
  late FakeKeepAlive keepAlive;

  /// What the open screen holds; closing them is leaving the screen.
  late List<ProviderSubscription<Object?>> screen;

  setUp(() {
    tmp = Directory.systemTemp.createTempSync('nm_test_');
    backend = FakeBackend();
    keepAlive = FakeKeepAlive();
  });
  tearDown(() {
    try {
      tmp.deleteSync(recursive: true);
    } catch (_) {}
  });

  ProviderContainer rig(
    Future<(int, Object)> Function(Seen s) respond, {
    Role role = Role.partner,
    Map<String, List<Map<String, dynamic>>> lists = const {},
    RecorderTiming timing = const RecorderTiming(chunk: Duration(milliseconds: 600), tick: Duration(milliseconds: 10)),
    Duration debounce = const Duration(milliseconds: 20),
  }) {
    seen = [];
    final container = ProviderContainer(
      overrides: [
        scratchRootsProvider.overrideWithValue(() async => [tmp]),
        tempDirectoryProvider.overrideWithValue(() async => tmp),
        meProvider.overrideWithValue(OsUser(id: 'u1', name: 'Jordan Smith', role: role, firm: 'f1')),
        newMatterListsProvider.overrideWithValue(CountryLists.us),
        recorderBackendProvider.overrideWithValue(() => backend),
        recordingKeepAliveProvider.overrideWithValue(keepAlive),
        recorderTimingProvider.overrideWithValue(timing),
        intakeDebounceProvider.overrideWithValue(debounce),
        liveListProvider.overrideWith(
          (ref, q) => Stream.value([
            for (final r
                in lists[q.collection] ??
                    (q.collection == 'users'
                        ? [user('u1', 'Jordan Smith', 'partner'), user('u2', 'Priya Rao', 'associate'), user('u3', 'Sam Lee', 'paralegal')]
                        : const <Map<String, dynamic>>[]))
              RecordModel.fromJson(r),
          ]),
        ),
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
    // The screen keeps both alive while it is open.
    screen = [
      container.listen(newMatterProvider, (_, _) {}),
      container.listen(intakeProvider, (_, _) {}),
      container.listen(newMatterDirectoryProvider, (_, _) {}),
    ];
    return container;
  }

  Future<void> until(bool Function() done, {Duration timeout = const Duration(seconds: 5)}) async {
    final end = DateTime.now().add(timeout);
    while (!done()) {
      if (DateTime.now().isAfter(end)) fail('timed out waiting');
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }
  }

  Future<(int, Object)> nothing(Seen s) async => (404, {'error': 'not scripted: ${s.path}'});

  group('recording', () {
    test('recording_chunks_post_with_live_flag', () async {
      var n = 0;
      final c = rig((s) async {
        if (s.path == '/api/os/intake/transcribe') return (200, {'text': 'part ${n++}'});
        return nothing(s);
      }, debounce: const Duration(hours: 1));
      final intake = c.read(intakeProvider.notifier);

      expect(await intake.startRecording(), isTrue);
      expect(keepAlive.running, isTrue, reason: 'Android keeps the microphone with the screen locked');
      expect(c.read(intakeProvider).recorder.phase, RecorderPhase.recording);
      await until(() => seen.where((s) => s.path == '/api/os/intake/transcribe').length >= 2);
      // Long enough for the last piece to be worth sending.
      await Future<void>.delayed(const Duration(milliseconds: 900));
      await intake.stopRecording();
      await until(() => c.read(intakeProvider).items.single.status == IntakeStatus.ready);

      final posts = seen.where((s) => s.path == '/api/os/intake/transcribe').toList();
      expect(posts.length, greaterThanOrEqualTo(3), reason: 'two cut pieces and the last one');
      for (final (i, p) in posts.indexed) {
        expect(p.method, 'POST');
        expect(p.fields['live'], '1');
        expect(p.fields['hint'], startsWith('Legal intake call'));
        expect(p.files.single, ('audio', 'chunk-$i.m4a'));
      }
      final item = c.read(intakeProvider).items.single;
      expect(item.kind, IntakeKind.recording);
      expect(item.text, [for (var i = 0; i < posts.length; i++) 'part $i'].join(' '));
      expect(keepAlive.running, isFalse);
      // The audio is not kept once it is transcribed.
      for (final path in backend.started) {
        expect(File(path).existsSync(), isFalse, reason: path);
      }
      // The transcript joins the matter record.
      final files = c.read(newMatterProvider).draft.files;
      expect(files.map((f) => f.name), contains('Intake transcript.md'));
      expect(utf8.decode(files.firstWhere((f) => f.name == 'Intake transcript.md').file.bytes!), contains('part 0 part 1'));
    });

    test('a refused microphone says how to allow it and leaves nothing behind', () async {
      backend.allow = false;
      final c = rig(nothing);
      expect(await c.read(intakeProvider.notifier).startRecording(), isFalse);
      final s = c.read(intakeProvider);
      expect(s.recorder.message, micRefusedMessage);
      expect(s.items, isEmpty);
      expect(keepAlive.running, isFalse);
    });

    test('pause sends the piece and lets go of the microphone; resume starts a new piece', () async {
      final c = rig(
        (s) async => (200, {'text': 'words'}),
        timing: const RecorderTiming(chunk: Duration(seconds: 30), tick: Duration(milliseconds: 10)),
      );
      final intake = c.read(intakeProvider.notifier);
      await intake.startRecording();
      await Future<void>.delayed(const Duration(milliseconds: 900));
      await intake.pauseRecording();
      expect(c.read(intakeProvider).recorder.phase, RecorderPhase.paused);
      expect(keepAlive.running, isFalse, reason: 'no notification while nothing is recording');
      await until(() => seen.length == 1);
      final secondsAtPause = c.read(intakeProvider).recorder.seconds;
      await Future<void>.delayed(const Duration(milliseconds: 1100));
      expect(c.read(intakeProvider).recorder.seconds, secondsAtPause, reason: 'the clock stops while paused');
      await intake.resumeRecording();
      expect(backend.started.length, 2);
      expect(keepAlive.running, isTrue);
      expect(c.read(intakeProvider).recorder.phase, RecorderPhase.recording);
      await intake.stopRecording();
    });

    test('a call taking the microphone pauses the recording with a plain message', () async {
      final c = rig(
        (s) async => (200, {'text': 'words'}),
        timing: const RecorderTiming(chunk: Duration(seconds: 30), tick: Duration(milliseconds: 10)),
      );
      final intake = c.read(intakeProvider.notifier);
      await intake.startRecording();
      await Future<void>.delayed(const Duration(milliseconds: 900));
      backend.interrupts.add(null);
      await until(() => c.read(intakeProvider).recorder.phase == RecorderPhase.paused);
      expect(c.read(intakeProvider).recorder.message, interruptedMessage);
      await until(() => seen.length == 1);
      expect(seen.single.fields['live'], '1');
      await intake.stopRecording();
    });

    for (final (db, sent) in [(-70.0, false), (-20.0, true)]) {
      test('a piece at $db dBFS is ${sent ? '' : 'not '}sent', () async {
        backend.db = db;
        final c = rig(
          (s) async => (200, {'text': 'words'}),
          debounce: const Duration(hours: 1),
          timing: const RecorderTiming(chunk: Duration(seconds: 30), tick: Duration(milliseconds: 10)),
        );
        final intake = c.read(intakeProvider.notifier);
        await intake.startRecording();
        // Well over the half second a piece needs to be worth sending.
        await Future<void>.delayed(const Duration(milliseconds: 1000));
        await intake.stopRecording();
        await until(() => c.read(intakeProvider).items.single.status == IntakeStatus.ready);
        expect(seen.length, sent ? 1 : 0);
        // Silence leaves no file behind either.
        if (!sent) expect(backend.started.where((p) => File(p).existsSync()), isEmpty);
      });
    }

    test('leaving the new matter leaves no call audio behind', () async {
      final hold = Completer<void>();
      final c = rig((s) async {
        // The first piece is still on its way when the lawyer leaves; then it fails.
        await hold.future;
        return (503, {'error': 'The transcription service is not running.'});
      }, debounce: const Duration(hours: 1));
      final intake = c.read(intakeProvider.notifier);
      await intake.startRecording();
      await until(() => seen.isNotEmpty);
      // A second piece is being recorded right now, and the first is still on disk while it uploads.
      expect(backend.started.length, greaterThanOrEqualTo(2));
      List<FileSystemEntity> audio() => [
        for (final e in tmp.listSync(recursive: true))
          if (e.path.endsWith('.m4a')) e,
      ];
      expect(audio().length, greaterThanOrEqualTo(2));
      for (final sub in screen) {
        sub.close();
      }
      await until(() => !c.exists(intakeProvider));
      hold.complete();
      await until(() => audio().isEmpty, timeout: const Duration(seconds: 3));
      expect(tmp.listSync().where((e) => e.path.contains('call_')), isEmpty, reason: 'the call folder goes too');
      expect(keepAlive.running, isFalse);
    });

    test('a piece that fails is kept and can be sent again', () async {
      var fail = true;
      final c = rig((s) async {
        if (s.path != '/api/os/intake/transcribe') return nothing(s);
        return fail ? (503, {'error': 'The transcription service is not running.'}) : (200, {'text': 'recovered'});
      }, debounce: const Duration(hours: 1));
      final intake = c.read(intakeProvider.notifier);
      await intake.startRecording();
      await Future<void>.delayed(const Duration(milliseconds: 900));
      await intake.stopRecording();
      await until(() => c.read(intakeProvider).items.single.missed.isNotEmpty && c.read(intakeProvider).items.single.pending == 0);
      final item = c.read(intakeProvider).items.single;
      expect(item.error, 'The transcription service is not running.');
      expect(File(item.missed.first.path!).existsSync(), isTrue);
      fail = false;
      await intake.retryMissed(item.id);
      final after = c.read(intakeProvider).items.single;
      expect(after.missed, isEmpty);
      expect(after.text, contains('recovered'));
    });
  });

  group('Lisa fills the form', () {
    final reading = {
      'reply': '',
      'summary': 'Halden Systems wants advice on buying Aurora.',
      'fields': [
        {
          'field': 'client_name',
          'value': 'Halden Systems',
          'confidence': 'high',
          'source': 's1',
          'source_name': 'Engagement letter.txt',
          'quote': 'Halden Systems Inc. engages the firm',
        },
        {'field': 'matter_name', 'value': 'Project Aurora', 'confidence': 'high', 'source_name': 'Engagement letter.txt', 'quote': 'Project Aurora'},
        {'field': 'matter_number', 'value': '26-0419', 'confidence': 'low', 'source_name': 'Engagement letter.txt', 'quote': 'ref 26-0419'},
        {'field': 'practice', 'value': 'Not a practice we offer', 'confidence': 'high', 'quote': 'x'},
        {'field': 'responsible_partner', 'value': 'Priya Rao', 'confidence': 'high', 'quote': 'Priya will lead'},
        {'field': 'target_date', 'value': 'May 12, 2027', 'confidence': 'medium', 'quote': 'sign by May 12, 2027'},
        {'field': 'buyer', 'value': 'Halden Systems', 'confidence': 'high', 'quote': 'Halden as buyer'},
      ],
      'parties': [
        {'name': 'Acme Holdings', 'role': 'counterparty', 'note': ''},
      ],
      'facts': ['Price around 400 million'],
      'dates': [
        {'what': 'Signing', 'date': 'May 12, 2027', 'iso': '2027-05-12', 'deadline': true},
      ],
      'questions': [
        {'question': 'Who is opposing counsel?', 'why': 'For the consent letters'},
      ],
    };

    test('a document is read, then Lisa fills empty fields with the words they came from', () async {
      final c = rig(
        (s) async {
          if (s.path == '/api/os/intake/read') return (200, {'text': 'Halden Systems Inc. engages the firm for Project Aurora, ref 26-0419.'});
          if (s.path == '/api/os/intake') return (200, reading);
          return nothing(s);
        },
        lists: {
          'clients': [
            {'id': 'c9', 'collectionName': 'clients', 'name': 'Acme Holdings'},
          ],
        },
      );
      await c.read(intakeProvider.notifier).addDocuments([UploadFile(name: 'Engagement letter.txt', bytes: Uint8List.fromList(utf8.encode('letter')))]);
      await until(() => c.read(intakeProvider).result != null);

      final read = seen.firstWhere((s) => s.path == '/api/os/intake/read');
      expect(read.files.single, ('file', 'Engagement letter.txt'));
      final ask = seen.firstWhere((s) => s.path == '/api/os/intake').json as Map;
      expect((ask['sources'] as List).single, {
        'kind': 'Document',
        'name': 'Engagement letter.txt',
        'text': 'Halden Systems Inc. engages the firm for Project Aurora, ref 26-0419.',
      });
      // Starting values are not facts about this case.
      expect((ask['draft'] as Map).containsKey('practice'), isFalse);

      final s = c.read(newMatterProvider);
      expect(s.draft.clientMode, ClientMode.newClient);
      expect(s.draft.clientName, 'Halden Systems');
      expect(s.draft.name, 'Project Aurora');
      expect(s.draft.number, '26-0419');
      expect(s.draft.practice, 'Corporate / M&A', reason: 'a practice the site does not offer is not used');
      // As on the web: the partner opening the matter is responsible by default, and Lisa's name is offered instead.
      expect(s.draft.responsiblePartner, 'u1');
      expect(s.suggestions.single.field, IntakeField.responsiblePartner);
      expect(s.suggestions.single.shown, 'Priya Rao');
      expect(s.draft.targetDate, '2027-05-12');
      expect(s.draft.dealValue('buyer'), 'Halden Systems');
      final marks = liveMarks(s, c.read(newMatterDirectoryProvider).dir);
      expect(marks[IntakeField.matterName]!.quote, 'Project Aurora');
      expect(marks[IntakeField.matterNumber]!.confidence, Confidence.low);
      expect(marks[IntakeField.clientName]!.source, 'Engagement letter.txt');
      // The document and Lisa's summary join the matter record.
      expect(
        s.draft.files.map((f) => (f.name, f.folder, f.origin)),
        containsAll([('Engagement letter.txt', 'uploads', 'data_room'), ('Intake summary.md', 'intake', 'intake')]),
      );
      expect(conflictHits(c.read(intakeProvider).result, c.read(newMatterDirectoryProvider).dir, '').single.$2.name, 'Acme Holdings');
    });

    test('a field the lawyer typed is never overwritten: Lisa offers her value instead', () async {
      final c = rig(nothing);
      final form = c.read(newMatterProvider.notifier);
      form.edit((d) => d.copyWith(name: 'Aurora acquisition'));
      final a = form.applyLisa([const IntakeValue(field: IntakeField.matterName, value: 'Project Aurora', quote: 'Project Aurora')]);
      expect(a.applied, isEmpty);
      expect(c.read(newMatterProvider).draft.name, 'Aurora acquisition');
      final s = c.read(newMatterProvider).suggestions.single;
      expect(s.shown, 'Project Aurora');
      form.useSuggestion(s);
      expect(c.read(newMatterProvider).draft.name, 'Project Aurora');
      expect(c.read(newMatterProvider).suggestions, isEmpty);
      // A field Lisa filled may be refreshed by her as the call goes on.
      form.applyLisa([const IntakeValue(field: IntakeField.matterName, value: 'Project Aurora II')]);
      expect(c.read(newMatterProvider).draft.name, 'Project Aurora II');
    });

    test('a responsible partner the lawyer cleared is filled by Lisa', () async {
      final c = rig(nothing);
      await until(() => c.read(newMatterDirectoryProvider).dir.users.isNotEmpty);
      final form = c.read(newMatterProvider.notifier);
      expect(form.draft.responsiblePartner, 'u1');
      form.edit((d) => d.copyWith(responsiblePartner: ''));
      form.applyLisa([const IntakeValue(field: IntakeField.responsiblePartner, value: 'Priya Rao')]);
      expect(c.read(newMatterProvider).draft.responsiblePartner, 'u2');
      expect(c.read(newMatterProvider).suggestions, isEmpty);
    });

    test('voice fills fields by name and reads them back', () async {
      final c = rig(nothing);
      final form = c.read(newMatterProvider.notifier);
      await until(() => c.read(newMatterDirectoryProvider).dir.users.isNotEmpty);
      final r = form.fill({'matter_number': '26-0420', 'team': 'Priya Rao; Sam Lee', 'region': 'IN', 'not_a_field': 'x'});
      expect(r.applied.map((a) => a.field), [IntakeField.matterNumber, IntakeField.team]);
      expect(r.unusable, containsAll(['region', 'not_a_field']));
      expect(form.valueOf('matter_number'), '26-0420');
      expect(form.valueOf('team'), 'Priya Rao; Sam Lee');
      expect(form.valueOf('nope'), isNull);
      expect(form.missing(), contains('Matter identity: Name the matter.'));
      for (final f in voiceFormFields) {
        expect(IntakeField.fromWire(f), isNotNull, reason: f);
      }
    });

    test('target dates in words become calendar days', () {
      expect(parseLooseDay('May 12, 2027')?.iso, '2027-05-12');
      expect(parseLooseDay('12 May 2027')?.iso, '2027-05-12');
      expect(parseLooseDay('2027-05-12')?.iso, '2027-05-12');
      expect(parseLooseDay('February 30, 2027'), isNull);
      expect(parseLooseDay('next spring'), isNull);
    });
  });

  group('opening the matter', () {
    void fillRequired(NewMatterController form) {
      form.edit(
        (d) => d.copyWith(
          clientMode: ClientMode.newClient,
          clientName: 'Halden Systems',
          name: 'Project Aurora',
          number: '26-0419',
          jurisdictions: ['Delaware'],
          team: ['u2'],
          objective: 'Prepare the diligence memo for signing',
        ),
      );
    }

    test('creates the matter, adds its documents, gives Lisa the objective and converts the lead', () async {
      final c = rig((s) async {
        if (s.path == '/api/os/matters') return (200, {'id': 'm9'});
        if (s.path == '/api/os/matters/m9/sources') {
          return (
            200,
            {
              'created': ['s1'],
            },
          );
        }
        if (s.path == '/api/os/matters/m9/objective') return (200, {'plan': 'p1'});
        if (s.path == '/api/os/leads/l1') return (200, {'ok': true});
        return nothing(s);
      });
      final form = c.read(newMatterProvider.notifier);
      fillRequired(form);
      form.addFiles([
        DraftFile(
          key: 'k1',
          file: UploadFile(name: 'nda.txt', bytes: Uint8List.fromList([65, 66])),
          size: 2,
        ),
      ]);
      form.lead = 'l1';
      final out = await form.open();
      expect(out.ok, isTrue);
      expect(out.matterId, 'm9');
      final body = seen.firstWhere((s) => s.path == '/api/os/matters').json as Map;
      expect(body['client_name'], 'Halden Systems');
      expect(body.containsKey('client_id'), isFalse);
      expect(body['name'], 'Project Aurora');
      expect(body['number'], '26-0419');
      expect(body['jurisdictions'], ['Delaware']);
      expect(body['region'], 'US');
      expect(body['classification'], 'privileged_confidential');
      expect(body['team'], ['u2']);
      expect(body['responsible_partner'], 'u1');
      expect(body['execution_policy'], {'class_0': 'automatic', 'class_1': 'automatic', 'class_2': 'automatic', 'class_3': 'approval', 'class_4': 'blocked'});
      expect((body['client_ai_policy'] as Map)['responsible_attorney'], 'Jordan Smith');
      final upload = seen.firstWhere((s) => s.path == '/api/os/matters/m9/sources');
      expect(upload.fields, {'folder': 'uploads', 'origin': 'data_room'});
      expect((seen.firstWhere((s) => s.path == '/api/os/matters/m9/objective').json as Map)['objective'], 'Prepare the diligence memo for signing');
      expect(seen.firstWhere((s) => s.path == '/api/os/leads/l1').json, {'action': 'converted', 'matter': 'm9'});
      expect(c.read(newMatterProvider).phase, OpenPhase.done);
    });

    test('nothing is sent while a page has gaps; the first one shows', () async {
      final c = rig(nothing);
      final form = c.read(newMatterProvider.notifier);
      final out = await form.open();
      expect(out.ok, isFalse);
      expect(out.stage, 'invalid');
      expect(seen, isEmpty);
      expect(c.read(newMatterProvider).step, NewMatterStep.identity);
      expect(c.read(newMatterProvider).errors.keys, containsAll(['client', 'name', 'number', 'jurisdictions']));
    });

    test('a document that does not go leaves the matter open; retry sends only that one', () async {
      var failNext = true;
      final c = rig((s) async {
        if (s.path == '/api/os/matters') return (200, {'id': 'm9'});
        if (s.path == '/api/os/matters/m9/sources') {
          if (failNext) {
            failNext = false;
            return (500, {'error': 'Storage is unavailable'});
          }
          return (
            200,
            {
              'created': ['s1'],
            },
          );
        }
        return (200, {'plan': 'p1'});
      });
      final form = c.read(newMatterProvider.notifier);
      fillRequired(form);
      form.addFiles([
        DraftFile(
          key: 'k1',
          file: UploadFile(name: 'nda.txt', bytes: Uint8List.fromList([65])),
          size: 1,
        ),
      ]);
      final first = await form.open();
      expect(first.ok, isFalse);
      expect(first.stage, 'upload');
      expect(c.read(newMatterProvider).failure, contains('1 document could not be added'));
      final second = await form.open();
      expect(second.ok, isTrue);
      expect(seen.where((s) => s.path == '/api/os/matters').length, 1, reason: 'the matter is not created twice');
    });
  });

  test('a lead becomes the text of its email for intake', () {
    final lead = Lead.fromRecord(
      RecordModel.fromJson({'id': 'l1', 'name': 'Dana West', 'email': 'dana@west.test', 'summary': 'Wants to buy a competitor', 'note': 'Call back Monday'}),
    );
    final text = leadEmailText(lead, null);
    expect(text, startsWith('Email from Dana West <dana@west.test>'));
    expect(text, contains('Subject: Wants to buy a competitor'));
    expect(text, contains("Lawyer's note: Call back Monday"));
    expect(text.contains('\u2014'), isFalse);
  });
}
