import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:councilgpt_os/core/api/api_error.dart';
import 'package:councilgpt_os/features/browser/browser_data.dart';
import 'package:councilgpt_os/features/browser/browser_socket.dart';
import 'package:councilgpt_os/features/browser/browser_task_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import '../app/app_rig.dart';
import '../core/png.dart';

Map<String, dynamic> _task(
  String id, {
  String status = 'running',
  String matter = '',
  String goal = 'Look up the hearing date on the county court portal',
  Map<String, dynamic>? ask,
  String result = '',
  String created = '2026-10-18 15:04:00.000Z',
  List<Map<String, dynamic>> steps = const [],
}) => {
  'id': id,
  'collectionName': 'browser_tasks',
  'user': 'u1',
  'matter': matter,
  'goal': goal,
  'status': status,
  'ask': ask,
  'result': result,
  'steps': steps,
  'created': created,
};

/// The browser service's end of the live view, driven by the test.
class _FakeSocket implements BrowserSocket {
  final incoming = StreamController<Object?>();
  final sent = <String>[];
  var closed = false;

  @override
  Stream<Object?> get messages => incoming.stream;

  @override
  void send(String message) => sent.add(message);

  @override
  Future<void> close() async {
    closed = true;
    if (!incoming.isClosed) await incoming.close();
  }

  void frame(Uint8List bytes) => incoming.add(jsonEncode({'type': 'frame', 'data': base64Encode(bytes), 'w': 4, 'h': 3}));
}

class _Sockets {
  final opened = <Uri>[];
  final sockets = <_FakeSocket>[];

  Future<BrowserSocket> connect(Uri url) async {
    opened.add(url);
    final s = _FakeSocket();
    sockets.add(s);
    return s;
  }
}

Future<(int, Object)> Function(dynamic) _api({(int, Object)? ticket}) => (req) async {
  final path = req.url.path as String;
  if (path == '/api/os/browser/ticket') return ticket ?? (200, {'url': '/browser/ws', 'ticket': 'tk1'});
  if (path.startsWith('/api/os/browser/tasks/')) return (200, {'ok': true});
  if (path == '/api/os/browser/tasks') return (200, {'task': 'new1'});
  if (path == '/api/os/browser/forget') return (200, {'ok': true});
  return (404, {'error': 'no script'});
};

Future<AppRig> _pump(
  WidgetTester tester, {
  required List<Map<String, dynamic>> tasks,
  _Sockets? sockets,
  bool browserOn = true,
  (int, Object)? ticket,
  bool dark = false,
  double textScale = 1,
  Size size = const Size(390, 844),
  Map<String, ApiError> recordError = const {},
}) {
  final s = sockets ?? _Sockets();
  return pumpApp(
    tester,
    firmRecord: firmJson(browser: browserOn),
    lists: {'browser_tasks': tasks},
    matters: [matterJson('m1', 'Project Helsinki')],
    api: (req) => _api(ticket: ticket)(req),
    dark: dark,
    textScale: textScale,
    size: size,
    overrides: [browserSocketConnectorProvider.overrideWithValue(s.connect)],
    liveRecordOverride: (q) => recordError[q.id] == null ? null : Stream<RecordModel>.error(recordError[q.id]!),
  );
}

/// Opens [path] and lets the page transition finish (the live view keeps
/// animating, so nothing here waits for the screen to settle).
Future<void> _open(WidgetTester tester, AppRig rig, String path) async {
  unawaited(rig.router.push(path));
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 500));
  await tester.pump();
}

Uint8List _shownFrame(WidgetTester tester) {
  final images = tester.widgetList<Image>(find.byType(Image)).where((i) => i.image is MemoryImage).toList();
  expect(images, hasLength(1), reason: 'one picture of the browser, never a stack of frames');
  expect(images.single.gaplessPlayback, isTrue);
  return (images.single.image as MemoryImage).bytes;
}

