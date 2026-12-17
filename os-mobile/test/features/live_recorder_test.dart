import 'dart:async';
import 'dart:io';

import 'package:councilgpt_os/features/new_matter/live_recorder.dart';
import 'package:flutter_test/flutter_test.dart';

/// A microphone whose first stop waits until the test lets it go, and whose
/// starts can be made to fail.
class _GatedBackend implements RecorderBackend {
  final stopGate = Completer<void>();
  var stops = 0;
  var failStartsFrom = 1 << 30;
  final started = <String>[];
  String? _current;

  @override
  Future<bool> hasPermission() async => true;

  @override
  Future<void> start(String path) async {
    if (started.length >= failStartsFrom) throw StateError('mic busy');
    File(path).writeAsBytesSync([0, 1, 2, 3]);
    started.add(path);
    _current = path;
  }

  @override
  Future<String?> stop() async {
    final p = _current;
    _current = null;
    if (stops++ == 0) await stopGate.future;
    return p;
  }

  @override
  Future<double> amplitude() async => -20;

  @override
  Stream<void> get interrupted => const Stream.empty();

  @override
  Future<void> dispose() async {}
}

class _KeepAlive implements RecordingKeepAlive {
  var running = false;

  @override
  Future<void> start() async => running = true;

  @override
  Future<void> stop() async => running = false;
}

Future<void> _until(bool Function() ok) async {
  for (var i = 0; i < 300 && !ok(); i++) {
    await Future<void>.delayed(const Duration(milliseconds: 10));
  }
  expect(ok(), isTrue);
}

void main() {
  late Directory tmp;
  setUp(() => tmp = Directory.systemTemp.createTempSync('rec_test_'));
  tearDown(() {
    if (tmp.existsSync()) tmp.deleteSync(recursive: true);
  });

  test('a cut still finishing when the screen goes leaves no piece, no folder and no new recording', () async {
    final backend = _GatedBackend();
    final chunks = <RecordedChunk>[];
    final folder = '${tmp.path}/call_1';
    final recorder = LiveRecorder(
      backend: backend,
      newFolder: () async => folder,
      onChunk: chunks.add,
      keepAlive: _KeepAlive(),
      timing: const RecorderTiming(chunk: Duration(milliseconds: 600), tick: Duration(milliseconds: 10)),
    );
    expect(await recorder.start(), isTrue);
    // The first cut has asked the microphone to finish the piece.
    await _until(() => backend.stops == 1);
    await recorder.dispose();
    // The screen's own clean-up takes the call folder away.
    Directory(folder).deleteSync(recursive: true);
    backend.stopGate.complete();
    await Future<void>.delayed(const Duration(milliseconds: 100));

    expect(backend.started, hasLength(1), reason: 'no new piece once disposed');
    expect(chunks, isEmpty, reason: 'nothing handed on after dispose');
    expect(Directory(folder).existsSync(), isFalse, reason: 'the call folder is not made again');
    expect(tmp.listSync(recursive: true).where((e) => e.path.endsWith('.m4a')), isEmpty);
  });

  test('a resume that cannot start the microphone turns the keep-alive back off', () async {
    final backend = _GatedBackend()..stopGate.complete();
    final keepAlive = _KeepAlive();
    final recorder = LiveRecorder(
      backend: backend,
      newFolder: () async => '${tmp.path}/call_2',
      onChunk: (_) {},
      keepAlive: keepAlive,
      timing: const RecorderTiming(chunk: Duration(seconds: 30), tick: Duration(milliseconds: 10)),
    );
    addTearDown(recorder.dispose);
    await recorder.start();
    await recorder.pause();
    expect(keepAlive.running, isFalse);
    backend.failStartsFrom = 1;
    await recorder.resume();
    expect(recorder.status.value.phase, RecorderPhase.paused);
    expect(recorder.status.value.message, recorderFailedMessage);
    expect(keepAlive.running, isFalse, reason: 'no recording notification while nothing records');
  });
}
