import 'dart:async';
import 'dart:convert';

import 'package:councilgpt_os/features/browser/browser_data.dart';
import 'package:councilgpt_os/features/browser/browser_socket.dart';
import 'package:councilgpt_os/features/browser/live_view.dart';
import 'package:councilgpt_os/features/browser/take_over.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../core/png.dart';
import '../ui/harness.dart';
import 'matter_tabs_rig.dart';

class _Socket implements BrowserSocket {
  final incoming = StreamController<Object?>();
  final sent = <Map<String, dynamic>>[];

  @override
  Stream<Object?> get messages => incoming.stream;

  @override
  void send(String message) => sent.add(jsonDecode(message) as Map<String, dynamic>);

  @override
  Future<void> close() async {
    if (!incoming.isClosed) await incoming.close();
  }
}

class _Api implements BrowserApi {
  @override
  Future<({String url, String ticket})> ticket({String? matterId}) async => (url: '/browser/ws', ticket: 'tk');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  group('coordinate mapping', () {
    test('a tap on the picture is the same spot on the page', () {
      // The box has the frame's shape: straight scaling.
      final mid = framePoint(const Offset(195, 122), const Size(390, 243.75), frameWidth: 1280, frameHeight: 800)!;
      expect(mid.dx, closeTo(640, 0.01));
      expect(mid.dy, closeTo(400.4, 0.1));
      expect(framePoint(Offset.zero, const Size(390, 243.75), frameWidth: 1280, frameHeight: 800), Offset.zero);
    });

    test('bars around a letterboxed picture are not the page', () {
      // A 400x400 box showing a 1280x800 frame: the picture is 250 tall, 75 from the top.
      expect(framePoint(const Offset(200, 50), const Size(400, 400), frameWidth: 1280, frameHeight: 800), isNull);
      final p = framePoint(const Offset(200, 200), const Size(400, 400), frameWidth: 1280, frameHeight: 800)!;
      expect(p.dx, closeTo(640, 0.01));
      expect(p.dy, closeTo(400, 0.01));
      expect(framePoint(const Offset(1, 1), Size.zero, frameWidth: 1280, frameHeight: 800), isNull);
    });

    test('dragging up scrolls the page down, in page pixels', () {
      expect(scrollFor(const Offset(0, -39), const Size(390, 243.75), frameWidth: 1280, frameHeight: 800).dy, closeTo(128, 0.01));
    });

    test('messages match the web live view', () {
      expect(tapMessages(const Offset(10.04, 20.06)), [
        {'type': 'move', 'x': 10.0, 'y': 20.1},
        {'type': 'down', 'x': 10.0, 'y': 20.1, 'button': 'left'},
        {'type': 'up', 'x': 10.0, 'y': 20.1, 'button': 'left'},
      ]);
      expect(keyMessages('Tab'), [
        {'type': 'keydown', 'key': 'Tab'},
        {'type': 'keyup', 'key': 'Tab'},
      ]);
      expect(textMessage('x' * 6000)['text'], hasLength(5000));
      expect(wheelMessage(const Offset(0, 128)), {'type': 'wheel', 'dx': 0.0, 'dy': 128.0});
    });
  });

  testWidgets('take over on the phone: tap, type, keys, hand back', (tester) async {
    final sockets = <_Socket>[];
    final rig = TabRig(
      extra: [
        browserApiProvider.overrideWithValue(_Api()),
        browserSocketConnectorProvider.overrideWithValue((url) async {
          final s = _Socket();
          sockets.add(s);
          return s;
        }),
      ],
    );
    usePhone(tester);
    await tester.pumpWidget(await rig.build(const SingleChildScrollView(child: LiveView(matterId: 'm1'))));
    await tester.pump();
    final socket = sockets.single;
    void state(String control) => socket.incoming.add(jsonEncode({'type': 'state', 'control': control, 'url': 'https://csis.tshc.gov.in/', 'note': '', 'open': true}));
    state('agent');
    socket.incoming.add(jsonEncode({'type': 'frame', 'data': base64Encode(pngBytes(16, 10)), 'w': 1280, 'h': 800}));
    await tester.pump();
    await tester.pump();

    // Watching: a tap on the picture sends nothing.
    await tester.tap(find.byKey(const Key('live-frame')));
    await tester.pump();
    expect(socket.sent, isEmpty);

    await tester.tap(find.text('Take over'));
    await tester.pump();
    expect(socket.sent.single, {'type': 'take'});
    state('human');
    await tester.pump();
    expect(find.text('Hand back to Lisa'), findsOneWidget);

    socket.sent.clear();
    final frame = find.byKey(const Key('live-frame'));
    await tester.tapAt(tester.getCenter(frame));
    await tester.pump(const Duration(milliseconds: 500));
    expect(socket.sent.map((m) => m['type']), ['move', 'down', 'up']);
    expect((socket.sent[1]['x'] as num).toDouble(), closeTo(640, 2));
    expect((socket.sent[1]['y'] as num).toDouble(), closeTo(400, 2));

    socket.sent.clear();
    await tester.enterText(find.byKey(const Key('live-type')), '1234');
    await tester.tap(find.byKey(const Key('live-send')));
    await tester.pump();
    expect(socket.sent.single, {'type': 'text', 'text': '1234'});

    socket.sent.clear();
    await tester.tap(find.byKey(const Key('live-key-Enter')));
    await tester.pump();
    expect(socket.sent, [
      {'type': 'keydown', 'key': 'Enter'},
      {'type': 'keyup', 'key': 'Enter'},
    ]);

    socket.sent.clear();
    await tester.drag(frame, const Offset(0, -60));
    await tester.pump(const Duration(milliseconds: 100));
    expect(socket.sent.where((m) => m['type'] == 'wheel'), isNotEmpty);
    expect(socket.sent.where((m) => m['type'] == 'wheel').map((m) => (m['dy'] as num).toDouble()).reduce((a, b) => a + b), greaterThan(0));

    socket.sent.clear();
    await tester.tap(find.text('Hand back to Lisa'));
    await tester.pump();
    expect(socket.sent.single, {'type': 'return'});
    state('agent');
    await tester.pump();
    expect(find.text('Take over'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