class _FakeBrowserApi implements BrowserApi {
  @override
  Future<({String url, String ticket})> ticket({String? matterId}) async => (url: '/browser/ws', ticket: 'tk');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  test('socket address: a path on an https site is wss with the ticket', () {
    expect(
      browserSocketUri(siteBase: 'https://app.us.councilgpt.com', url: '/browser/ws', ticket: 'a b').toString(),
      'wss://app.us.councilgpt.com/browser/ws?t=a+b',
    );
    expect(browserSocketUri(siteBase: 'http://localhost:3100', url: '/browser/ws', ticket: 't').toString(), 'ws://localhost:3100/browser/ws?t=t');
    expect(browserSocketUri(siteBase: 'https://x.com', url: 'wss://browser.x.com/ws', ticket: 't').toString(), 'wss://browser.x.com/ws?t=t');
  });

  testWidgets('frames_render_latest_only', (tester) async {
    final sockets = _Sockets();
    final rig = await _pump(tester, tasks: [_task('t1')], sockets: sockets);
    await _open(tester, rig, '/browser/t1');

    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/ticket'), hasLength(1));
    expect(sockets.opened.single.toString(), 'wss://app.us.councilgpt.com/browser/ws?t=tk1');
    final socket = sockets.sockets.single;

    // A burst of three frames before the screen draws again: only the last is shown.
    final frames = [pngBytes(4, 3, grey: 10), pngBytes(4, 3, grey: 120), pngBytes(4, 3, grey: 250)];
    for (final f in frames) {
      socket.frame(f);
    }
    await tester.pump();
    await tester.pump();
    expect(_shownFrame(tester), frames.last);

    // The next frame replaces it in the same image (gapless, no second picture).
    final next = pngBytes(4, 3, grey: 60);
    socket.frame(next);
    await tester.pump();
    await tester.pump();
    expect(_shownFrame(tester), next);

    // The page the browser is on shows above the picture; the phone never drives it.
    socket.incoming.add(jsonEncode({'type': 'state', 'control': 'agent', 'url': 'https://iapps.courts.state.ny.us/', 'note': '', 'open': true}));
    await tester.pump();
    expect(find.text('https://iapps.courts.state.ny.us/'), findsOneWidget);
    expect(find.text('Tap Take over to click, type and scroll here yourself. Lisa waits until you hand back.'), findsOneWidget);
    expect(socket.sent, isEmpty);
  });

  testWidgets('a burst of frames is decoded once, newest only', (tester) async {
    final sockets = _Sockets();
    final c = LiveBrowserConnection(matterId: null, api: _FakeBrowserApi(), connector: sockets.connect, siteBase: 'https://app.us.councilgpt.com');
    addTearDown(c.dispose);
    c.start();
    await tester.pump();
    expect(c.status, LiveStatus.live);
    final frames = [for (var g = 0; g < 5; g++) pngBytes(2, 2, grey: g * 40)];
    for (final f in frames) {
      sockets.sockets.single.frame(f);
    }
    await tester.pump();
    await tester.pump();
    expect(c.decodedFrames, 1);
    expect(c.frame, frames.last);
  });

  testWidgets('a dropped socket reconnects with a fresh ticket', (tester) async {
    final sockets = _Sockets();
    final rig = await _pump(tester, tasks: [_task('t1')], sockets: sockets);
    await _open(tester, rig, '/browser/t1');
    expect(sockets.sockets, hasLength(1));

    await sockets.sockets.single.incoming.close();
    await tester.pump();
    expect(find.text('Reconnecting'), findsWidgets);
    await tester.pump(const Duration(seconds: 3));
    await tester.pump();
    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/ticket'), hasLength(2));
    expect(sockets.sockets, hasLength(2));
  });

  testWidgets('a live view the lawyer may not watch says so and does not retry', (tester) async {
    final sockets = _Sockets();
    final rig = await _pump(tester, tasks: [_task('t1', matter: 'm1')], sockets: sockets, ticket: (403, {'error': "You don't have access to this matter"}));
    await _open(tester, rig, '/browser/t1');
    expect(find.text("You don't have access to this matter"), findsWidgets);
    await tester.pump(const Duration(seconds: 10));
    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/ticket'), hasLength(1));
    expect(rig.requests.firstWhere((r) => r.$2 == '/api/os/browser/ticket').$3, '{"matter":"m1"}');
    expect(sockets.sockets, isEmpty);
  });

  testWidgets('answer_posts_to_task', (tester) async {
    final rig = await _pump(tester, tasks: [
      _task('t2', status: 'waiting', ask: {'kind': 'question', 'message': 'Which county is the ticket in?', 'at': '2026-10-18 15:05:00.000Z'}),
    ]);
    await _open(tester, rig, '/browser/t2');
    expect(find.text('Which county is the ticket in?'), findsOneWidget);

    // Reply stays off until there is an answer.
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Reply')).onPressed, isNull);
    await tester.enterText(find.widgetWithText(TextField, 'Answer Lisa'), '  Kings County ');
    await tester.pump();
    await tester.tap(find.widgetWithText(FilledButton, 'Reply'));
    await tester.pump();
    await tester.pump();

    final posts = rig.requests.where((r) => r.$2 == '/api/os/browser/tasks/t2').toList();
    expect(posts, hasLength(1));
    expect(posts.single.$1, 'POST');
    expect(jsonDecode(posts.single.$3! as String), {'action': 'answer', 'note': 'Kings County'});
  });

  testWidgets('an approval she stopped for: approve, or decline with a note', (tester) async {
    final rig = await _pump(tester, tasks: [
      _task('t3', status: 'waiting', ask: {'kind': 'approval', 'message': 'Submit the fee waiver form?'}),
    ]);
    await _open(tester, rig, '/browser/t3');
    await tester.enterText(find.widgetWithText(TextField, 'Why not, or what instead (optional)'), 'Wrong county');
    await tester.tap(find.widgetWithText(OutlinedButton, "Don't"));
    await tester.pump();
    await tester.pump();
    final body = rig.requests.lastWhere((r) => r.$2 == '/api/os/browser/tasks/t3').$3! as String;
    expect(jsonDecode(body), {'action': 'deny', 'note': 'Wrong county'});
  });

  testWidgets('approving a click she stopped for asks once more; the buttons are decision height', (tester) async {
    final rig = await _pump(tester, tasks: [
      _task('t6', status: 'waiting', ask: {'kind': 'approval', 'message': 'Pay the 45 dollar filing fee?'}),
    ]);
    await _open(tester, rig, '/browser/t6');
    expect(tester.getSize(find.widgetWithText(FilledButton, 'Approve')).height, 48);
    await tester.ensureVisible(find.widgetWithText(FilledButton, 'Approve'));
    await tester.tap(find.widgetWithText(FilledButton, 'Approve'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Let Lisa do this?'), findsOneWidget);
    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/tasks/t6'), isEmpty, reason: 'nothing is sent before the confirmation');
    await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/tasks/t6'), isEmpty);

    await tester.tap(find.widgetWithText(FilledButton, 'Approve'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.widgetWithText(FilledButton, 'Approve')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(jsonDecode(rig.requests.singleWhere((r) => r.$2 == '/api/os/browser/tasks/t6').$3! as String), {'action': 'approve'});
  });

  testWidgets('a screen pushed over the live view closes its socket; coming back reopens with a new ticket', (tester) async {
    final sockets = _Sockets();
    final rig = await _pump(tester, tasks: [_task('t1')], sockets: sockets);
    await _open(tester, rig, '/browser/t1');
    expect(sockets.sockets, hasLength(1));
    await _open(tester, rig, '/settings');
    expect(sockets.sockets.single.closed, isTrue);
    rig.router.pop();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump();
    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/ticket'), hasLength(2));
    expect(sockets.sockets, hasLength(2));
    expect(sockets.sockets.last.closed, isFalse);
  });

  testWidgets('a long watch keeps old frames out of the image cache', (tester) async {
    final sockets = _Sockets();
    final rig = await _pump(tester, tasks: [_task('t1')], sockets: sockets);
    await _open(tester, rig, '/browser/t1');
    final shown = <Uint8List>[];
    for (var i = 0; i < 12; i++) {
      sockets.sockets.single.frame(pngBytes(3, 3, grey: i * 20));
      await tester.pump();
      await tester.pump();
      shown.add(_shownFrame(tester));
    }
    final cache = PaintingBinding.instance.imageCache;
    expect(cache.statusForKey(MemoryImage(shown.last)).tracked, isTrue, reason: 'the frame on screen');
    for (final old in shown.take(shown.length - 1)) {
      expect(cache.statusForKey(MemoryImage(old)).tracked, isFalse);
    }
  });

  testWidgets('a CAPTCHA or sign-in asks the lawyer to take over, then carry on', (tester) async {
    final rig = await _pump(tester, tasks: [
      _task('t4', status: 'waiting', ask: {'kind': 'captcha', 'message': 'The portal is asking for a CAPTCHA.'}),
    ]);
    await _open(tester, rig, '/browser/t4');
    expect(find.textContaining('Take over in the live view'), findsWidgets);
    expect(find.text('Take over'), findsOneWidget, reason: 'the phone can take over too');
    await tester.tap(find.text('Done, carry on'));
    await tester.pump();
    await tester.pump();
    expect(jsonDecode(rig.requests.lastWhere((r) => r.$2 == '/api/os/browser/tasks/t4').$3! as String), {'action': 'resume'});
  });

  testWidgets('the Browser page starts a job and opens it', (tester) async {
    final rig = await _pump(tester, tasks: [
      _task('old', status: 'done', goal: 'Compare filing fees', result: 'Kings County is cheaper.'),
    ]);
    await _open(tester, rig, '/browser');
    expect(find.text('Compare filing fees'), findsOneWidget);
    await tester.tap(find.text('Give Lisa a job'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    await tester.enterText(find.widgetWithText(TextField, 'What should Lisa do?'), 'Find the next hearing date for case 23-0412');
    await tester.enterText(find.widgetWithText(TextField, 'Start at (optional)'), 'iapps.courts.state.ny.us');
    await tester.pump();
    await tester.tap(find.widgetWithText(FilledButton, 'Start'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    final start = rig.requests.singleWhere((r) => r.$2 == '/api/os/browser/tasks');
    expect(jsonDecode(start.$3! as String), {'goal': 'Find the next hearing date for case 23-0412', 'url': 'iapps.courts.state.ny.us', 'matter': ''});
    expect(find.byWidgetPredicate((w) => w is BrowserTaskScreen && w.id == 'new1'), findsOneWidget);
  });

  testWidgets('one task at a time: a live task turns Start off', (tester) async {
    final rig = await _pump(tester, tasks: [_task('t1')]);
    await _open(tester, rig, '/browser');
    expect(find.text('Lisa is already working in this browser. Stop that task to start another.'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Give Lisa a job')).onPressed, isNull);
  });

  testWidgets('hidden when the firm switch is off', (tester) async {
    final rig = await _pump(tester, tasks: [_task('t1')], browserOn: false);
    await _open(tester, rig, '/browser/t1');
    expect(find.text("Lisa's browser is off for your firm"), findsOneWidget);
    expect(rig.requests.where((r) => r.$2 == '/api/os/browser/ticket'), isEmpty);
  });

  testWidgets('a task that was removed, or is walled off, says so in place', (tester) async {
    final rig = await _pump(tester, tasks: const [], recordError: {'gone': const ApiError(ApiErrorKind.notFound, 'Not found', status: 404), 'walled': const ApiError(ApiErrorKind.forbidden, 'No', status: 403)});
    await _open(tester, rig, '/browser/gone');
    await tester.pump();
    expect(find.text('This was removed'), findsOneWidget);
    await _open(tester, rig, '/browser/walled');
    await tester.pump();
    expect(find.text("You don't have access to this"), findsOneWidget);
    expect(rig.store.token, isNotEmpty, reason: 'never signed out');
  });

  for (final dark in [false, true]) {
    testWidgets('task screen lays out at text scale 2 (${dark ? 'dark' : 'light'})', (tester) async {
      final rig = await _pump(
        tester,
        dark: dark,
        textScale: 2,
        tasks: [
          _task('t5', status: 'waiting', ask: {'kind': 'approval', 'message': 'Pay the 45 dollar filing fee on the court portal?'}, steps: [
            {'at': '2026-10-18 15:04:10.000Z', 'kind': 'action', 'text': 'Opened the county court portal'},
            {'at': '2026-10-18 15:04:40.000Z', 'kind': 'ask', 'text': 'Waiting for approval to pay'},
          ]),
        ],
      );
      await _open(tester, rig, '/browser/t5');
      expect(tester.takeException(), isNull);
      await tester.dragUntilVisible(find.text('Approve'), find.byType(ListView).last, const Offset(0, -200));
      expect(tester.takeException(), isNull);
      await _open(tester, rig, '/browser');
      expect(tester.takeException(), isNull);
    });
  }
}
